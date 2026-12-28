import { NextRequest, NextResponse } from "next/server";
import { releaseExpiredHoldsBatch } from "@/features/purchase/hold-service";
import { isValidCronAuthorization } from "@/lib/cron-auth";
import { getEnv } from "@/lib/env";

/**
 * Cron endpoint to release expired ticket holds in batches (SPEC §3.4).
 * Protected by CRON_SECRET header.
 */
export async function GET(req: NextRequest) {
  return handleExpireHolds(req);
}

export async function POST(req: NextRequest) {
  return handleExpireHolds(req);
}

async function handleExpireHolds(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!isValidCronAuthorization(authHeader, getEnv().CRON_SECRET)) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  try {
    const released = await releaseExpiredHoldsBatch(50);
    return NextResponse.json({ ok: true, released });
  } catch (err) {
    console.error("[cron/expire-holds]", err);
    return NextResponse.json({ ok: false, error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
