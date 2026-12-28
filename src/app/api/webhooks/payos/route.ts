import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";

/**
 * payOS Webhook receiver (SPEC §3.6).
 * Full signature verification + idempotent order capture wired in Payment Phase.
 */
export async function POST() {
  const env = getEnv();
  if (env.PAYMENT_PROVIDER !== "payos") {
    return NextResponse.json({ error: "PAYOS_DISABLED" }, { status: 400 });
  }
  return NextResponse.json({ error: 0, message: "Webhook endpoint scaffolded" });
}
