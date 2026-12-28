import { describe, expect, it } from "vitest";
import { buildSeatGrid, generateRowLabel, MAX_SEATS_PER_ZONE } from "../seat-grid";
import {
  createEventSchema,
  createZoneSchema,
  eventArchiveSchema,
  eventRejectionSchema,
  generateSeatsSchema,
  parseStrictIntegerInput,
  publishEventSchema,
  updateEventSchema,
  updatePublishedEventSchema,
  updatePublishedZonePriceSchema,
  updateZoneSchema,
} from "../validators";

describe("seat-grid pure helpers", () => {
  it("generates Excel-style base-26 row labels from 0-based indices", () => {
    expect(generateRowLabel(0)).toBe("A");
    expect(generateRowLabel(1)).toBe("B");
    expect(generateRowLabel(25)).toBe("Z");
    expect(generateRowLabel(26)).toBe("AA");
    expect(generateRowLabel(27)).toBe("AB");
    expect(generateRowLabel(51)).toBe("AZ");
    expect(generateRowLabel(52)).toBe("BA");
    expect(generateRowLabel(701)).toBe("ZZ");
    expect(generateRowLabel(702)).toBe("AAA");
  });

  it("rejects negative or non-integer row indices", () => {
    expect(() => generateRowLabel(-1)).toThrow();
    expect(() => generateRowLabel(1.5)).toThrow();
    expect(() => generateRowLabel(Number.NaN)).toThrow();
  });

  it("builds seat grid with deterministic rowName, seatNumber, and label", () => {
    const seats = buildSeatGrid(2, 3);
    expect(seats).toEqual([
      { rowName: "A", seatNumber: 1, label: "A1" },
      { rowName: "A", seatNumber: 2, label: "A2" },
      { rowName: "A", seatNumber: 3, label: "A3" },
      { rowName: "B", seatNumber: 1, label: "B1" },
      { rowName: "B", seatNumber: 2, label: "B2" },
      { rowName: "B", seatNumber: 3, label: "B3" },
    ]);
  });

  it("supports multi-letter row labels past row 26", () => {
    const seats = buildSeatGrid(28, 1);
    expect(seats[0]).toEqual({ rowName: "A", seatNumber: 1, label: "A1" });
    expect(seats[25]).toEqual({ rowName: "Z", seatNumber: 1, label: "Z1" });
    expect(seats[26]).toEqual({ rowName: "AA", seatNumber: 1, label: "AA1" });
    expect(seats[27]).toEqual({ rowName: "AB", seatNumber: 1, label: "AB1" });
  });

  it("allows exactly MAX_SEATS_PER_ZONE (10,000) and rejects exceeding it", () => {
    expect(MAX_SEATS_PER_ZONE).toBe(10_000);
    const maxSeats = buildSeatGrid(100, 100);
    expect(maxSeats).toHaveLength(10_000);
    expect(maxSeats[maxSeats.length - 1]?.label).toBe("CV100");

    expect(() => buildSeatGrid(101, 100)).toThrow();
    expect(() => buildSeatGrid(1000, 11)).toThrow();
  });

  it("rejects out-of-range or non-integer dimensions", () => {
    expect(() => buildSeatGrid(0, 10)).toThrow();
    expect(() => buildSeatGrid(10, 0)).toThrow();
    expect(() => buildSeatGrid(-2, 5)).toThrow();
    expect(() => buildSeatGrid(1001, 1)).toThrow();
    expect(() => buildSeatGrid(1, 1001)).toThrow();
    expect(() => buildSeatGrid(2.5, 4)).toThrow();
  });
});

