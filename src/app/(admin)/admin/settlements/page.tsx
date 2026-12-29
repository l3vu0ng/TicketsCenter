import type { Metadata } from "next";
import {
  SettlementWorkbench,
  type SerializedSettlementItem,
  type SerializedUnsettledEvent,
} from "@/features/finance/components/SettlementWorkbench";
import {
  getSettlementWorkbenchData,
  type SettlementStatusFilter,
} from "@/features/finance/settlement-queries";
import { uuidSchema } from "@/features/finance/validators";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quyết toán & Chi trả | TicketsCenter Admin",
};

const VALID_STATUS_FILTERS = new Set<SettlementStatusFilter>(["ALL", "DRAFT", "CONFIRMED", "PAID"]);

export default async function AdminSettlementsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; orgId?: string }>;
}) {
  await requireAdmin({ redirectOnFail: true });
  const params = await searchParams;

  const rawStatus = params.status?.trim().toUpperCase() ?? "ALL";
  const selectedStatus: SettlementStatusFilter = VALID_STATUS_FILTERS.has(
    rawStatus as SettlementStatusFilter,
  )
    ? (rawStatus as SettlementStatusFilter)
    : "ALL";

  const rawOrgId = params.orgId?.trim() ?? "";
  const orgParsed = uuidSchema.safeParse(rawOrgId);
  const selectedOrgId = orgParsed.success ? orgParsed.data : "";

  const now = new Date();
  const data = await getSettlementWorkbenchData(
    {
      status: selectedStatus,
      organizationId: selectedOrgId || null,
    },
    now,
  );

  const serializedSettlements: SerializedSettlementItem[] = data.settlements.map((item) => ({
    id: item.id,
    eventId: item.eventId,
    eventTitle: item.eventTitle,
    eventStatus: item.eventStatus,
    eventEndTime: item.eventEndTime.toISOString(),
    organizationId: item.organizationId,
    organizationName: item.organizationName,
    ratePercent: item.ratePercent,
    fixedFee: item.fixedFee,
    grossRevenue: item.grossRevenue,
    totalRefund: item.totalRefund,
    totalCommission: item.totalCommission,
    netPayable: item.netPayable,
    status: item.status,
    confirmedAt: item.confirmedAt ? item.confirmedAt.toISOString() : null,
    paidAt: item.paidAt ? item.paidAt.toISOString() : null,
    updatedAt: item.updatedAt.toISOString(),
    snapshots: item.snapshots.map((snap) => ({
      id: snap.id,
      orderId: snap.orderId,
      orderCode: snap.orderCode,
      orderPaidAt: snap.orderPaidAt ? snap.orderPaidAt.toISOString() : null,
      grossAmount: snap.grossAmount,
      refundAmount: snap.refundAmount,
      commissionAmount: snap.commissionAmount,
      netAmount: snap.netAmount,
    })),
    payout: item.payout
      ? {
          id: item.payout.id,
          amount: item.payout.amount,
          bankName: item.payout.bankName,
          bankAccountMasked: item.payout.bankAccountMasked,
          accountHolderName: item.payout.accountHolderName,
          note: item.payout.note,
          status: item.payout.status,
          providerReference: item.payout.providerReference,
          processedAt: item.payout.processedAt.toISOString(),
        }
      : null,
    blockers: item.blockers,
  }));

  const serializedUnsettled: SerializedUnsettledEvent[] = data.unsettledEvents.map((ev) => ({
    eventId: ev.eventId,
    title: ev.title,
    status: ev.status,
    endTime: ev.endTime.toISOString(),
    organizationId: ev.organizationId,
    organizationName: ev.organizationName,
    ratePercent: ev.ratePercent,
    fixedFee: ev.fixedFee,
  }));

  return (
    <div>
      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Quyết toán & Chi trả</h1>
        <p className="small text-secondary mb-0">
          Tổng hợp snapshot hoa hồng theo từng đơn đã thanh toán, kiểm tra 3 điều kiện trước khi
          chốt bảng kê và ghi nhận chi trả 1 bước mô phỏng cho Ban Tổ Chức.
        </p>
      </div>

      <SettlementWorkbench
        settlements={serializedSettlements}
        counts={data.counts}
        unsettledEvents={serializedUnsettled}
        organizations={data.organizations}
        selectedStatus={selectedStatus}
        selectedOrgId={selectedOrgId}
        renderedAtIso={now.toISOString()}
      />
    </div>
  );
}
