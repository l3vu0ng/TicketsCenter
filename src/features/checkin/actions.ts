"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { AuthGuardError, requireUser } from "@/lib/session";
import { getScannerStats, listRecentCheckInLogs, type ScannerEventStats } from "./queries";
import { CheckInServiceError, scanTicketForEvent } from "./service";
import { type CheckInDbResult, type CheckInDetailCode, scanTicketInputSchema } from "./validators";

export interface SerializedScanOutcome {
  ok: boolean;
  result: CheckInDbResult;
  detailCode: CheckInDetailCode;
  message: string;
  ticketId: string | null;
  buyerName: string | null;
  zoneName: string | null;
  seatLabel: string | null;
  usedAt: string | null;
}

export interface SerializedRecentCheckInLog {
  id: string;
  scannedAt: string;
  result: CheckInDbResult;
  detailCode: CheckInDetailCode;
  zoneName: string | null;
  seatLabel: string | null;
  staffName: string;
}

export interface ScanActionPayload {
  outcome: SerializedScanOutcome;
  recentLogs: SerializedRecentCheckInLog[];
  stats: ScannerEventStats;
}

export async function scanTicketAction(input: {
  eventId: string;
  rawInput: string;
}): Promise<ActionResult<ScanActionPayload>> {
  try {
    const user = await requireUser();
    const parsed = scanTicketInputSchema.safeParse(input);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Dữ liệu soát vé không hợp lệ.",
        "VALIDATION_ERROR",
      );
    }

    const outcome = await scanTicketForEvent(user.id, parsed.data.eventId, parsed.data.rawInput);
    const [recentLogs, stats] = await Promise.all([
      listRecentCheckInLogs(parsed.data.eventId, 25),
      getScannerStats(parsed.data.eventId),
    ]);

    revalidatePath("/check-in");
    revalidatePath(`/check-in/${parsed.data.eventId}`);

    return ok({
      outcome: {
        ...outcome,
        usedAt: outcome.usedAt ? outcome.usedAt.toISOString() : null,
      },
      recentLogs: recentLogs.map((log) => ({
        ...log,
        scannedAt: log.scannedAt.toISOString(),
      })),
      stats,
    });
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return fail(err.message, err.code);
    }
    if (err instanceof CheckInServiceError) {
      return fail(err.message, err.code);
    }
    console.error("scanTicketAction failed", err);
    return fail("Không thể xử lý lượt soát vé lúc này. Vui lòng thử lại.");
  }
}