describe("event & zone validators", () => {
  const validCategoryId = "11111111-1111-4111-8111-111111111111";
  const now = Date.now();
  const baseEvent = {
    categoryId: validCategoryId,
    title: "Đêm nhạc Giao hưởng Mùa thu",
    description: "Chương trình biểu diễn giao hưởng đặc biệt tại Nhà hát Lớn.",
    venueName: "Nhà hát Lớn Hà Nội",
    venueAddress: "01 Tràng Tiền, Hoàn Kiếm, Hà Nội",
    saleStart: new Date(now + 3_600_000),
    saleEnd: new Date(now + 7_200_000),
    startTime: new Date(now + 7_200_000),
    endTime: new Date(now + 14_400_000),
  };

  it("accepts valid event create payload when saleStart < saleEnd <= startTime < endTime", () => {
    const parsed = createEventSchema.safeParse(baseEvent);
    expect(parsed.success).toBe(true);
  });

  it("rejects invalid event time ranges", () => {
    // saleStart >= saleEnd
    expect(
      createEventSchema.safeParse({
        ...baseEvent,
        saleEnd: baseEvent.saleStart,
      }).success,
    ).toBe(false);

    // saleEnd > startTime
    expect(
      createEventSchema.safeParse({
        ...baseEvent,
        saleEnd: new Date(baseEvent.startTime.getTime() + 60_000),
      }).success,
    ).toBe(false);

    // startTime >= endTime
    expect(
      createEventSchema.safeParse({
        ...baseEvent,
        endTime: baseEvent.startTime,
      }).success,
    ).toBe(false);
  });

  it("enforces string length limits on event fields", () => {
    expect(createEventSchema.safeParse({ ...baseEvent, title: "Abcd" }).success).toBe(false);
    expect(createEventSchema.safeParse({ ...baseEvent, title: "A".repeat(201) }).success).toBe(
      false,
    );
    expect(createEventSchema.safeParse({ ...baseEvent, description: "" }).success).toBe(false);
    expect(
      createEventSchema.safeParse({ ...baseEvent, description: "D".repeat(5001) }).success,
    ).toBe(false);
    expect(createEventSchema.safeParse({ ...baseEvent, venueName: "" }).success).toBe(false);
    expect(
      createEventSchema.safeParse({ ...baseEvent, venueName: "V".repeat(251) }).success,
    ).toBe(false);
    expect(createEventSchema.safeParse({ ...baseEvent, venueAddress: "" }).success).toBe(false);
    expect(
      createEventSchema.safeParse({ ...baseEvent, venueAddress: "X".repeat(501) }).success,
    ).toBe(false);
  });

  it("validates updateEventSchema and updatePublishedEventSchema", () => {
    expect(updateEventSchema.safeParse(baseEvent).success).toBe(true);
    expect(
      updatePublishedEventSchema.safeParse({ description: "Cập nhật mô tả mới cho sự kiện." })
        .success,
    ).toBe(true);
    expect(updatePublishedEventSchema.safeParse({ description: "   " }).success).toBe(false);
  });

  it("validates SEATED and STANDING zone schemas", () => {
    expect(
      createZoneSchema.safeParse({
        name: "VIP A",
        type: "SEATED",
        price: 500000,
      }).success,
    ).toBe(true);

    expect(
      createZoneSchema.safeParse({
        name: "Khu đứng Fanzone",
        type: "STANDING",
        price: 0,
        capacity: 500,
      }).success,
    ).toBe(true);

    // STANDING without capacity
    expect(
      createZoneSchema.safeParse({
        name: "Khu đứng",
        type: "STANDING",
        price: 100000,
      }).success,
    ).toBe(false);

    // Negative price or non-integer price
    expect(
      createZoneSchema.safeParse({
        name: "VIP",
        type: "SEATED",
        price: -1,
      }).success,
    ).toBe(false);
    expect(
      createZoneSchema.safeParse({
        name: "VIP",
        type: "SEATED",
        price: 99.5,
      }).success,
    ).toBe(false);

    // Capacity out of range
    expect(
      createZoneSchema.safeParse({
        name: "Standing",
        type: "STANDING",
        price: 100000,
        capacity: 10_000_001,
      }).success,
    ).toBe(false);

    expect(
      updateZoneSchema.safeParse({ name: "VIP B", price: 600000, capacity: null }).success,
    ).toBe(true);
    expect(updatePublishedZonePriceSchema.safeParse({ price: 0 }).success).toBe(true);
    expect(updatePublishedZonePriceSchema.safeParse({ price: -100 }).success).toBe(false);
  });

  it("validates seat grid generation schema and rejection/archive schemas", () => {
    expect(generateSeatsSchema.safeParse({ rows: 10, seatsPerRow: 20 }).success).toBe(true);
    expect(generateSeatsSchema.safeParse({ rows: 101, seatsPerRow: 100 }).success).toBe(false);
    expect(generateSeatsSchema.safeParse({ rows: 0, seatsPerRow: 10 }).success).toBe(false);

    expect(eventRejectionSchema.safeParse({ reason: "Quá ngắn" }).success).toBe(false);
    expect(
      eventRejectionSchema.safeParse({
        reason: "Ảnh bìa bị mờ và thiếu thông tin địa điểm chi tiết.",
      }).success,
    ).toBe(true);
    expect(eventRejectionSchema.safeParse({ reason: "R".repeat(501) }).success).toBe(false);

    expect(eventArchiveSchema.safeParse({ archived: true, reason: "Tạm ẩn" }).success).toBe(true);
    expect(eventArchiveSchema.safeParse({ archived: false }).success).toBe(true);
  });

  it("strictly parses integer inputs without coercing empty string to 0", () => {
    expect(parseStrictIntegerInput("")).toBeNull();
    expect(parseStrictIntegerInput("   ")).toBeNull();
    expect(parseStrictIntegerInput(null)).toBeNull();
    expect(parseStrictIntegerInput("12.5")).toBeNull();
    expect(parseStrictIntegerInput("100abc")).toBeNull();
    expect(parseStrictIntegerInput("0")).toBe(0);
    expect(parseStrictIntegerInput(" 250000 ")).toBe(250000);
  });

  it("validates UUIDs in publishEventSchema", () => {
    expect(
      publishEventSchema.safeParse({
        eventId: "11111111-1111-4111-8111-111111111111",
        commissionRuleId: "22222222-2222-4222-8222-222222222222",
      }).success,
    ).toBe(true);
    expect(
      publishEventSchema.safeParse({
        eventId: "not-a-uuid",
        commissionRuleId: "22222222-2222-4222-8222-222222222222",
      }).success,
    ).toBe(false);
    expect(
      publishEventSchema.safeParse({
        eventId: "11111111-1111-4111-8111-111111111111",
        commissionRuleId: "",
      }).success,
    ).toBe(false);
  });
});
