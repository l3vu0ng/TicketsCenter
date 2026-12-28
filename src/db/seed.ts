import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { db } from "./index";
import {
  accounts,
  commissionRules,
  coupons,
  eventCategories,
  events,
  organizationMembers,
  organizations,
  seats,
  users,
  zones,
} from "./schema";

const DEMO_PASSWORD = "TicketsCenter@2026";

const DEFAULT_CATEGORIES = [
  { name: "Âm nhạc", slug: "am-nhac" },
  { name: "Sân khấu & Nghệ thuật", slug: "san-khau-nghe-thuat" },
  { name: "Hội thảo & Workshop", slug: "hoi-thao-workshop" },
  { name: "Thể thao", slug: "the-thao" },
  { name: "Triển lãm", slug: "trien-lam" },
  { name: "Khác", slug: "khac" },
];

const DEMO_USERS = [
  {
    email: "admin@ticketscenter.vn",
    username: "admin",
    name: "Quản trị viên TicketsCenter",
    phone: "0901000001",
    platformRole: "ADMIN" as const,
  },
  {
    email: "manager@ticketscenter.vn",
    username: "manager",
    name: "Nguyễn Minh Quản Lý",
    phone: "0901000002",
    platformRole: "CUSTOMER" as const,
  },
  {
    email: "staff@ticketscenter.vn",
    username: "staff",
    name: "Trần Thu Soát Vé",
    phone: "0901000003",
    platformRole: "CUSTOMER" as const,
  },
  {
    email: "buyer@ticketscenter.vn",
    username: "buyer",
    name: "Lê Hoàng Khán Giả",
    phone: "0901000004",
    platformRole: "CUSTOMER" as const,
  },
];

async function ensureDemoUser(
  spec: (typeof DEMO_USERS)[number],
  passwordHash: string,
): Promise<string> {
  await db
    .insert(users)
    .values({
      email: spec.email,
      username: spec.username,
      displayUsername: spec.username,
      name: spec.name,
      phone: spec.phone,
      platformRole: spec.platformRole,
      emailVerified: true,
      status: "ACTIVE",
    })
    .onConflictDoNothing({ target: users.email });

  const [userRow] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, spec.email))
    .limit(1);

  if (!userRow) {
    throw new Error(`Failed to resolve seeded user: ${spec.email}`);
  }

  const [existingAccount] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userRow.id), eq(accounts.providerId, "credential")))
    .limit(1);

  if (!existingAccount) {
    await db.insert(accounts).values({
      userId: userRow.id,
      accountId: userRow.id,
      providerId: "credential",
      password: passwordHash,
    });
  }

  return userRow.id;
}

