import { NextRequest, NextResponse } from "next/server";
import { handlePayosRedirectCallback } from "@/features/payment/service";
import { getEnv } from "@/lib/env";

/**
 * payOS cancel URL callback (SPEC §3.6).
 * Verifies payment status authoritatively with the gateway API before redirecting
 * to `/payments/result`.
 */
export async function GET(req: NextRequest) {
  const orderCode = req.nextUrl.searchParams.get("orderCode");
  const orderId = await handlePayosRedirectCallback(orderCode, "cancel");

  const baseUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const destination = orderId
    ? `${baseUrl}/payments/result?orderId=${encodeURIComponent(orderId)}`
    : `${baseUrl}/payments/result`;

  return NextResponse.redirect(destination, { status: 303 });
}
