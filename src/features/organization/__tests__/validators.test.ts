import { describe, expect, it } from "vitest";
import {
  addOrgMemberSchema,
  approveOrgSchema,
  commissionOverrideSchema,
  orgRequestSchema,
  rejectOrgSchema,
  switchActiveOrgSchema,
  updateOrgMemberInputSchema,
} from "../validators";

describe("orgRequestSchema", () => {
  const validBase = {
    name: "Công ty Sự kiện ABC",
    contactEmail: "Contact@ABC.vn",
    contactPhone: "0901234567",
    description: "Chuyên tổ chức sự kiện âm nhạc.",
    plannedEventSummary: {
      title: "Đêm nhạc Mùa Thu",
      date: "2026-10-20",
      startTime: "19:00",
      endTime: "22:00",
      venue: "Nhà hát Lớn Hà Nội",
    },
  };

  it("accepts a valid request and normalizes email to lowercase", () => {
    const res = orgRequestSchema.safeParse(validBase);
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.contactEmail).toBe("contact@abc.vn");
      expect(res.data.contactPhone).toBe("0901234567");
    }
  });

  it("enforces name length boundaries (3..150)", () => {
    expect(orgRequestSchema.safeParse({ ...validBase, name: "AB" }).success).toBe(false);
    expect(orgRequestSchema.safeParse({ ...validBase, name: "ABC" }).success).toBe(true);
    expect(orgRequestSchema.safeParse({ ...validBase, name: "A".repeat(150) }).success).toBe(true);
    expect(orgRequestSchema.safeParse({ ...validBase, name: "A".repeat(151) }).success).toBe(false);
  });

  it("validates contactPhone format (^0\\d{9}$ or empty)", () => {
    expect(orgRequestSchema.safeParse({ ...validBase, contactPhone: "" }).success).toBe(true);
    expect(orgRequestSchema.safeParse({ ...validBase, contactPhone: undefined }).success).toBe(true);
    expect(orgRequestSchema.safeParse({ ...validBase, contactPhone: "0912345678" }).success).toBe(
      true,
    );
    expect(orgRequestSchema.safeParse({ ...validBase, contactPhone: "1912345678" }).success).toBe(
      false,
    );
    expect(orgRequestSchema.safeParse({ ...validBase, contactPhone: "091234567" }).success).toBe(
      false,
    );
    expect(orgRequestSchema.safeParse({ ...validBase, contactPhone: "09123456789" }).success).toBe(
      false,
    );
    expect(orgRequestSchema.safeParse({ ...validBase, contactPhone: "09123abcde" }).success).toBe(
      false,
    );
  });

  it("validates contactEmail and description max length", () => {
    expect(orgRequestSchema.safeParse({ ...validBase, contactEmail: "not-an-email" }).success).toBe(
      false,
    );
    expect(
      orgRequestSchema.safeParse({ ...validBase, description: "X".repeat(2000) }).success,
    ).toBe(true);
    expect(
      orgRequestSchema.safeParse({ ...validBase, description: "X".repeat(2001) }).success,
    ).toBe(false);
  });
});

describe("rejectOrgSchema", () => {
  const validOrgId = "11111111-1111-4111-8111-111111111111";

  it("enforces rejectionReason length boundaries (10..500)", () => {
    expect(
      rejectOrgSchema.safeParse({ orgId: validOrgId, rejectionReason: "123456789" }).success,
    ).toBe(false);
    expect(
      rejectOrgSchema.safeParse({ orgId: validOrgId, rejectionReason: "1234567890" }).success,
    ).toBe(true);
    expect(
      rejectOrgSchema.safeParse({ orgId: validOrgId, rejectionReason: "R".repeat(500) }).success,
    ).toBe(true);
    expect(
      rejectOrgSchema.safeParse({ orgId: validOrgId, rejectionReason: "R".repeat(501) }).success,
    ).toBe(false);
  });
});

describe("commissionOverrideSchema & approveOrgSchema", () => {
  const validOrgId = "11111111-1111-4111-8111-111111111111";

  it("applies default 5% and 10000 VND when omitted", () => {
    const res = commissionOverrideSchema.safeParse({});
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.ratePercent).toBe(5);
      expect(res.data.fixedFee).toBe(10000);
    }
  });

  it("enforces ratePercent 0..100 and integer fixedFee >= 0", () => {
    expect(commissionOverrideSchema.safeParse({ ratePercent: 0, fixedFee: 0 }).success).toBe(true);
    expect(commissionOverrideSchema.safeParse({ ratePercent: 100, fixedFee: 50000 }).success).toBe(
      true,
    );
    expect(commissionOverrideSchema.safeParse({ ratePercent: -0.1, fixedFee: 0 }).success).toBe(
      false,
    );
    expect(commissionOverrideSchema.safeParse({ ratePercent: 100.1, fixedFee: 0 }).success).toBe(
      false,
    );
    expect(commissionOverrideSchema.safeParse({ ratePercent: 5, fixedFee: -1 }).success).toBe(
      false,
    );
    expect(commissionOverrideSchema.safeParse({ ratePercent: 5, fixedFee: 100.5 }).success).toBe(
      false,
    );
  });

  it("validates orgId UUID on approveOrgSchema and switchActiveOrgSchema", () => {
    expect(approveOrgSchema.safeParse({ orgId: validOrgId }).success).toBe(true);
    expect(approveOrgSchema.safeParse({ orgId: "not-a-uuid" }).success).toBe(false);
    expect(switchActiveOrgSchema.safeParse({ orgId: validOrgId }).success).toBe(true);
    expect(switchActiveOrgSchema.safeParse({ orgId: "" }).success).toBe(false);
  });
});

describe("member schemas", () => {
  it("validates addOrgMemberSchema identifier and role enum", () => {
    const okManager = addOrgMemberSchema.safeParse({
      identifier: "  User.Name@Example.com ",
      role: "MANAGER",
    });
    expect(okManager.success).toBe(true);
    if (okManager.success) {
      expect(okManager.data.identifier).toBe("user.name@example.com");
    }

    expect(
      addOrgMemberSchema.safeParse({ identifier: "staff_01", role: "CHECK_IN_STAFF" }).success,
    ).toBe(true);
    expect(addOrgMemberSchema.safeParse({ identifier: "   ", role: "MANAGER" }).success).toBe(
      false,
    );
    expect(addOrgMemberSchema.safeParse({ identifier: "staff_01", role: "ADMIN" }).success).toBe(
      false,
    );
  });

  it("validates updateOrgMemberInputSchema", () => {
    expect(
      updateOrgMemberInputSchema.safeParse({ role: "CHECK_IN_STAFF", active: false }).success,
    ).toBe(true);
    expect(updateOrgMemberInputSchema.safeParse({ role: "OWNER", active: true }).success).toBe(
      false,
    );
  });
});
