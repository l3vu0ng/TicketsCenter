import { inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getTestDb,
  isTestDbReady,
  makeTestEmail,
  makeTestUsername,
  uniqueTestSuffix,
} from "@/db/__tests__/test-db";
import {
  eventCategories,
  events,
  organizations,
  users,
  zones,
} from "@/db/schema";
import { listPublicCatalogEvents } from "../catalog-queries";

const dbReady = await isTestDbReady();

describe.skipIf(!dbReady)("public catalog queries integration", () => {
  const db = getTestDb();
  const suffix = uniqueTestSuffix();
  const marker = `CAT5_${suffix}`;

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdEventIds: string[] = [];

  let catMusicId: string;
  let catMusicSlug: string;
  let catTechId: string;
  let catTechSlug: string;

  let publishedVisibleId: string;
  let publishedExpensiveId: string;
  let publishedArchivedId: string;
  let draftEventId: string;
  let pendingEventId: string;
  let rejectedEventId: string;
  let cancelledEventId: string;
  let unapprovedOrgEventId: string;

  beforeAll(async () => {
    const [owner1] = await db
      .insert(users)
      .values({
        email: makeTestEmail("cat-own1"),
        emailVerified: true,
        name: "Catalog Owner 1",
        username: makeTestUsername("cat_own1"),
        platformRole: "CUSTOMER",
        status: "ACTIVE",
      })
      .returning({ id: users.id });

    const [owner2] = await db
      .insert(users)
      .values({
        email: makeTestEmail("cat-own2"),
        emailVerified: true,
        name: "Catalog Owner 2",
        username: makeTestUsername("cat_own2"),
        platformRole: "CUSTOMER",
        status: "ACTIVE",
      })
      .returning({ id: users.id });

    if (!owner1 || !owner2) throw new Error("Failed to seed catalog test users");
    createdUserIds.push(owner1.id, owner2.id);

    catMusicSlug = `cat5-music-${suffix}`;
    catTechSlug = `cat5-tech-${suffix}`;

    const [catMusic, catTech] = await db
      .insert(eventCategories)
      .values([
        { name: `Âm nhạc ${suffix}`, slug: catMusicSlug },
        { name: `Công nghệ ${suffix}`, slug: catTechSlug },
      ])
      .returning({ id: eventCategories.id });

    if (!catMusic || !catTech) throw new Error("Failed to seed categories");
    catMusicId = catMusic.id;
    catTechId = catTech.id;
    createdCategoryIds.push(catMusicId, catTechId);

    const [approvedOrg, pendingOrg] = await db
      .insert(organizations)
      .values([
        {
          requesterId: owner1.id,
          name: `Approved Org ${marker}`,
          contactEmail: `app-${suffix}@test.local`,
          status: "APPROVED",
          decidedAt: new Date(),
        },
        {
          requesterId: owner2.id,
          name: `Pending Org ${marker}`,
          contactEmail: `pend-${suffix}@test.local`,
          status: "PENDING_APPROVAL",
        },
      ])
      .returning({ id: organizations.id });

    if (!approvedOrg || !pendingOrg) throw new Error("Failed to seed orgs");
    createdOrgIds.push(approvedOrg.id, pendingOrg.id);

    const now = Date.now();
    const hour = 3_600_000;
    const makeWindow = (startOffsetHours: number) => ({
      saleStart: new Date(now - 2 * hour),
      saleEnd: new Date(now + (startOffsetHours - 1) * hour),
      startTime: new Date(now + startOffsetHours * hour),
      endTime: new Date(now + (startOffsetHours + 3) * hour),
    });

    const inserted = await db
      .insert(events)
      .values([
        {
          organizationId: approvedOrg.id,
          categoryId: catMusicId,
          title: `${marker} Concert Giá Rẻ`,
          description: "Sự kiện âm nhạc công khai.",
          venueName: "Nhà hát Lớn",
          venueAddress: "01 Tràng Tiền, Hà Nội",
          coverImageUrl: "https://example.supabase.co/storage/v1/object/public/event-covers/a.jpg",
          status: "DRAFT",
          ...makeWindow(24),
        },
        {
          organizationId: approvedOrg.id,
          categoryId: catTechId,
          title: `${marker} Tech Summit 100% Live`,
          description: "Hội thảo công nghệ công khai.",
          venueName: "SECC Quận 7",
          venueAddress: "799 Nguyễn Văn Linh, TP.HCM",
          coverImageUrl: "https://example.supabase.co/storage/v1/object/public/event-covers/b.jpg",
          status: "DRAFT",
          ...makeWindow(48),
        },
        {
          organizationId: approvedOrg.id,
          categoryId: catMusicId,
          title: `${marker} Archived Published`,
          description: "Sự kiện đã lưu trữ.",
          venueName: "Sân khấu Ẩn",
          venueAddress: "Hà Nội",
          status: "PUBLISHED",
          archivedAt: new Date(),
          archiveReason: "Ẩn thử nghiệm",
          ...makeWindow(30),
        },
        {
          organizationId: approvedOrg.id,
          categoryId: catMusicId,
          title: `${marker} Draft Event`,
          description: "Bản nháp.",
          venueName: "Venue",
          venueAddress: "Addr",
          status: "DRAFT",
          ...makeWindow(30),
        },
        {
          organizationId: approvedOrg.id,
          categoryId: catMusicId,
          title: `${marker} Pending Event`,
          description: "Chờ duyệt.",
          venueName: "Venue",
          venueAddress: "Addr",
          status: "PENDING_APPROVAL",
          ...makeWindow(30),
        },
        {
          organizationId: approvedOrg.id,
          categoryId: catMusicId,
          title: `${marker} Rejected Event`,
          description: "Bị từ chối.",
          venueName: "Venue",
          venueAddress: "Addr",
          status: "REJECTED",
          rejectionReason: "Không đạt",
          ...makeWindow(30),
        },
        {
          organizationId: approvedOrg.id,
          categoryId: catMusicId,
          title: `${marker} Cancelled Event`,
          description: "Đã hủy.",
          venueName: "Venue",
          venueAddress: "Addr",
          status: "CANCELLED",
          ...makeWindow(30),
        },
        {
          organizationId: pendingOrg.id,
          categoryId: catMusicId,
          title: `${marker} Unapproved Org Published`,
          description: "Tổ chức chưa duyệt.",
          venueName: "Venue",
          venueAddress: "Addr",
          status: "PUBLISHED",
          ...makeWindow(30),
        },
      ])
      .returning({ id: events.id });

    const [
      rVisible,
      rExpensive,
      rArchived,
      rDraft,
      rPending,
      rRejected,
      rCancelled,
      rUnapproved,
    ] = inserted;
    if (
      !rVisible ||
      !rExpensive ||
      !rArchived ||
      !rDraft ||
      !rPending ||
      !rRejected ||
      !rCancelled ||
      !rUnapproved
    ) {
      throw new Error("Failed to seed 8 catalog events");
    }
    publishedVisibleId = rVisible.id;
    publishedExpensiveId = rExpensive.id;
    publishedArchivedId = rArchived.id;
    draftEventId = rDraft.id;
    pendingEventId = rPending.id;
    rejectedEventId = rRejected.id;
    cancelledEventId = rCancelled.id;
    unapprovedOrgEventId = rUnapproved.id;
    createdEventIds.push(...inserted.map((r) => r.id));

    // Seed zones with distinct prices to verify MIN(price) & price sorting
    await db.insert(zones).values([
      {
        eventId: publishedVisibleId,
        name: "Standard",
        type: "STANDING",
        price: 250000,
        capacity: 100,
      },
      {
        eventId: publishedVisibleId,
        name: "VIP",
        type: "STANDING",
        price: 750000,
        capacity: 50,
      },
      {
        eventId: publishedExpensiveId,
        name: "Early Bird",
        type: "STANDING",
        price: 900000,
        capacity: 80,
      },
      {
        eventId: publishedExpensiveId,
        name: "Executive",
        type: "STANDING",
        price: 1500000,
        capacity: 20,
      },
    ]);

    // Publish after zones exist to satisfy trg_protect_published_zone_layout
    await db
      .update(events)
      .set({ status: "PUBLISHED" })
      .where(inArray(events.id, [publishedVisibleId, publishedExpensiveId]));
  });

  afterAll(async () => {
    await db
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
        if (createdEventIds.length > 0) {
          await tx.delete(events).where(inArray(events.id, createdEventIds));
        }
        if (createdOrgIds.length > 0) {
          await tx.delete(organizations).where(inArray(organizations.id, createdOrgIds));
        }
        if (createdCategoryIds.length > 0) {
          await tx
            .delete(eventCategories)
            .where(inArray(eventCategories.id, createdCategoryIds));
        }
      })
      .catch(async () => {
        if (createdEventIds.length > 0) {
          await db.delete(events).where(inArray(events.id, createdEventIds)).catch(() => undefined);
        }
        if (createdOrgIds.length > 0) {
          await db
            .delete(organizations)
            .where(inArray(organizations.id, createdOrgIds))
            .catch(() => undefined);
        }
        if (createdCategoryIds.length > 0) {
          await db
            .delete(eventCategories)
            .where(inArray(eventCategories.id, createdCategoryIds))
            .catch(() => undefined);
        }
      });

    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
    }
  });

  it("strictly excludes non-PUBLISHED, archived PUBLISHED, and unapproved-org events", async () => {
    const res = await listPublicCatalogEvents({ keyword: marker, page: 1, pageSize: 20 });
    const ids = res.items.map((item) => item.id);

    expect(res.total).toBe(2);
    expect(ids).toContain(publishedVisibleId);
    expect(ids).toContain(publishedExpensiveId);

    expect(ids).not.toContain(publishedArchivedId);
    expect(ids).not.toContain(draftEventId);
    expect(ids).not.toContain(pendingEventId);
    expect(ids).not.toContain(rejectedEventId);
    expect(ids).not.toContain(cancelledEventId);
    expect(ids).not.toContain(unapprovedOrgEventId);
  });

  it("computes accurate minPrice across zones and supports price_asc / price_desc sorting", async () => {
    const ascRes = await listPublicCatalogEvents({
      keyword: marker,
      sort: "price_asc",
      page: 1,
      pageSize: 10,
    });
    expect(ascRes.items.map((i) => i.id)).toEqual([publishedVisibleId, publishedExpensiveId]);
    expect(ascRes.items[0]?.minPrice).toBe(250000);
    expect(ascRes.items[1]?.minPrice).toBe(900000);

    const descRes = await listPublicCatalogEvents({
      keyword: marker,
      sort: "price_desc",
      page: 1,
      pageSize: 10,
    });
    expect(descRes.items.map((i) => i.id)).toEqual([publishedExpensiveId, publishedVisibleId]);
  });

  it("filters by category slug and safely escapes LIKE wildcards in keyword", async () => {
    const musicOnly = await listPublicCatalogEvents({
      keyword: marker,
      category: catMusicSlug,
    });
    expect(musicOnly.total).toBe(1);
    expect(musicOnly.items[0]?.id).toBe(publishedVisibleId);

    const techOnly = await listPublicCatalogEvents({
      keyword: marker,
      category: catTechSlug,
    });
    expect(techOnly.total).toBe(1);
    expect(techOnly.items[0]?.id).toBe(publishedExpensiveId);

    // Literal '%' in keyword matches only the event containing "100%", not all events
    const literalPercent = await listPublicCatalogEvents({
      keyword: `${marker} Tech Summit 100%`,
    });
    expect(literalPercent.total).toBe(1);
    expect(literalPercent.items[0]?.id).toBe(publishedExpensiveId);
  });
});
