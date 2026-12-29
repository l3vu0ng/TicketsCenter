"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { organizationFollows, organizations } from "@/db/schema";
import { uuidSchema } from "@/features/purchase/validators";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireUser } from "@/lib/session";

export async function toggleFollowOrganizerAction(
  organizationId: string,
): Promise<ActionResult<{ following: boolean; followerCount: number }>> {
  try {
    const user = await requireUser();
    if (!uuidSchema.safeParse(organizationId).success) {
      return fail("Mã ban tổ chức không hợp lệ.", "VALIDATION_ERROR");
    }

    const [org] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(and(eq(organizations.id, organizationId), eq(organizations.status, "APPROVED")))
      .limit(1);

    if (!org) {
      return fail("Ban tổ chức không tồn tại hoặc chưa được duyệt.", "NOT_FOUND");
    }

    const [existing] = await db
      .select({ id: organizationFollows.id })
      .from(organizationFollows)
      .where(
        and(
          eq(organizationFollows.organizationId, organizationId),
          eq(organizationFollows.userId, user.id),
        ),
      )
      .limit(1);

    let following: boolean;
    if (existing) {
      await db.delete(organizationFollows).where(eq(organizationFollows.id, existing.id));
      following = false;
    } else {
      await db
        .insert(organizationFollows)
        .values({ organizationId, userId: user.id })
        .onConflictDoNothing();
      following = true;
    }

    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(organizationFollows)
      .where(eq(organizationFollows.organizationId, organizationId));

    revalidatePath(`/organizers/${organizationId}`);
    return ok({
      following,
      followerCount: countRow?.total ?? 0,
    });
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return fail("Vui lòng đăng nhập để theo dõi ban tổ chức.", err.code);
    }
    return fail("Không thể cập nhật trạng thái theo dõi lúc này.", "FOLLOW_FAILED");
  }
}
