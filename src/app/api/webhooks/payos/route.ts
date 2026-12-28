import { NextRequest, NextResponse } from "next/server";
import {
  applyCapturedPayment,
  PaymentServiceError,
  verifyPayosWebhookPayload,
} from "@/features/payment/service";

/**
 * payOS Webhook receiver (SPEC §3.6).
 * Verifies HMAC signature via @payos/node and idempotently applies captured payment.
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 1, message: "INVALID_JSON" },
      { status: 400 },
    );
  }

  let verifiedData;
  try {
    verifiedData = await verifyPayosWebhookPayload(body);
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      return NextResponse.json(
        { error: 1, message: err.code },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { error: 1, message: "INVALID_WEBHOOK_SIGNATURE" },
      { status: 400 },
    );
  }

  // Only capture when payOS reports successful payment code "00"
  if (verifiedData.code !== "00") {
    return NextResponse.json({ error: 0, message: "OK" });
  }

  try {
    await applyCapturedPayment({
      payosOrderCode: verifiedData.orderCode,
      amount: verifiedData.amount,
      providerReference: verifiedData.paymentLinkId || verifiedData.reference,
    });
    return NextResponse.json({ error: 0, message: "OK" });
  } catch (err) {
    if (err instanceof PaymentServiceError) {
      // payOS dashboard webhook confirmation probe uses synthetic orderCode (e.g., 123)
      if (err.code === "PAYMENT_NOT_FOUND") {
        return NextResponse.json({ error: 0, message: "OK" });
      }
      if (err.code === "AMOUNT_MISMATCH" || err.code === "VALIDATION_ERROR") {
        return NextResponse.json(
          { error: 1, message: err.code },
          { status: 400 },
        );
      }
    }
    console.error("[webhooks/payos] Unexpected error:", err);
    return NextResponse.json(
      { error: 1, message: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}
