import { and, eq, inArray, sql } from "drizzle-orm";
import { db, type Database } from "@/db";
import { checkInLogs, organizationMembers, organizations, tickets, users } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { isCheckInWindowOpen } from "@/lib/money";
import { verifyTicketQr } from "@/lib/qr";
import {
  type CheckInDetailCode,
  CheckInServiceError,
  type CheckInServiceErrorCode,
  classifyScanInput,
  getCheckInDetailMessage,
  mapDetailCodeToDbResult,
  MAX_QR_INPUT_LENGTH,
  redactWrongEventOutcome,
  type ScanOutcome,
  uuidSchema,
} from "./validators";

export { CheckInServiceError, type CheckInServiceErrorCode };

type DbTx = Parameters<Parameters<Database["transaction"]>[0]>[0];

interface LockedEventRow {
  id: string;
  organization_id: string;
  status: string;
  start_time: Date | string;
  end_time: Date | string;
}

interface LockedTicketRow {
  id: string;
  status: string;
  qr_version: number;
  used_at: Date | string | null;
  zone_name_snapshot: string;
  seat_label_snapshot: string | null;
  event_id: string;
  buyer_name: string;
}

function toDateOrNull(value: Date | string | null): Date | null {
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

function isUniqueViolationOnSuccessIndex(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as {
    code?: string;
    constraint_name?: string;
    constraint?: string;
    cause?: { code?: string; constraint_name?: string; constraint?: string };
  };
  const code = record.code ?? record.cause?.code;
  const constraint =
    record.constraint_name ??
    record.constraint ??
    record.cause?.constraint_name ??
    record.cause?.constraint ??
    "";
  return code === "23505" && constraint.includes("ux_checkin_one_success_per_ticket");
}

function makeOutcome(
  detailCode: CheckInDetailCode,
  extra: Partial<Pick<ScanOutcome, "ticketId" | "buyerName" | "zoneName" | "seatLabel" | "usedAt">> = {},
): ScanOutcome {
  if (detailCode === "WRONG_EVENT") {
    return redactWrongEventOutcome();
  }
  return {
    ok: detailCode === "CHECKED_IN_SUCCESS",
    result: mapDetailCodeToDbResult(detailCode),
    detailCode,
    message: getCheckInDetailMessage(detailCode),
    ticketId: extra.ticketId ?? null,
    buyerName: extra.buyerName ?? null,
    zoneName: extra.zoneName ?? null,
    seatLabel: extra.seatLabel ?? null,
    usedAt: extra.usedAt ?? null,
  };
}

async function writeCheckInLog(
  tx: DbTx,
  params: {
    eventId: string;
    ticketId: string | null;
    actorId: string;
    detailCode: CheckInDetailCode;
    failureReason?: string | null;
  },
): Promise<void> {
  await tx.insert(checkInLogs).values({
    eventId: params.eventId,
    ticketId: params.detailCode === "WRONG_EVENT" ? null : params.ticketId,
    actorId: params.actorId,
    result: mapDetailCodeToDbResult(params.detailCode),
    detailCode: params.detailCode,
    failureReason: params.failureReason ?? null,
  });
}

/**
 * Validates and processes a ticket QR payload or manual ticket code for an event.
 * Enforces active org membership (even for platform ADMIN), check-in window,
 * row-level FOR UPDATE locking, archive check-in policy, and WRONG_EVENT redaction.
 */
export async function scanTicketForEvent(
  actorId: string,
  eventId: string,
  rawInput: string,
  now = new Date(),
): Promise<ScanOutcome> {
  if (!uuidSchema.safeParse(actorId).success || !uuidSchema.safeParse(eventId).success) {
    throw new CheckInServiceError("VALIDATION_ERROR", "Mã định danh sự kiện hoặc người dùng không hợp lệ.");
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_QR_INPUT_LENGTH) {
    throw new CheckInServiceError(
      "VALIDATION_ERROR",
      "Vui lòng nhập mã vé hoặc quét mã QR (tối đa 4.096 ký tự).",
    );
  }

  let matchedTicketIdForRaceFallback: string | null = null;

  try {
    return await db.transaction(async (tx) => {
      // 1. Lock event FOR SHARE so status/window cannot race mid-check-in
      const eventRows = await tx.execute(sql`
        SELECT id, organization_id, status, start_time, end_time
        FROM events
        WHERE id = ${eventId}::uuid
        FOR SHARE
      `);
      const ev = Array.from(eventRows)[0] as LockedEventRow | undefined;
      if (!ev) {
        throw new CheckInServiceError("EVENT_NOT_FOUND", "Không tìm thấy sự kiện.");
      }

      // Strictly require ACTIVE user + active MANAGER/CHECK_IN_STAFF membership on APPROVED org.
      // Platform ADMIN without active membership is rejected WITHOUT logging to check_in_logs.
      const [authRow] = await tx
        .select({ role: organizationMembers.role })
        .from(organizationMembers)
        .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
        .innerJoin(users, eq(organizationMembers.userId, users.id))
        .where(
          and(
            eq(organizationMembers.organizationId, ev.organization_id),
            eq(organizationMembers.userId, actorId),
            eq(organizationMembers.active, true),
            inArray(organizationMembers.role, ["MANAGER", "CHECK_IN_STAFF"]),
            eq(organizations.status, "APPROVED"),
            eq(users.status, "ACTIVE"),
          ),
        )
        .limit(1);

      if (!authRow) {
        throw new CheckInServiceError(
          "FORBIDDEN",
          "Bạn không có quyền soát vé cho sự kiện này.",
        );
      }

      // 2. Check event status & check-in window (archived PUBLISHED events stay allowed)
      if (ev.status === "CANCELLED") {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: null,
          actorId,
          detailCode: "EVENT_CANCELLED",
          failureReason: "EVENT_CANCELLED",
        });
        return makeOutcome("EVENT_CANCELLED");
      }

      const startTime = ev.start_time instanceof Date ? ev.start_time : new Date(ev.start_time);
      const endTime = ev.end_time instanceof Date ? ev.end_time : new Date(ev.end_time);
      if (!isCheckInWindowOpen({ status: ev.status, startTime, endTime }, now)) {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: null,
          actorId,
          detailCode: "OUTSIDE_WINDOW",
          failureReason: "OUTSIDE_WINDOW",
        });
        return makeOutcome("OUTSIDE_WINDOW");
      }

      // 3. Parse input (QR vs TICKET_CODE)
      let parsed;
      try {
        parsed = classifyScanInput(trimmed);
      } catch {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: null,
          actorId,
          detailCode: "TICKET_NOT_FOUND",
          failureReason: "INVALID_CODE_LENGTH",
        });
        return makeOutcome("TICKET_NOT_FOUND");
      }

      let lookupTicketId: string | null = null;
      let lookupTicketCode: string | null = null;
      let scannedQrVersion: number | null = null;

      if (parsed.mode === "QR") {
        const verified = verifyTicketQr(parsed.qrContent, getEnv().TICKET_QR_SECRET);
        if (!verified.ok) {
          await writeCheckInLog(tx, {
            eventId,
            ticketId: null,
            actorId,
            detailCode: "INVALID_SIGNATURE",
            failureReason: verified.reason,
          });
          return makeOutcome("INVALID_SIGNATURE");
        }
        lookupTicketId = verified.payload.id;
        scannedQrVersion = verified.payload.v ?? 1;
      } else {
        lookupTicketCode = parsed.ticketCode;
      }

      // 4. Lock ticket row FOR UPDATE OF t
      const ticketResult =
        lookupTicketId !== null
          ? await tx.execute(sql`
              SELECT
                t.id,
                t.status,
                t.qr_version,
                t.used_at,
                oi.zone_name_snapshot,
                oi.seat_label_snapshot,
                o.event_id,
                COALESCE(owner_u.name, u.name) AS buyer_name
              FROM tickets t
              INNER JOIN order_items oi ON oi.id = t.order_item_id
              INNER JOIN orders o ON o.id = oi.order_id
              INNER JOIN users u ON u.id = o.user_id
              LEFT JOIN users owner_u ON owner_u.id = t.owner_user_id
              WHERE t.id = ${lookupTicketId}::uuid
              FOR UPDATE OF t
            `)
          : await tx.execute(sql`
              SELECT
                t.id,
                t.status,
                t.qr_version,
                t.used_at,
                oi.zone_name_snapshot,
                oi.seat_label_snapshot,
                o.event_id,
                COALESCE(owner_u.name, u.name) AS buyer_name
              FROM tickets t
              INNER JOIN order_items oi ON oi.id = t.order_item_id
              INNER JOIN orders o ON o.id = oi.order_id
              INNER JOIN users u ON u.id = o.user_id
              LEFT JOIN users owner_u ON owner_u.id = t.owner_user_id
              WHERE t.ticket_code = ${lookupTicketCode}
              FOR UPDATE OF t
            `);

      const ticketRow = Array.from(ticketResult)[0] as LockedTicketRow | undefined;

      // 5. Not found
      if (!ticketRow) {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: null,
          actorId,
          detailCode: "TICKET_NOT_FOUND",
          failureReason: "TICKET_NOT_FOUND",
        });
        return makeOutcome("TICKET_NOT_FOUND");
      }

      // 5b. Reject rotated/revoked QR version after ticket transfer
      if (scannedQrVersion !== null && scannedQrVersion !== Number(ticketRow.qr_version ?? 1)) {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: ticketRow.id,
          actorId,
          detailCode: "INVALID_SIGNATURE",
          failureReason: "QR_VERSION_REVOKED",
        });
        return makeOutcome("INVALID_SIGNATURE");
      }

      // 6. Cross-event ticket: strict redaction & ticketId = null in check_in_logs
      if (ticketRow.event_id !== eventId) {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: null,
          actorId,
          detailCode: "WRONG_EVENT",
          failureReason: "WRONG_EVENT",
        });
        return redactWrongEventOutcome();
      }

      matchedTicketIdForRaceFallback = ticketRow.id;
      const ticketMeta = {
        ticketId: ticketRow.id,
        buyerName: ticketRow.buyer_name,
        zoneName: ticketRow.zone_name_snapshot,
        seatLabel: ticketRow.seat_label_snapshot,
        usedAt: toDateOrNull(ticketRow.used_at),
      };

      // 7. Evaluate ticket status
      if (ticketRow.status === "USED") {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: ticketRow.id,
          actorId,
          detailCode: "ALREADY_CHECKED_IN",
          failureReason: "ALREADY_CHECKED_IN",
        });
        return makeOutcome("ALREADY_CHECKED_IN", ticketMeta);
      }

      if (ticketRow.status === "REFUND_PENDING") {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: ticketRow.id,
          actorId,
          detailCode: "TICKET_REFUND_PENDING",
          failureReason: "TICKET_REFUND_PENDING",
        });
        return makeOutcome("TICKET_REFUND_PENDING", { ...ticketMeta, usedAt: null });
      }

      if (ticketRow.status === "REFUNDED") {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: ticketRow.id,
          actorId,
          detailCode: "TICKET_REFUNDED",
          failureReason: "TICKET_REFUNDED",
        });
        return makeOutcome("TICKET_REFUNDED", { ...ticketMeta, usedAt: null });
      }

      if (ticketRow.status !== "ACTIVE") {
        await writeCheckInLog(tx, {
          eventId,
          ticketId: ticketRow.id,
          actorId,
          detailCode: "TICKET_INVALID_STATUS",
          failureReason: `TICKET_STATUS_${ticketRow.status}`,
        });
        return makeOutcome("TICKET_INVALID_STATUS", { ...ticketMeta, usedAt: null });
      }

      // 8. Transition ACTIVE -> USED atomically and record SUCCESS check-in log
      const [updated] = await tx
        .update(tickets)
        .set({ status: "USED", usedAt: now })
        .where(and(eq(tickets.id, ticketRow.id), eq(tickets.status, "ACTIVE")))
        .returning({ id: tickets.id, usedAt: tickets.usedAt });

      if (!updated) {
        const [latest] = await tx
          .select({ usedAt: tickets.usedAt })
          .from(tickets)
          .where(eq(tickets.id, ticketRow.id))
          .limit(1);
        await writeCheckInLog(tx, {
          eventId,
          ticketId: ticketRow.id,
          actorId,
          detailCode: "ALREADY_CHECKED_IN",
          failureReason: "ALREADY_CHECKED_IN",
        });
        return makeOutcome("ALREADY_CHECKED_IN", {
          ...ticketMeta,
          usedAt: latest?.usedAt ?? null,
        });
      }

      await writeCheckInLog(tx, {
        eventId,
        ticketId: ticketRow.id,
        actorId,
        detailCode: "CHECKED_IN_SUCCESS",
      });

      return makeOutcome("CHECKED_IN_SUCCESS", {
        ...ticketMeta,
        usedAt: updated.usedAt ?? now,
      });
    });
  } catch (err) {
    // Graceful fallback if ux_checkin_one_success_per_ticket fires unexpectedly
    if (isUniqueViolationOnSuccessIndex(err) && matchedTicketIdForRaceFallback) {
      const ticketId = matchedTicketIdForRaceFallback;
      const fallbackMeta = await db.transaction(async (tx) => {
        const rows = await tx.execute(sql`
          SELECT
            t.id,
            t.used_at,
            oi.zone_name_snapshot,
            oi.seat_label_snapshot,
            u.name AS buyer_name
          FROM tickets t
          INNER JOIN order_items oi ON oi.id = t.order_item_id
          INNER JOIN orders o ON o.id = oi.order_id
          INNER JOIN users u ON u.id = o.user_id
          WHERE t.id = ${ticketId}::uuid
          LIMIT 1
        `);
        const row = Array.from(rows)[0] as LockedTicketRow | undefined;
        await writeCheckInLog(tx, {
          eventId,
          ticketId,
          actorId,
          detailCode: "ALREADY_CHECKED_IN",
          failureReason: "CONCURRENT_SUCCESS_CONSTRAINT",
        });
        return row;
      });

      return makeOutcome("ALREADY_CHECKED_IN", {
        ticketId,
        buyerName: fallbackMeta?.buyer_name ?? null,
        zoneName: fallbackMeta?.zone_name_snapshot ?? null,
        seatLabel: fallbackMeta?.seat_label_snapshot ?? null,
        usedAt: fallbackMeta ? toDateOrNull(fallbackMeta.used_at) : null,
      });
    }
    throw err;
  }
}
