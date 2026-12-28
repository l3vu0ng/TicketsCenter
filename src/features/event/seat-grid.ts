export const MAX_ROW_OR_SEAT_DIM = 1000;
export const MAX_SEATS_PER_ZONE = 10_000;
export const SEAT_INSERT_CHUNK_SIZE = 500;

export interface SeatGridEntry {
  rowName: string;
  seatNumber: number;
  label: string;
}

/**
 * Converts a 0-based row index into an Excel-style base-26 alphabetic label:
 * 0 -> "A", 25 -> "Z", 26 -> "AA", 27 -> "AB", 51 -> "AZ", 52 -> "BA", 701 -> "ZZ", 702 -> "AAA".
 */
export function generateRowLabel(indexZeroBased: number): string {
  if (!Number.isInteger(indexZeroBased) || indexZeroBased < 0) {
    throw new RangeError("Chỉ số hàng phải là số nguyên không âm.");
  }

  let n = indexZeroBased;
  let label = "";
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * Generates a deterministic grid of seats for a SEATED zone.
 * Enforces rows in 1..1000, seatsPerRow in 1..1000, and rows * seatsPerRow <= 10,000.
 */
export function buildSeatGrid(rows: number, seatsPerRow: number): SeatGridEntry[] {
  if (!Number.isInteger(rows) || rows < 1 || rows > MAX_ROW_OR_SEAT_DIM) {
    throw new RangeError(`Số hàng phải là số nguyên từ 1 đến ${MAX_ROW_OR_SEAT_DIM}.`);
  }
  if (!Number.isInteger(seatsPerRow) || seatsPerRow < 1 || seatsPerRow > MAX_ROW_OR_SEAT_DIM) {
    throw new RangeError(`Số ghế mỗi hàng phải là số nguyên từ 1 đến ${MAX_ROW_OR_SEAT_DIM}.`);
  }
  const total = rows * seatsPerRow;
  if (total > MAX_SEATS_PER_ZONE) {
    throw new RangeError(
      `Tổng số ghế (${total.toLocaleString("vi-VN")}) vượt quá giới hạn ${MAX_SEATS_PER_ZONE.toLocaleString("vi-VN")} ghế/khu vực.`,
    );
  }

  const grid: SeatGridEntry[] = [];
  for (let r = 0; r < rows; r += 1) {
    const rowName = generateRowLabel(r);
    for (let s = 1; s <= seatsPerRow; s += 1) {
      grid.push({
        rowName,
        seatNumber: s,
        label: `${rowName}${s}`,
      });
    }
  }
  return grid;
}
