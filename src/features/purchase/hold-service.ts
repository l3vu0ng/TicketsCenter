import { and, asc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { db, type Database } from "@/db";
import {
  couponRedemptions,
  events,
  orders,
  organizations,
  seats,
  ticketHoldItems,
  ticketHolds,
  users,
  zones,
} from "@/db/schema";
import { appendAuditLog } from "@/lib/audit";
import { HOLD_DURATION_MS } from "@/lib/money";
import {
  type CreateHoldInput,
  cancelHoldSchema,
  createHoldSchema,
  uuidSchema,
} from "./validators";

export type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type HoldReleaseReason = "EXPIRED" | "USER_CANCEL" | "EVENT_CANCELLED";

export type HoldServiceErrorCode =
  | "VALIDATION_ERROR"
  | "EMAIL_NOT_VERIFIED"
  | "EVENT_NOT_FOUND"
  | "EVENT_NOT_AVAILABLE"
  | "OUTSIDE_SALE_WINDOW"
  | "ACTIVE_HOLD_EXISTS"
  | "SEAT_UNAVAILABLE"
  | "INSUFFICIENT_CAPACITY"
  | "HOLD_NOT_FOUND"
  | "FORBIDDEN";

export interface HoldServiceErrorDetails {
  existingHoldId?: string;
  existingHoldEventId?: string;
  existingHoldExpiresAt?: Date;
}

export class HoldServiceError extends Error {
  readonly code: HoldServiceErrorCode;
  readonly details?: HoldServiceErrorDetails;

  constructor(
    code: HoldServiceErrorCode,
    message: string,
    details?: HoldServiceErrorDetails,
  ) {
    super(message);
    this.name = "HoldServiceError";
    this.code = code;
    this.details = details;
  }
}

export interface CreateTicketHoldResult {
  holdId: string;
  eventId: string;
  expiresAt: Date;
  totalQuantity: number;
  subtotalAmount: number;
}

export interface CancelActiveHoldResult {
  holdId: string;
  eventId: string;
  released: boolean;
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === "23505" || e.cause?.code === "23505";
}

function assertUuid(value: string, label: string): void {
  if (!uuidSchema.safeParse(value).success) {
    throw new HoldServiceError("VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
}

/**
 * Atomically releases an ACTIVE ticket hold and restores its held inventory,
 * reserved coupon redemptions, and pending orders. Idempotent: returns false
 * if the hold does not exist or is no longer ACTIVE.
 */
export async function releaseHoldById(
  tx: DbTransaction,
  holdId: string,
  reason: HoldReleaseReason,
): Promise<boolean> {
  const [hold] = await tx
    .select({
      id: ticketHolds.id,
      status: ticketHolds.status,
      userId: ticketHolds.userId,
      eventId: ticketHolds.eventId,
    })
    .from(ticketHolds)
    .where(eq(ticketHolds.id, holdId))
    .for("update");

  if (!hold || hold.status !== "ACTIVE") {
    return false;
  }

  const now = new Date();
  const items = await tx
    .select({
      id: ticketHoldItems.id,
      zoneId: ticketHoldItems.zoneId,
      seatId: ticketHoldItems.seatId,
      quantity: ticketHoldItems.quantity,
    })
    .from(ticketHoldItems)
    .where(eq(ticketHoldItems.holdId, holdId));

  const standingByZone = new Map<string, number>();
  const seatIds: string[] = [];

  for (const item of items) {
    if (item.seatId) {
      seatIds.push(item.seatId);
    } else if (item.quantity > 0) {
      standingByZone.set(item.zoneId, (standingByZone.get(item.zoneId) ?? 0) + item.quantity);
    }
  }

  // Deterministic lock order (zones ASC -> seats ASC) matches createTicketHold to prevent deadlocks
  const sortedZoneIds = [...standingByZone.keys()].sort((a, b) => a.localeCompare(b));
  if (sortedZoneIds.length > 0) {
    await tx
      .select({ id: zones.id })
      .from(zones)
      .where(inArray(zones.id, sortedZoneIds))
      .orderBy(asc(zones.id))
      .for("update");

    for (const zoneId of sortedZoneIds) {
      const qty = standingByZone.get(zoneId) ?? 0;
      if (qty > 0) {
        await tx
          .update(zones)
          .set({
            heldQuantity: sql`GREATEST(0, ${zones.heldQuantity} - ${qty})`,
            updatedAt: now,
          })
          .where(eq(zones.id, zoneId));
      }
    }
  }

  const sortedSeatIds = [...new Set(seatIds)].sort((a, b) => a.localeCompare(b));
  if (sortedSeatIds.length > 0) {
    await tx
      .select({ id: seats.id })
      .from(seats)
      .where(inArray(seats.id, sortedSeatIds))
      .orderBy(asc(seats.id))
      .for("update");

    await tx
      .update(seats)
      .set({
        status: "AVAILABLE",
        updatedAt: now,
      })
      .where(and(inArray(seats.id, sortedSeatIds), eq(seats.status, "HELD")));
  }

  const linkedOrders = await tx
    .select({
      id: orders.id,
      status: orders.status,
    })
    .from(orders)
    .where(eq(orders.holdId, holdId))
    .orderBy(asc(orders.id))
    .for("update");

  if (linkedOrders.length > 0) {
    const orderIds = linkedOrders.map((o) => o.id);

    await tx
      .update(couponRedemptions)
      .set({
        status: "RELEASED",
        releasedAt: now,
      })
      .where(
        and(
          inArray(couponRedemptions.orderId, orderIds),
          eq(couponRedemptions.status, "RESERVED"),
        ),
      );

    const targetOrderStatus = reason === "EXPIRED" ? "EXPIRED" : "CANCELLED";
    await tx
      .update(orders)
      .set({
        status: targetOrderStatus,
        updatedAt: now,
      })
      .where(and(inArray(orders.id, orderIds), eq(orders.status, "PENDING_PAYMENT")));
  }

  await tx
    .update(ticketHolds)
    .set({
      status: "RELEASED",
      updatedAt: now,
    })
    .where(eq(ticketHolds.id, holdId));

  return true;
}

/**
 * Finds and releases expired ACTIVE holds matching `userId` and/or `eventId` inline
 * within the caller's transaction.
 */
export async function releaseExpiredHoldsForScope(
  tx: DbTransaction,
  scope: { userId?: string; eventId?: string },
): Promise<number> {
  const scopeConditions = [];
  if (scope.userId) {
    scopeConditions.push(eq(ticketHolds.userId, scope.userId));
  }
  if (scope.eventId) {
    scopeConditions.push(eq(ticketHolds.eventId, scope.eventId));
  }
  if (scopeConditions.length === 0) {
    return 0;
  }

  const scopeFilter =
    scopeConditions.length === 1 ? scopeConditions[0]! : or(...scopeConditions)!;

  const now = new Date();
  const expiredHolds = await tx
    .select({ id: ticketHolds.id })
    .from(ticketHolds)
    .where(
      and(
        eq(ticketHolds.status, "ACTIVE"),
        lte(ticketHolds.expiresAt, now),
        scopeFilter,
      ),
    )
    .orderBy(asc(ticketHolds.id))
    .for("update");

  let released = 0;
  for (const row of expiredHolds) {
    if (await releaseHoldById(tx, row.id, "EXPIRED")) {
      released += 1;
    }
  }
  return released;
}

/**
 * Releases up to `limit` expired ACTIVE holds matching `userId` and/or `eventId`,
 * each in its own short transaction (`FOR UPDATE SKIP LOCKED`), so locks are never
 * held across multiple holds or inverted against a subsequent hold-creation tx.
 */
export async function releaseExpiredHoldsForScopeStandalone(
  scope: { userId?: string; eventId?: string },
  limit = 50,
): Promise<number> {
  const scopeConditions = [];
  if (scope.userId) {
    scopeConditions.push(eq(ticketHolds.userId, scope.userId));
  }
  if (scope.eventId) {
    scopeConditions.push(eq(ticketHolds.eventId, scope.eventId));
  }
  if (scopeConditions.length === 0) {
    return 0;
  }

  const scopeFilter =
    scopeConditions.length === 1 ? scopeConditions[0]! : or(...scopeConditions)!;
  const safeLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(Math.floor(limit), 500))
    : 50;

  let released = 0;
  for (let i = 0; i < safeLimit; i += 1) {
    const outcome = await db.transaction(async (tx) => {
      const now = new Date();
      const [row] = await tx
        .select({ id: ticketHolds.id })
        .from(ticketHolds)
        .where(
          and(
            eq(ticketHolds.status, "ACTIVE"),
            lte(ticketHolds.expiresAt, now),
            scopeFilter,
          ),
        )
        .orderBy(asc(ticketHolds.expiresAt), asc(ticketHolds.id))
        .limit(1)
        .for("update", { skipLocked: true });

      if (!row) return "DONE" as const;
      const didRelease = await releaseHoldById(tx, row.id, "EXPIRED");
      return didRelease ? ("RELEASED" as const) : ("SKIPPED" as const);
    });

    if (outcome === "DONE") {
      break;
    }
    if (outcome === "RELEASED") {
      released += 1;
    }
  }
  return released;
}

/**
 * Releases up to `limit` expired ACTIVE holds globally, each in its own short
 * transaction using FOR UPDATE SKIP LOCKED so no locks are held across holds
 * and concurrent cron executions never contend or deadlock.
 */
export async function releaseExpiredHoldsBatch(limit = 50): Promise<number> {
  const safeLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(Math.floor(limit), 500))
    : 50;

  let released = 0;
  for (let i = 0; i < safeLimit; i += 1) {
    const outcome = await db.transaction(async (tx) => {
      const now = new Date();
      const [row] = await tx
        .select({ id: ticketHolds.id })
        .from(ticketHolds)
        .where(and(eq(ticketHolds.status, "ACTIVE"), lte(ticketHolds.expiresAt, now)))
        .orderBy(asc(ticketHolds.expiresAt), asc(ticketHolds.id))
        .limit(1)
        .for("update", { skipLocked: true });

      if (!row) return "DONE" as const;
      const didRelease = await releaseHoldById(tx, row.id, "EXPIRED");
      return didRelease ? ("RELEASED" as const) : ("SKIPPED" as const);
    });

    if (outcome === "DONE") {
      break;
    }
    if (outcome === "RELEASED") {
      released += 1;
    }
  }
  return released;
}

/**
 * Atomically creates a 10-minute ticket hold for a verified active buyer.
 * Enforces 1 active hold per user (releasing expired holds inline first in
 * separate short transactions), sale window, event availability, and canonical
 * anti-deadlock locking (`events -> zones ASC -> seats ASC`).
 */
export async function createTicketHold(
  userId: string,
  input: CreateHoldInput,
): Promise<CreateTicketHoldResult> {
  assertUuid(userId, "Mã người dùng");

  const parsed = createHoldSchema.safeParse(input);
  if (!parsed.success) {
    throw new HoldServiceError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Dữ liệu giữ chỗ không hợp lệ.",
    );
  }
  const data = parsed.data;

  // Release expired holds for this user OR event in separate short transactions
  // BEFORE entering the main hold-creation transaction (prevents seats -> zones lock inversion).
  await releaseExpiredHoldsForScopeStandalone({ userId, eventId: data.eventId });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const outcome = await db.transaction(
      async (
        tx,
      ): Promise<
        | { kind: "CREATED"; result: CreateTicketHoldResult }
        | { kind: "EXPIRED_USER_HOLD"; expiredHoldId: string }
      > => {
        // Serialize concurrent hold attempts by the same buyer
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`hold-user:${userId}`}))`);

        // 1. Verify user is ACTIVE and emailVerified === true
        const [userRow] = await tx
          .select({
            id: users.id,
            status: users.status,
            emailVerified: users.emailVerified,
          })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);

        if (!userRow || userRow.status !== "ACTIVE") {
          throw new HoldServiceError(
            "FORBIDDEN",
            "Tài khoản không hợp lệ hoặc đã bị vô hiệu hóa.",
          );
        }
        if (!userRow.emailVerified) {
          throw new HoldServiceError(
            "EMAIL_NOT_VERIFIED",
            "Vui lòng xác minh địa chỉ email trước khi giữ chỗ và mua vé.",
          );
        }

        // 2. Lock event FOR SHARE first (canonical order: events -> ticket_holds -> zones -> seats)
        const [ev] = await tx
          .select({
            id: events.id,
            organizationId: events.organizationId,
            status: events.status,
            archivedAt: events.archivedAt,
            saleStart: events.saleStart,
            saleEnd: events.saleEnd,
          })
          .from(events)
          .where(eq(events.id, data.eventId))
          .for("share");

        if (!ev) {
          throw new HoldServiceError("EVENT_NOT_FOUND", "Không tìm thấy sự kiện.");
        }

        const [org] = await tx
          .select({ id: organizations.id, status: organizations.status })
          .from(organizations)
          .where(eq(organizations.id, ev.organizationId))
          .limit(1);

        if (
          ev.status !== "PUBLISHED" ||
          ev.archivedAt !== null ||
          !org ||
          org.status !== "APPROVED"
        ) {
          throw new HoldServiceError(
            "EVENT_NOT_AVAILABLE",
            "Sự kiện hiện không khả dụng để đặt vé.",
          );
        }

        const now = new Date();
        if (now.getTime() < ev.saleStart.getTime() || now.getTime() >= ev.saleEnd.getTime()) {
          throw new HoldServiceError(
            "OUTSIDE_SALE_WINDOW",
            now.getTime() < ev.saleStart.getTime()
              ? "Sự kiện chưa đến thời gian mở bán vé."
              : "Thời gian mở bán vé cho sự kiện này đã kết thúc.",
          );
        }

        // 3. Check if user still has an ACTIVE hold
        const [existingHold] = await tx
          .select({
            id: ticketHolds.id,
            eventId: ticketHolds.eventId,
            expiresAt: ticketHolds.expiresAt,
          })
          .from(ticketHolds)
          .where(and(eq(ticketHolds.userId, userId), eq(ticketHolds.status, "ACTIVE")))
          .limit(1);

        if (existingHold) {
          if (existingHold.expiresAt.getTime() <= now.getTime() && attempt === 0) {
            // Narrow race: user's hold expired right after the standalone sweep.
            // Exit cleanly without holding zone/seat locks, release in its own short tx, then retry once.
            return { kind: "EXPIRED_USER_HOLD", expiredHoldId: existingHold.id };
          }
          throw new HoldServiceError(
            "ACTIVE_HOLD_EXISTS",
            "Bạn đang có một lượt giữ chỗ chưa thanh toán. Vui lòng tiếp tục thanh toán hoặc hủy lượt giữ chỗ cũ trước khi đặt vé mới.",
            {
              existingHoldId: existingHold.id,
              existingHoldEventId: existingHold.eventId,
              existingHoldExpiresAt: existingHold.expiresAt,
            },
          );
        }

        // 4. Determine all involved zones and lock deterministically: zones ASC -> seats ASC
        const sortedSeatIds = [...data.seatIds].sort((a, b) => a.localeCompare(b));
        const sortedStandingItems = [...data.standingItems].sort((a, b) =>
          a.zoneId.localeCompare(b.zoneId),
        );

        const zoneIdSet = new Set<string>(sortedStandingItems.map((item) => item.zoneId));

        if (sortedSeatIds.length > 0) {
          const seatZoneLookup = await tx
            .select({ id: seats.id, zoneId: seats.zoneId })
            .from(seats)
            .where(inArray(seats.id, sortedSeatIds));

          if (seatZoneLookup.length !== sortedSeatIds.length) {
            throw new HoldServiceError(
              "SEAT_UNAVAILABLE",
              "Một hoặc nhiều ghế đã chọn không tồn tại hoặc không khả dụng.",
            );
          }

          for (const row of seatZoneLookup) {
            zoneIdSet.add(row.zoneId);
          }
        }

        const allZoneIds = [...zoneIdSet].sort((a, b) => a.localeCompare(b));
        const lockedZones =
          allZoneIds.length > 0
            ? await tx
                .select({
                  id: zones.id,
                  eventId: zones.eventId,
                  name: zones.name,
                  type: zones.type,
                  price: zones.price,
                  capacity: zones.capacity,
                  heldQuantity: zones.heldQuantity,
                  soldQuantity: zones.soldQuantity,
                })
                .from(zones)
                .where(inArray(zones.id, allZoneIds))
                .orderBy(asc(zones.id))
                .for("update")
            : [];

        const zoneMap = new Map(lockedZones.map((z) => [z.id, z]));

        // 5a. Validate standing items & remaining capacity
        for (const item of sortedStandingItems) {
          const zone = zoneMap.get(item.zoneId);
          if (!zone || zone.eventId !== data.eventId || zone.type !== "STANDING") {
            throw new HoldServiceError(
              "VALIDATION_ERROR",
              "Khu vực vé đứng không hợp lệ cho sự kiện này.",
            );
          }
          const remaining = (zone.capacity ?? 0) - zone.heldQuantity - zone.soldQuantity;
          if (zone.capacity === null || remaining < item.quantity) {
            throw new HoldServiceError(
              "INSUFFICIENT_CAPACITY",
              `Khu "${zone.name}" chỉ còn ${Math.max(0, remaining)} vé trống.`,
            );
          }
        }

        // 5b. Lock and validate seated items
        const lockedSeats =
          sortedSeatIds.length > 0
            ? await tx
                .select({
                  id: seats.id,
                  zoneId: seats.zoneId,
                  label: seats.label,
                  status: seats.status,
                })
                .from(seats)
                .where(inArray(seats.id, sortedSeatIds))
                .orderBy(asc(seats.id))
                .for("update")
            : [];

        if (lockedSeats.length !== sortedSeatIds.length) {
          throw new HoldServiceError(
            "SEAT_UNAVAILABLE",
            "Một hoặc nhiều ghế đã chọn không còn khả dụng.",
          );
        }

        for (const seat of lockedSeats) {
          const zone = zoneMap.get(seat.zoneId);
          if (
            !zone ||
            zone.eventId !== data.eventId ||
            zone.type !== "SEATED" ||
            seat.status !== "AVAILABLE"
          ) {
            throw new HoldServiceError(
              "SEAT_UNAVAILABLE",
              `Ghế ${seat.label} vừa được người khác giữ hoặc không khả dụng. Vui lòng chọn ghế khác.`,
            );
          }
        }

        // 6. Create ticket_holds row (10-minute TTL)
        const holdCreatedAt = new Date();
        const expiresAt = new Date(holdCreatedAt.getTime() + HOLD_DURATION_MS);

        let createdHold: { id: string } | undefined;
        try {
          const [inserted] = await tx
            .insert(ticketHolds)
            .values({
              userId,
              eventId: data.eventId,
              status: "ACTIVE",
              expiresAt,
              createdAt: holdCreatedAt,
              updatedAt: holdCreatedAt,
            })
            .returning({ id: ticketHolds.id });
          createdHold = inserted;
        } catch (err) {
          if (isPgUniqueViolation(err)) {
            throw new HoldServiceError(
              "ACTIVE_HOLD_EXISTS",
              "Bạn đang có một lượt giữ chỗ chưa thanh toán. Vui lòng tiếp tục thanh toán hoặc hủy lượt giữ chỗ cũ.",
            );
          }
          throw err;
        }

        if (!createdHold) {
          throw new HoldServiceError("VALIDATION_ERROR", "Không thể khởi tạo lượt giữ chỗ.");
        }

        // 7. Snapshot unit prices into ticket_hold_items
        const itemValues: Array<{
          holdId: string;
          zoneId: string;
          seatId: string | null;
          quantity: number;
          unitPrice: number;
        }> = [];

        let totalQuantity = 0;
        let subtotalAmount = 0;

        for (const seat of lockedSeats) {
          const zone = zoneMap.get(seat.zoneId)!;
          itemValues.push({
            holdId: createdHold.id,
            zoneId: seat.zoneId,
            seatId: seat.id,
            quantity: 1,
            unitPrice: zone.price,
          });
          totalQuantity += 1;
          subtotalAmount += zone.price;
        }

        for (const item of sortedStandingItems) {
          const zone = zoneMap.get(item.zoneId)!;
          itemValues.push({
            holdId: createdHold.id,
            zoneId: item.zoneId,
            seatId: null,
            quantity: item.quantity,
            unitPrice: zone.price,
          });
          totalQuantity += item.quantity;
          subtotalAmount += zone.price * item.quantity;
        }

        await tx.insert(ticketHoldItems).values(itemValues);

        // 8. Reserve seats and standing quotas
        if (sortedSeatIds.length > 0) {
          await tx
            .update(seats)
            .set({
              status: "HELD",
              updatedAt: holdCreatedAt,
            })
            .where(inArray(seats.id, sortedSeatIds));
        }

        for (const item of sortedStandingItems) {
          await tx
            .update(zones)
            .set({
              heldQuantity: sql`${zones.heldQuantity} + ${item.quantity}`,
              updatedAt: holdCreatedAt,
            })
            .where(eq(zones.id, item.zoneId));
        }

        // 9. Audit log
        await appendAuditLog(tx, {
          actorId: userId,
          action: "TICKET_HOLD_CREATED",
          entityType: "TICKET_HOLD",
          entityId: createdHold.id,
          metadata: {
            eventId: data.eventId,
            totalQuantity,
            subtotalAmount,
            expiresAt: expiresAt.toISOString(),
          },
        });

        return {
          kind: "CREATED",
          result: {
            holdId: createdHold.id,
            eventId: data.eventId,
            expiresAt,
            totalQuantity,
            subtotalAmount,
          },
        };
      },
    );

    if (outcome.kind === "CREATED") {
      return outcome.result;
    }

    await db.transaction((tx) => releaseHoldById(tx, outcome.expiredHoldId, "EXPIRED"));
  }

  throw new HoldServiceError(
    "ACTIVE_HOLD_EXISTS",
    "Bạn đang có một lượt giữ chỗ chưa thanh toán. Vui lòng thử lại sau giây lát.",
  );
}

/**
 * Cancels an active hold owned by `userId`, releasing its inventory and any
 * unpaid PENDING_PAYMENT order. Allows cancelling as long as the order is not PAID;
 * returns cleanly if the hold was already released/expired.
 */
export async function cancelActiveHold(
  userId: string,
  holdId: string,
): Promise<CancelActiveHoldResult> {
  assertUuid(userId, "Mã người dùng");
  const parsed = cancelHoldSchema.safeParse({ holdId });
  if (!parsed.success) {
    throw new HoldServiceError("VALIDATION_ERROR", "Mã lượt giữ chỗ không hợp lệ.");
  }

  return db.transaction(async (tx) => {
    const [hold] = await tx
      .select({
        id: ticketHolds.id,
        userId: ticketHolds.userId,
        eventId: ticketHolds.eventId,
        status: ticketHolds.status,
      })
      .from(ticketHolds)
      .where(eq(ticketHolds.id, parsed.data.holdId))
      .for("update");

    if (!hold) {
      throw new HoldServiceError("HOLD_NOT_FOUND", "Không tìm thấy lượt giữ chỗ.");
    }
    if (hold.userId !== userId) {
      throw new HoldServiceError("FORBIDDEN", "Bạn không có quyền hủy lượt giữ chỗ này.");
    }
    if (hold.status === "CONSUMED") {
      throw new HoldServiceError(
        "FORBIDDEN",
        "Lượt giữ chỗ đã hoàn tất thanh toán và không thể hủy.",
      );
    }

    if (hold.status === "RELEASED") {
      return { holdId: hold.id, eventId: hold.eventId, released: false };
    }

    // Release first so lock order stays strictly ticket_holds -> zones -> seats -> orders
    const released = await releaseHoldById(tx, hold.id, "USER_CANCEL");

    const linkedOrders = await tx
      .select({ id: orders.id, status: orders.status })
      .from(orders)
      .where(eq(orders.holdId, hold.id));

    if (linkedOrders.some((o) => o.status === "PAID")) {
      throw new HoldServiceError(
        "FORBIDDEN",
        "Đơn hàng đã thanh toán không thể hủy giữ chỗ.",
      );
    }

    if (released) {
      await appendAuditLog(tx, {
        actorId: userId,
        action: "TICKET_HOLD_CANCELLED",
        entityType: "TICKET_HOLD",
        entityId: hold.id,
        metadata: {
          eventId: hold.eventId,
        },
      });
    }

    return { holdId: hold.id, eventId: hold.eventId, released };
  });
}
