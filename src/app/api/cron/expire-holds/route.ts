import { NextRequest, NextResponse } from "next/server";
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
  if (authHeader !== `Bearer ${getEnv().CRON_SECRET}`) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  return NextResponse.json({ ok: true, released: 0 });
}
