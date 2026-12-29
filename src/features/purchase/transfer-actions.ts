"use server";

import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { refundTickets, ticketTransfers, tickets, users } from "@/db/schema";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { appendAuditLog } from "@/lib/audit";
import { buildBrandedEmailHtml, sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { AuthGuardError, requireUser } from "@/lib/session";
import { uuidSchema } from "./validators";

const transferTicketSchema = z.object({
  ticketId: uuidSchema,
  recipientEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Vui lòng nhập địa chỉ email người nhận hợp lệ.")
    .max(320),
  note: z.string().trim().max(240).optional().default(""),
});

function generateRotatedTicketCode(): string {
  const token = randomBytes(4).toString("hex").toUpperCase();
  return `TKT-${token}`;
}

export async function transferTicketAction(input: {
  ticketId: string;
  recipientEmail: string;
  note?: string;
}): Promise<ActionResult<{ newTicketCode: string; recipientName: string }>> {
  try {
    const actor = await requireUser();
    const parsed = transferTicketSchema.safeParse(input);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Dữ liệu chuyển nhượng không hợp lệ.", "VALIDATION_ERROR");
    }

    const { ticketId, recipientEmail, note } = parsed.data;
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      const lockedRows = await tx.execute(sql`
        SELECT
          t.id,
          t.status,
          t.ticket_code,
          t.qr_version,
          COALESCE(t.owner_user_id, o.user_id) AS effective_owner_id,
          e.id AS event_id,
          e.title AS event_title,
          e.status AS event_status,
          e.start_time AS event_start_time,
          oi.zone_name_snapshot,
          oi.seat_label_snapshot
        FROM tickets t
        INNER JOIN order_items oi ON oi.id = t.order_item_id
        INNER JOIN orders o ON o.id = oi.order_id
        INNER JOIN events e ON e.id = o.event_id
        WHERE t.id = ${ticketId}::uuid
        FOR UPDATE OF t
      `);

      const row = Array.from(lockedRows)[0] as
        | {
            id: string;
            status: string;
            ticket_code: string;
            qr_version: number;
            effective_owner_id: string;
            event_id: string;
            event_title: string;
            event_status: string;
            event_start_time: Date | string;
            zone_name_snapshot: string;
            seat_label_snapshot: string | null;
          }
        | undefined;

      if (!row || row.effective_owner_id !== actor.id) {
        return fail("Bạn không sở hữu vé này hoặc vé không tồn tại.", "FORBIDDEN");
      }

      if (row.status !== "ACTIVE") {
        return fail("Chỉ có thể chuyển nhượng vé đang ở trạng thái hiệu lực (ACTIVE).", "INVALID_STATUS");
      }

      if (row.event_status !== "PUBLISHED") {
        return fail("Sự kiện không còn mở nên không thể chuyển nhượng vé.", "EVENT_UNAVAILABLE");
      }

      const startTime =
        row.event_start_time instanceof Date
          ? row.event_start_time
          : new Date(row.event_start_time);
      if (startTime.getTime() <= now.getTime()) {
        return fail("Không thể chuyển nhượng vé sau khi sự kiện đã bắt đầu.", "EVENT_STARTED");
      }

      const [openRefund] = await tx
        .select({ id: refundTickets.id })
        .from(refundTickets)
        .where(and(eq(refundTickets.ticketId, ticketId), eq(refundTickets.isOpen, true)))
        .limit(1);

      if (openRefund) {
        return fail("Vé đang có yêu cầu hoàn tiền nên không thể chuyển nhượng.", "REFUND_PENDING");
      }

      const [recipient] = await tx
        .select({ id: users.id, name: users.name, email: users.email, status: users.status })
        .from(users)
        .where(eq(users.email, recipientEmail))
        .limit(1);

      if (!recipient || recipient.status !== "ACTIVE") {
        return fail(
          "Không tìm thấy tài khoản TicketsCenter đang hoạt động với email người nhận này.",
          "RECIPIENT_NOT_FOUND",
        );
      }

      if (recipient.id === actor.id) {
        return fail("Bạn không thể chuyển nhượng vé cho chính tài khoản của mình.", "SELF_TRANSFER");
      }

      const nextTicketCode = generateRotatedTicketCode();
      const nextQrVersion = Number(row.qr_version ?? 1) + 1;

      await tx
        .update(tickets)
        .set({
          ownerUserId: recipient.id,
          ticketCode: nextTicketCode,
          qrVersion: nextQrVersion,
        })
        .where(eq(tickets.id, ticketId));

      await tx.insert(ticketTransfers).values({
        ticketId,
        fromUserId: actor.id,
        toUserId: recipient.id,
        toEmail: recipient.email,
        note: note || null,
      });

      await appendAuditLog(tx, {
        actorId: actor.id,
        action: "TICKET_TRANSFERRED",
        entityType: "TICKET",
        entityId: ticketId,
        metadata: {
          fromUserId: actor.id,
          toUserId: recipient.id,
          oldTicketCode: row.ticket_code,
          newTicketCode: nextTicketCode,
          qrVersion: nextQrVersion,
        },
      });

      return ok({
        newTicketCode: nextTicketCode,
        recipientName: recipient.name,
        recipientEmail: recipient.email,
        eventTitle: row.event_title,
        zoneName: row.zone_name_snapshot,
        seatLabel: row.seat_label_snapshot,
      });
    });

    if (!result.ok) {
      return result;
    }

    // Best-effort notification email to recipient
    try {
      const ticketUrl = `${getEnv().BETTER_AUTH_URL.replace(/\/$/, "")}/me/tickets/${ticketId}`;
      await sendEmail({
        to: result.data.recipientEmail,
        subject: `[TicketsCenter] Bạn vừa nhận được vé sự kiện "${result.data.eventTitle}"`,
        text: `Xin chào ${result.data.recipientName},\n\n${actor.name} vừa chuyển nhượng cho bạn 1 vé sự kiện "${result.data.eventTitle}" (${result.data.zoneName}${result.data.seatLabel ? ` · Ghế ${result.data.seatLabel}` : ""}).\nMã vé mới: ${result.data.newTicketCode}.\nXem vé và mã QR tại: ${ticketUrl}`,
        html: buildBrandedEmailHtml({
          heading: "Bạn vừa nhận được vé chuyển nhượng",
          greeting: `Xin chào ${result.data.recipientName},`,
          paragraphs: [
            `${actor.name} (${actor.email}) vừa chuyển nhượng cho bạn 1 vé tham dự sự kiện "${result.data.eventTitle}".`,
            `Khu vực: ${result.data.zoneName}${result.data.seatLabel ? ` · Ghế ${result.data.seatLabel}` : ""}. Mã QR cũ đã bị thu hồi và mã QR mới đã được cấp riêng cho tài khoản của bạn.`,
            ...(note ? [`Lời nhắn từ người gửi: "${note}"`] : []),
          ],
          ctaLabel: "Mở vé điện tử & Mã QR",
          ctaUrl: ticketUrl,
          codeLabel: "Mã vé mới của bạn",
          code: result.data.newTicketCode,
          footerNote: "Vui lòng đăng nhập bằng tài khoản TicketsCenter của bạn để xuất trình mã QR tại cổng soát vé.",
        }),
      });
    } catch {
      // Do not fail transfer if email delivery fails
    }

    revalidatePath("/me/tickets");
    revalidatePath(`/me/tickets/${ticketId}`);
    return ok({
      newTicketCode: result.data.newTicketCode,
      recipientName: result.data.recipientName,
    });
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return fail(err.message, err.code);
    }
    return fail("Không thể chuyển nhượng vé lúc này. Vui lòng thử lại sau.", "TRANSFER_FAILED");
  }
}
