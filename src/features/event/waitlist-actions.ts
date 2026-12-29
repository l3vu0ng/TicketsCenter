"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { eventWaitlist, events, organizations } from "@/db/schema";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { buildBrandedEmailHtml, sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { getCurrentUser } from "@/lib/session";

const joinWaitlistSchema = z.object({
  eventId: z.string().uuid("Mã sự kiện không hợp lệ."),
  zoneId: z.string().uuid().optional().nullable(),
  email: z.string().trim().toLowerCase().email("Vui lòng nhập email hợp lệ.").max(320),
  fullName: z.string().trim().min(2, "Vui lòng nhập họ tên tối thiểu 2 ký tự.").max(200),
});

export async function joinEventWaitlistAction(input: {
  eventId: string;
  zoneId?: string | null;
  email: string;
  fullName: string;
}): Promise<ActionResult<{ alreadyRegistered: boolean }>> {
  const parsed = joinWaitlistSchema.safeParse(input);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Thông tin đăng ký danh sách chờ không hợp lệ.", "VALIDATION_ERROR");
  }

  const { eventId, zoneId, email, fullName } = parsed.data;
  const user = await getCurrentUser().catch(() => null);

  const [ev] = await db
    .select({ id: events.id, title: events.title })
    .from(events)
    .innerJoin(organizations, eq(events.organizationId, organizations.id))
    .where(
      and(
        eq(events.id, eventId),
        eq(events.status, "PUBLISHED"),
        isNull(events.archivedAt),
        eq(organizations.status, "APPROVED"),
      ),
    )
    .limit(1);

  if (!ev) {
    return fail("Sự kiện không tồn tại hoặc không còn mở công khai.", "EVENT_NOT_FOUND");
  }

  const [existing] = await db
    .select({ id: eventWaitlist.id })
    .from(eventWaitlist)
    .where(
      and(
        eq(eventWaitlist.eventId, eventId),
        eq(eventWaitlist.email, email),
        eq(eventWaitlist.status, "WAITING"),
      ),
    )
    .limit(1);

  if (existing) {
    return ok({ alreadyRegistered: true });
  }

  await db.insert(eventWaitlist).values({
    eventId,
    zoneId: zoneId ?? null,
    userId: user?.id ?? null,
    email,
    fullName,
    status: "WAITING",
  });

  try {
    const eventUrl = `${getEnv().BETTER_AUTH_URL.replace(/\/$/, "")}/events/${eventId}`;
    await sendEmail({
      to: email,
      subject: `[TicketsCenter] Đã đăng ký danh sách chờ — ${ev.title}`,
      text: `Xin chào ${fullName},\n\nBạn đã tham gia danh sách chờ cho sự kiện "${ev.title}". Ngay khi có vé trống (từ lượt hủy giữ chỗ hoặc hoàn vé), hệ thống sẽ gửi thông báo ưu tiên đến email này.\nXem sự kiện: ${eventUrl}`,
      html: buildBrandedEmailHtml({
        heading: "Đã ghi nhận đăng ký danh sách chờ",
        greeting: `Xin chào ${fullName},`,
        paragraphs: [
          `Cảm ơn bạn đã quan tâm đến sự kiện "${ev.title}".`,
          "Hệ thống đã lưu địa chỉ email của bạn vào danh sách chờ ưu tiên. Ngay khi có ghế được giải phóng hoặc vé bổ sung, bạn sẽ nhận được thông báo sớm nhất.",
        ],
        ctaLabel: "Xem lại sự kiện",
        ctaUrl: eventUrl,
      }),
    });
  } catch {
    // Best-effort email confirmation
  }

  return ok({ alreadyRegistered: false });
}
