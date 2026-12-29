import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_QR_LENGTH = 4096;
const MAX_PAYLOAD_BYTES = 3000;
const MAX_NAME_LENGTH = 373;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TicketQrPayload {
  id: string;
  name: string;
  v?: number;
}

function assertSecret(secret: string): void {
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("TICKET_QR_SECRET must be at least 32 UTF-8 bytes");
  }
}

export function signTicketQr(payload: TicketQrPayload, secret: string): string {
  assertSecret(secret);
  const trimmedName = payload.name.trim().slice(0, MAX_NAME_LENGTH);
  if (!UUID_RE.test(payload.id) || trimmedName.length === 0) {
    throw new Error("Invalid QR payload");
  }

  // Canonical key order: id, name (and optional v > 1 for rotated transferred tickets)
  const version = payload.v !== undefined && Number.isInteger(payload.v) && payload.v > 1 ? payload.v : undefined;
  const canonicalJson =
    version !== undefined
      ? JSON.stringify({ id: payload.id, name: trimmedName, v: version })
      : JSON.stringify({ id: payload.id, name: trimmedName });
  const encodedPayload = Buffer.from(canonicalJson, "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(canonicalJson, "utf8").digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifyTicketQr(
  qrContent: string,
  secret: string,
): { ok: true; payload: TicketQrPayload } | { ok: false; reason: string } {
  assertSecret(secret);
  if (!qrContent || qrContent.length > MAX_QR_LENGTH) {
    return { ok: false, reason: "INVALID_LENGTH" };
  }
  const parts = qrContent.split(".");
  if (parts.length !== 2) {
    return { ok: false, reason: "INVALID_FORMAT" };
  }
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig || providedSig.length !== 43) {
    return { ok: false, reason: "INVALID_FORMAT" };
  }

  const payloadBuf = Buffer.from(encodedPayload, "base64url");
  if (payloadBuf.length > MAX_PAYLOAD_BYTES || payloadBuf.toString("base64url") !== encodedPayload) {
    return { ok: false, reason: "INVALID_ENCODING" };
  }

  const rawJson = payloadBuf.toString("utf8");
  const expectedSig = createHmac("sha256", secret).update(rawJson, "utf8").digest();
  const providedBuf = Buffer.from(providedSig, "base64url");
  if (providedBuf.length !== expectedSig.length || !timingSafeEqual(providedBuf, expectedSig)) {
    return { ok: false, reason: "INVALID_SIGNATURE" };
  }

  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as TicketQrPayload).id !== "string" ||
      typeof (parsed as TicketQrPayload).name !== "string" ||
      !UUID_RE.test((parsed as TicketQrPayload).id)
    ) {
      return { ok: false, reason: "INVALID_PAYLOAD" };
    }
    const rawV = (parsed as TicketQrPayload).v;
    if (rawV !== undefined && (!Number.isInteger(rawV) || rawV < 1)) {
      return { ok: false, reason: "INVALID_PAYLOAD" };
    }
    return {
      ok: true,
      payload: {
        id: (parsed as TicketQrPayload).id,
        name: (parsed as TicketQrPayload).name,
        ...(rawV !== undefined ? { v: rawV } : {}),
      },
    };
  } catch {
    return { ok: false, reason: "INVALID_JSON" };
  }
}
