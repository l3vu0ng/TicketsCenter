import { describe, expect, it } from "vitest";
import { cancelHoldSchema, createHoldSchema } from "../validators";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const ZONE_A = "22222222-2222-4222-8222-222222222221";
const ZONE_B = "22222222-2222-4222-8222-222222222222";
const makeSeatId = (n: number) =>
  `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;

describe("createHoldSchema", () => {
  it("rejects 0 tickets (empty seats and standing items)", () => {
    const res = createHoldSchema.safeParse({
      eventId: EVENT_ID,
      seatIds: [],
      standingItems: [],
    });
    expect(res.success).toBe(false);
  });

  it("accepts exactly 8 seated tickets", () => {
    const seatIds = Array.from({ length: 8 }, (_, i) => makeSeatId(i + 1));
    const res = createHoldSchema.safeParse({
      eventId: EVENT_ID,
      seatIds,
      standingItems: [],
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.seatIds).toHaveLength(8);
    }
  });

  it("rejects 9 tickets total (exceeding MAX_HOLD_TICKETS = 8)", () => {
    const seatIds = Array.from({ length: 9 }, (_, i) => makeSeatId(i + 1));
    const res = createHoldSchema.safeParse({
      eventId: EVENT_ID,
      seatIds,
      standingItems: [],
    });
    expect(res.success).toBe(false);
  });

  it("rejects mixed seated + standing exceeding 8 tickets", () => {
    const seatIds = Array.from({ length: 5 }, (_, i) => makeSeatId(i + 1));
    const res = createHoldSchema.safeParse({
      eventId: EVENT_ID,
      seatIds,
      standingItems: [{ zoneId: ZONE_A, quantity: 4 }],
    });
    expect(res.success).toBe(false);
  });

  it("accepts mixed seated + standing summing to <= 8", () => {
    const seatIds = [makeSeatId(1), makeSeatId(2), makeSeatId(3)];
    const res = createHoldSchema.safeParse({
      eventId: EVENT_ID,
      seatIds,
      standingItems: [
        { zoneId: ZONE_A, quantity: 3 },
        { zoneId: ZONE_B, quantity: 2 },
      ],
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.seatIds).toHaveLength(3);
      expect(res.data.standingItems).toHaveLength(2);
    }
  });

  it("rejects duplicate seatIds", () => {
    const seat = makeSeatId(1);
    const res = createHoldSchema.safeParse({
      eventId: EVENT_ID,
      seatIds: [seat, seat],
      standingItems: [],
    });
    expect(res.success).toBe(false);
  });

  it("rejects duplicate standing zoneIds", () => {
    const res = createHoldSchema.safeParse({
      eventId: EVENT_ID,
      seatIds: [],
      standingItems: [
        { zoneId: ZONE_A, quantity: 2 },
        { zoneId: ZONE_A, quantity: 1 },
      ],
    });
    expect(res.success).toBe(false);
  });

  it("rejects zero or negative or non-integer standing quantities", () => {
    expect(
      createHoldSchema.safeParse({
        eventId: EVENT_ID,
        seatIds: [],
        standingItems: [{ zoneId: ZONE_A, quantity: 0 }],
      }).success,
    ).toBe(false);

    expect(
      createHoldSchema.safeParse({
        eventId: EVENT_ID,
        seatIds: [],
        standingItems: [{ zoneId: ZONE_A, quantity: -2 }],
      }).success,
    ).toBe(false);

    expect(
      createHoldSchema.safeParse({
        eventId: EVENT_ID,
        seatIds: [],
        standingItems: [{ zoneId: ZONE_A, quantity: 1.5 }],
      }).success,
    ).toBe(false);
  });

  it("rejects invalid UUIDs for eventId, seatIds, and zoneId", () => {
    expect(
      createHoldSchema.safeParse({
        eventId: "not-a-uuid",
        seatIds: [makeSeatId(1)],
        standingItems: [],
      }).success,
    ).toBe(false);

    expect(
      createHoldSchema.safeParse({
        eventId: EVENT_ID,
        seatIds: ["bad-seat-id"],
        standingItems: [],
      }).success,
    ).toBe(false);

    expect(
      createHoldSchema.safeParse({
        eventId: EVENT_ID,
        seatIds: [],
        standingItems: [{ zoneId: "bad-zone-id", quantity: 1 }],
      }).success,
    ).toBe(false);
  });
});

describe("cancelHoldSchema", () => {
  it("accepts a valid holdId UUID and rejects invalid strings", () => {
    expect(cancelHoldSchema.safeParse({ holdId: EVENT_ID }).success).toBe(true);
    expect(cancelHoldSchema.safeParse({ holdId: "" }).success).toBe(false);
    expect(cancelHoldSchema.safeParse({ holdId: "invalid" }).success).toBe(false);
  });
});
