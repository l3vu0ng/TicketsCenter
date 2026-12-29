import { describe, expect, it } from "vitest";
import { findBestAvailableSeats } from "../best-seats";
import type { SeatRowGroup } from "../queries";

function makeRow(rowName: string, statuses: Array<"AVAILABLE" | "HELD" | "SOLD">): SeatRowGroup {
  return {
    rowName,
    seats: statuses.map((status, idx) => ({
      id: `${rowName}${idx + 1}`,
      zoneId: "z1",
      rowName,
      seatNumber: idx + 1,
      label: `${rowName}${idx + 1}`,
      status,
    })),
  };
}

describe("findBestAvailableSeats", () => {
  it("picks contiguous center seats in the front-most row", () => {
    const rows: SeatRowGroup[] = [
      makeRow("A", ["AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE"]),
      makeRow("B", ["AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE"]),
    ];

    expect(findBestAvailableSeats(rows, 2)).toEqual(["A2", "A3"]);
    expect(findBestAvailableSeats(rows, 3)).toEqual(["A2", "A3", "A4"]);
  });

  it("skips blocked seats to find contiguous seats in the next best row", () => {
    const rows: SeatRowGroup[] = [
      makeRow("A", ["AVAILABLE", "SOLD", "AVAILABLE", "HELD", "AVAILABLE"]),
      makeRow("B", ["AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "SOLD"]),
    ];

    expect(findBestAvailableSeats(rows, 2)).toEqual(["B2", "B3"]);
    expect(findBestAvailableSeats(rows, 3)).toEqual(["B2", "B3", "B4"]);
  });

  it("falls back to closest available seats when no contiguous run exists", () => {
    const rows: SeatRowGroup[] = [
      makeRow("A", ["SOLD", "AVAILABLE", "SOLD", "AVAILABLE", "SOLD"]),
      makeRow("B", ["SOLD", "SOLD", "AVAILABLE", "SOLD", "SOLD"]),
    ];

    expect(findBestAvailableSeats(rows, 2)).toEqual(["A2", "A4"]);
    expect(findBestAvailableSeats(rows, 3)).toEqual(["A2", "A4", "B3"]);
  });
});
