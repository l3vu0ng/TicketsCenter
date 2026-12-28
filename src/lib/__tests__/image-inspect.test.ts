import { describe, expect, it } from "vitest";
import { inspectCoverImage } from "../image-inspect";

function makeMinimalPng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(33);
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  // IHDR chunk length = 13
  buf.writeUInt32BE(13, 8);
  // IHDR chunk type
  buf.write("IHDR", 12, "ascii");
  // Width & height
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  // Bit depth 8, color type 2 (RGB), compression 0, filter 0, interlace 0
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

function makeMinimalJpegSof0(width: number, height: number): Buffer {
  // SOI (FF D8) + APP0 (FF E0 len=4 + 2 bytes) + SOF0 (FF C0 len=11, precision=8, height, width, comps=3) + EOI (FF D9)
  const buf = Buffer.alloc(23);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  // APP0
  buf[2] = 0xff;
  buf[3] = 0xe0;
  buf.writeUInt16BE(4, 4);
  buf[6] = 0x00;
  buf[7] = 0x00;
  // SOF0
  buf[8] = 0xff;
  buf[9] = 0xc0;
  buf.writeUInt16BE(11, 10);
  buf[12] = 8; // precision
  buf.writeUInt16BE(height, 13);
  buf.writeUInt16BE(width, 15);
  buf[17] = 3; // components
  // EOI
  buf[21] = 0xff;
  buf[22] = 0xd9;
  return buf;
}

function makeMinimalWebpVp8(width: number, height: number): Buffer {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8 ", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  // 3 bytes frame tag (keyframe = bit 0 is 0)
  buf[20] = 0x00;
  buf[21] = 0x00;
  buf[22] = 0x00;
  // VP8 start code 9D 01 2A
  buf[23] = 0x9d;
  buf[24] = 0x01;
  buf[25] = 0x2a;
  // 14-bit width & height (little-endian)
  buf.writeUInt16LE(width & 0x3fff, 26);
  buf.writeUInt16LE(height & 0x3fff, 28);
  return buf;
}

function makeMinimalWebpVp8l(width: number, height: number): Buffer {
  const buf = Buffer.alloc(25);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(17, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8L", 12, "ascii");
  buf.writeUInt32LE(5, 16);
  // Signature byte 0x2F
  buf[20] = 0x2f;
  // 14-bit (width - 1) in bits 0..13, 14-bit (height - 1) in bits 14..27
  const packed = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  buf.writeUInt32LE(packed >>> 0, 21);
  return buf;
}

function makeMinimalWebpVp8x(width: number, height: number): Buffer {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  // 4 bytes flags/reserved at 20..23
  // 24-bit little-endian (width - 1) at 24..26
  const w = width - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  // 24-bit little-endian (height - 1) at 27..29
  const h = height - 1;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

describe("inspectCoverImage", () => {
  it("accepts a valid minimal PNG", () => {
    const res = inspectCoverImage(makeMinimalPng(1280, 720));
    expect(res).toEqual({
      ok: true,
      mime: "image/png",
      ext: "png",
      width: 1280,
      height: 720,
    });
  });

  it("accepts a valid minimal JPEG (SOF0)", () => {
    const res = inspectCoverImage(makeMinimalJpegSof0(1600, 900));
    expect(res).toEqual({
      ok: true,
      mime: "image/jpeg",
      ext: "jpg",
      width: 1600,
      height: 900,
    });
  });

  it("accepts valid minimal WEBP (VP8, VP8L, VP8X)", () => {
    expect(inspectCoverImage(makeMinimalWebpVp8(800, 450))).toEqual({
      ok: true,
      mime: "image/webp",
      ext: "webp",
      width: 800,
      height: 450,
    });
    expect(inspectCoverImage(makeMinimalWebpVp8l(1024, 576))).toEqual({
      ok: true,
      mime: "image/webp",
      ext: "webp",
      width: 1024,
      height: 576,
    });
    expect(inspectCoverImage(makeMinimalWebpVp8x(1920, 1080))).toEqual({
      ok: true,
      mime: "image/webp",
      ext: "webp",
      width: 1920,
      height: 1080,
    });
  });

  it("rejects buffers larger than 5 MiB", () => {
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
    makeMinimalPng(100, 100).copy(oversized, 0);
    const res = inspectCoverImage(oversized);
    expect(res.ok).toBe(false);
  });

  it("rejects spoofed plain text bytes", () => {
    const res = inspectCoverImage(Buffer.from("not an image at all, just text"));
    expect(res.ok).toBe(false);
  });

  it("rejects malformed JPEG missing 0xFF marker prefix after SOI", () => {
    const buf = Buffer.from([
      0xff, 0xd8, // SOI
      0x00, 0x11, 0x22, 0x33, // invalid non-0xFF bytes before marker
      0xff, 0xc0, 0x00, 0x0b, 0x08, 0x03, 0x84, 0x06, 0x40, 0x03, 0x01, 0x11, 0x00,
      0xff, 0xd9,
    ]);
    expect(inspectCoverImage(buf).ok).toBe(false);
  });

  it("rejects PNG with pixel count exceeding 12,000,000", () => {
    // 4000 x 3001 = 12,004,000 > 12,000,000
    const res = inspectCoverImage(makeMinimalPng(4000, 3001));
    expect(res.ok).toBe(false);
  });
});
