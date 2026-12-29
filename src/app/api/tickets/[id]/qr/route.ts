import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { getTicketForQrEndpoint } from "@/features/purchase/buyer-queries";
import { uuidSchema } from "@/features/purchase/validators";
import { getEnv } from "@/lib/env";
import { signTicketQr } from "@/lib/qr";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_QR_SIZE = 300;
const MIN_QR_SIZE = 100;
const MAX_QR_SIZE = 1000;
const INTEGER_STRING_RE = /^\d+$/;

function parseQrSize(rawSize: string | null): number | null {
  if (rawSize === null) {
    return DEFAULT_QR_SIZE;
  }
  if (!INTEGER_STRING_RE.test(rawSize)) {
    return null;
  }
  const parsed = Number(rawSize);
  if (!Number.isSafeInteger(parsed) || parsed < MIN_QR_SIZE || parsed > MAX_QR_SIZE) {
    return null;
  }
  return parsed;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid ticket ID" }, { status: 400 });
  }

  const rawSize = new URL(request.url).searchParams.get("size");
  const size = parseQrSize(rawSize);
  if (size === null) {
    return NextResponse.json(
      { error: "Size must be an integer between 100 and 1000" },
      { status: 400 },
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      },
    );
  }

  const ticket = await getTicketForQrEndpoint(id);
  if (!ticket) {
    return NextResponse.json(
      { error: "Not Found" },
      {
        status: 404,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      },
    );
  }

  if (user.id !== ticket.ownerUserId && user.platformRole !== "ADMIN") {
    return NextResponse.json(
      { error: "Forbidden" },
      {
        status: 403,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      },
    );
  }

  const qrLabel = `${ticket.eventTitle} - ${ticket.zoneName}${
    ticket.seatLabel ? ` / ${ticket.seatLabel}` : ""
  }`;
  const signedQr = signTicketQr(
    { id: ticket.ticketId, name: qrLabel, v: ticket.qrVersion },
    getEnv().TICKET_QR_SECRET,
  );

  const pngBuf = await QRCode.toBuffer(signedQr, {
    type: "png",
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
  });

  return new NextResponse(new Uint8Array(pngBuf), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=300",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
