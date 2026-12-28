import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { QrScannerWorkbench } from "@/features/checkin/components/QrScannerWorkbench";
import { getScannerEventContext } from "@/features/checkin/queries";
import { CheckInServiceError } from "@/features/checkin/validators";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cổng soát vé QR",
};

export default async function ScannerPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const user = await requireUser({ redirectOnFail: true });
  const { eventId } = await params;

  let context = null;
  try {
    context = await getScannerEventContext(user.id, eventId);
  } catch (err) {
    if (err instanceof CheckInServiceError && err.code === "FORBIDDEN") {
      return (
        <div
          className="p-4 p-md-5 text-center mx-auto"
          style={{
            maxWidth: 600,
            background: "#191919",
            border: "1px solid #e50914",
          }}
        >
          <i className="fa-solid fa-shield-halved fa-2x mb-3" style={{ color: "#e50914" }} aria-hidden="true" />
          <h1 className="h4 fw-bold text-white mb-2">Không có quyền soát vé</h1>
          <p className="small mb-4" style={{ color: "#d4d4d4" }}>
            {err.message}
          </p>
          <Link
            href="/check-in"
            className="btn px-4 d-inline-flex align-items-center"
            style={{
              minHeight: 44,
              background: "#e50914",
              border: "1px solid #e50914",
              color: "#ffffff",
              fontWeight: 600,
            }}
          >
            <i className="fa-solid fa-arrow-left me-2" aria-hidden="true" />
            Quay lại chọn sự kiện
          </Link>
        </div>
      );
    }
    throw err;
  }

  if (!context) {
    notFound();
  }

  return (
    <QrScannerWorkbench
      event={{
        ...context.event,
        archivedAt: context.event.archivedAt ? context.event.archivedAt.toISOString() : null,
        startTime: context.event.startTime.toISOString(),
        endTime: context.event.endTime.toISOString(),
        checkInOpenAt: context.event.checkInOpenAt.toISOString(),
      }}
      memberRole={context.memberRole}
      windowOpen={context.windowOpen}
      windowState={context.windowState}
      initialStats={context.stats}
      initialLogs={context.recentLogs.map((log) => ({
        ...log,
        scannedAt: log.scannedAt.toISOString(),
      }))}
    />
  );
}
