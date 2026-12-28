export const MAX_COVER_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MAX_COVER_PIXELS = 12_000_000;

export type InspectCoverResult =
  | {
      ok: true;
      mime: "image/png" | "image/jpeg" | "image/webp";
      ext: "png" | "jpg" | "webp";
      width: number;
      height: number;
    }
  | { ok: false; error: string };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function isPng(buf: Buffer): boolean {
  if (buf.length < 24) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buf[i] !== PNG_SIGNATURE[i]) return false;
  }
  return buf.toString("ascii", 12, 16) === "IHDR";
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function isJpeg(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8;
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) return null;
    // Skip any padding 0xFF bytes before marker
    while (offset < buf.length && buf[offset] === 0xff) {
      offset++;
    }
    if (offset >= buf.length) return null;

    const marker = buf[offset]!;
    offset++;

    // EOI or SOS: stop scanning
    if (marker === 0xd9 || marker === 0xda) {
      return null;
    }
    // Standalone markers without length (RST0..RST7, TEM, SOI)
    if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) {
      continue;
    }

    if (offset + 2 > buf.length) return null;
    const segmentLength = buf.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buf.length) return null;

    if (JPEG_SOF_MARKERS.has(marker)) {
      if (segmentLength < 7 || offset + 7 > buf.length) return null;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return { width, height };
    }

    offset += segmentLength;
  }
  return null;
}

function isWebp(buf: Buffer): boolean {
  return (
    buf.length >= 20 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  );
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 20) return null;
  const chunk = buf.toString("ascii", 12, 16);

  if (chunk === "VP8 ") {
    if (buf.length < 30) return null;
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }

  if (chunk === "VP8L") {
    if (buf.length < 25) return null;
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return { width, height };
  }

  if (chunk === "VP8X") {
    if (buf.length < 30) return null;
    const width = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
    const height = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
    return { width, height };
  }

  return null;
}

function validateDimensions(
  mime: "image/png" | "image/jpeg" | "image/webp",
  ext: "png" | "jpg" | "webp",
  dims: { width: number; height: number } | null,
): InspectCoverResult {
  if (!dims || dims.width <= 0 || dims.height <= 0) {
    return { ok: false, error: "Không thể đọc kích thước ảnh hợp lệ." };
  }
  if (dims.width * dims.height > MAX_COVER_PIXELS) {
    return {
      ok: false,
      error: `Độ phân giải ảnh quá lớn (${dims.width}×${dims.height}). Tối đa 12.000.000 điểm ảnh.`,
    };
  }
  return { ok: true, mime, ext, width: dims.width, height: dims.height };
}

export function inspectCoverImage(buf: Buffer): InspectCoverResult {
  if (buf.length === 0) {
    return { ok: false, error: "Tệp ảnh trống." };
  }
  if (buf.length > MAX_COVER_BYTES) {
    return { ok: false, error: "Dung lượng ảnh vượt quá giới hạn 5 MiB." };
  }

  if (isPng(buf)) {
    return validateDimensions("image/png", "png", parsePngDimensions(buf));
  }
  if (isJpeg(buf)) {
    return validateDimensions("image/jpeg", "jpg", parseJpegDimensions(buf));
  }
  if (isWebp(buf)) {
    return validateDimensions("image/webp", "webp", parseWebpDimensions(buf));
  }

  return {
    ok: false,
    error: "Định dạng ảnh không hợp lệ. Chỉ chấp nhận PNG, JPEG hoặc WEBP.",
  };
}
