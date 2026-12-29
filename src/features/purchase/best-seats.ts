import { MAX_HOLD_TICKETS } from "@/lib/money";
import type { SeatRowGroup } from "./queries";

/**
 * Picks up to `count` AVAILABLE seats in a seated zone, prioritizing:
 * 1) Contiguous seats within the same row,
 * 2) Closest row to the stage (lowest row index),
 * 3) Most centered horizontal position in that row.
 *
 * Falls back to the closest non-contiguous front-center seats if no single
 * row has enough consecutive available seats.
 */
export function findBestAvailableSeats(seatRows: SeatRowGroup[], requestedCount: number): string[] {
  const count = Math.max(1, Math.min(Math.floor(requestedCount), MAX_HOLD_TICKETS));
  if (seatRows.length === 0) return [];

  let bestContiguous: { ids: string[]; cost: number } | null = null;
  const allAvailable: Array<{ id: string; cost: number }> = [];

  for (let rowIdx = 0; rowIdx < seatRows.length; rowIdx++) {
    const row = seatRows[rowIdx]!;
    const rowSeats = row.seats;
    const rowCenter = (rowSeats.length - 1) / 2;

    for (let i = 0; i < rowSeats.length; i++) {
      const seat = rowSeats[i]!;
      if (seat.status === "AVAILABLE") {
        allAvailable.push({
          id: seat.id,
          cost: rowIdx * 100 + Math.abs(i - rowCenter) * 10,
        });
      }

      // Check contiguous window [i, i + count - 1]
      if (i + count <= rowSeats.length) {
        let allOk = true;
        for (let k = 0; k < count; k++) {
          const s = rowSeats[i + k]!;
          if (s.status !== "AVAILABLE") {
            allOk = false;
            break;
          }
          // Ensure seat numbers are physically adjacent when sequential
          if (k > 0 && s.seatNumber - rowSeats[i + k - 1]!.seatNumber > 1) {
            allOk = false;
            break;
          }
        }

        if (allOk) {
          const windowCenter = i + (count - 1) / 2;
          const cost = rowIdx * 100 + Math.abs(windowCenter - rowCenter) * 10;
          if (!bestContiguous || cost < bestContiguous.cost) {
            bestContiguous = {
              ids: rowSeats.slice(i, i + count).map((s) => s.id),
              cost,
            };
          }
        }
      }
    }
  }

  if (bestContiguous) {
    return bestContiguous.ids;
  }

  if (allAvailable.length === 0) return [];
  allAvailable.sort((a, b) => a.cost - b.cost);
  return allAvailable.slice(0, Math.min(count, allAvailable.length)).map((s) => s.id);
}