async function seed() {
  console.log("Seeding event categories...");
  for (const cat of DEFAULT_CATEGORIES) {
    await db
      .insert(eventCategories)
      .values(cat)
      .onConflictDoNothing({ target: eventCategories.slug });
  }

  const categoryRows = await db.select().from(eventCategories);
  const categoryBySlug = new Map(categoryRows.map((c) => [c.slug, c.id]));
  const musicCategoryId = categoryBySlug.get("am-nhac");
  const workshopCategoryId = categoryBySlug.get("hoi-thao-workshop");
  if (!musicCategoryId || !workshopCategoryId) {
    throw new Error("Required categories missing after seed.");
  }

  console.log("Seeding demo accounts...");
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const userIds: Record<string, string> = {};
  for (const spec of DEMO_USERS) {
    userIds[spec.username] = await ensureDemoUser(spec, passwordHash);
  }

  const adminId = userIds["admin"]!;
  const managerId = userIds["manager"]!;
  const staffId = userIds["staff"]!;

  console.log("Seeding demo organization & members...");
  const orgName = "Saigon Live Productions";
  let [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.name, orgName))
    .limit(1);

  if (!org) {
    const now = new Date();
    const [inserted] = await db
      .insert(organizations)
      .values({
        requesterId: managerId,
        reviewerId: adminId,
        name: orgName,
        contactEmail: "contact@saigonlive.vn",
        contactPhone: "02838001234",
        description: "Đơn vị tổ chức hòa nhạc độc lập và workshop nghệ thuật tại TP.HCM.",
        status: "APPROVED",
        submittedAt: now,
        decidedAt: now,
      })
      .returning({ id: organizations.id });
    org = inserted;
  }

  if (!org) {
    throw new Error("Failed to resolve seeded organization.");
  }

  await db
    .insert(organizationMembers)
    .values([
      {
        organizationId: org.id,
        userId: managerId,
        role: "MANAGER",
        active: true,
      },
      {
        organizationId: org.id,
        userId: staffId,
        role: "CHECK_IN_STAFF",
        active: true,
      },
    ])
    .onConflictDoNothing({
      target: [organizationMembers.organizationId, organizationMembers.userId],
    });

  console.log("Seeding default commission rule...");
  let [rule] = await db
    .select({ id: commissionRules.id })
    .from(commissionRules)
    .where(eq(commissionRules.organizationId, org.id))
    .limit(1);

  if (!rule) {
    const effectiveFrom = new Date();
    effectiveFrom.setUTCDate(effectiveFrom.getUTCDate() - 1);
    const effectiveTo = new Date(effectiveFrom);
    effectiveTo.setUTCFullYear(effectiveTo.getUTCFullYear() + 10);

    const [insertedRule] = await db
      .insert(commissionRules)
      .values({
        organizationId: org.id,
        ratePercent: "5.0000",
        fixedFee: 10_000,
        effectiveFrom,
        effectiveTo,
      })
      .returning({ id: commissionRules.id });
    rule = insertedRule;
  }

  if (!rule) {
    throw new Error("Failed to resolve seeded commission rule.");
  }

  console.log("Seeding demo published events...");
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;

  // Event 1: SEATED + STANDING concert
  const concertTitle = "Saigon Indie Night 2026";
  const [existingConcert] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.organizationId, org.id), eq(events.title, concertTitle)))
    .limit(1);

  if (!existingConcert) {
    // Insert as DRAFT first so zone/seat triggers allow layout creation, then publish
    const [concert] = await db
      .insert(events)
      .values({
        organizationId: org.id,
        categoryId: musicCategoryId,
        commissionRuleId: rule.id,
        title: concertTitle,
        description:
          "Đêm nhạc Indie quy tụ 5 ban nhạc độc lập hàng đầu TP.HCM với hệ thống âm thanh sống động và khu vực ghế VIP sát sân khấu.",
        venueName: "Nhà hát Hòa Bình",
        venueAddress: "240 Đường 3 Tháng 2, Phường 12, Quận 10, TP.HCM",
        saleStart: new Date(now - DAY),
        saleEnd: new Date(now + 29 * DAY),
        startTime: new Date(now + 30 * DAY),
        endTime: new Date(now + 30 * DAY + 3 * HOUR),
        status: "DRAFT",
      })
      .returning({ id: events.id });

    if (concert) {
      const [vipZone] = await db
        .insert(zones)
        .values({
          eventId: concert.id,
          name: "VIP Seated",
          type: "SEATED",
          price: 850_000,
          capacity: null,
        })
        .returning({ id: zones.id });

      await db.insert(zones).values({
        eventId: concert.id,
        name: "Standard Standing",
        type: "STANDING",
        price: 350_000,
        capacity: 200,
      });

      if (vipZone) {
        const seatRows = ["A", "B"];
        const seatValues: Array<{
          zoneId: string;
          rowName: string;
          seatNumber: number;
          label: string;
          status: string;
        }> = [];
        for (const rowName of seatRows) {
          for (let seatNumber = 1; seatNumber <= 8; seatNumber++) {
            seatValues.push({
              zoneId: vipZone.id,
              rowName,
              seatNumber,
              label: `${rowName}${seatNumber}`,
              status: "AVAILABLE",
            });
          }
        }
        await db.insert(seats).values(seatValues);
      }

      await db.update(events).set({ status: "PUBLISHED" }).where(eq(events.id, concert.id));
    }
  }

  // Event 2: STANDING workshop
  const workshopTitle = "Workshop Thiết Kế Sân Khấu & Ánh Sáng";
  const [existingWorkshop] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.organizationId, org.id), eq(events.title, workshopTitle)))
    .limit(1);

  if (!existingWorkshop) {
    const [workshop] = await db
      .insert(events)
      .values({
        organizationId: org.id,
        categoryId: workshopCategoryId,
        commissionRuleId: rule.id,
        title: workshopTitle,
        description:
          "Buổi thực hành chuyên sâu về bố cục sân khấu, điều phối ánh sáng DMX và quy trình vận hành show trực tiếp cùng đạo diễn sân khấu.",
        venueName: "Saigon Creative Hub",
        venueAddress: "12 Nguyễn Thị Minh Khai, Quận 1, TP.HCM",
        saleStart: new Date(now - DAY),
        saleEnd: new Date(now + 14 * DAY),
        startTime: new Date(now + 15 * DAY),
        endTime: new Date(now + 15 * DAY + 4 * HOUR),
        status: "DRAFT",
      })
      .returning({ id: events.id });

    if (workshop) {
      await db.insert(zones).values({
        eventId: workshop.id,
        name: "Vé Tham Dự",
        type: "STANDING",
        price: 250_000,
        capacity: 80,
      });

      await db.update(events).set({ status: "PUBLISHED" }).where(eq(events.id, workshop.id));
    }
  }

  console.log("Seeding sample coupon WELCOME15...");
  await db
    .insert(coupons)
    .values({
      organizationId: org.id,
      code: "WELCOME15",
      discountType: "PERCENTAGE",
      percentageValue: "15.00",
      fixedAmount: null,
      maxDiscountAmount: 100_000,
      maxUses: 100,
      validFrom: new Date(now - DAY),
      validTo: new Date(now + 365 * DAY),
      active: true,
    })
    .onConflictDoNothing({ target: [coupons.organizationId, coupons.code] });

  console.log("Seed completed.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
