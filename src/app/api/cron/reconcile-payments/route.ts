import { NextRequest, NextResponse } from "next/server";
import { reconcilePendingPaymentsBatch } from "@/features/payment/service";
import { isValidCronAuthorization } from "@/lib/cron-auth";
import { getEnv } from "@/lib/env";

/**
 * Cron endpoint to reconcile stale PENDING / UNKNOWN payOS payments (SPEC §3.6).
 * Protected by CRON_SECRET Bearer token.
 */
export async function GET(req: NextRequest) {
  return handleReconcilePayments(req);
}

export async function POST(req: NextRequest) {
  return handleReconcilePayments(req);
}

async function handleReconcilePayments(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!isValidCronAuthorization(authHeader, getEnv().CRON_SECRET)) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const stats = await reconcilePendingPaymentsBatch(50);
    return NextResponse.json({ ok: true, ...stats });
  } catch (err) {
    console.error("[cron/reconcile-payments]", err);
    return NextResponse.json({ ok: false, error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
