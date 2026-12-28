import type { Metadata } from "next";
import { AdminEventApprovalList } from "@/features/event/components/AdminEventApprovalList";
import { listEventsForAdmin } from "@/features/event/queries";
import { EVENT_STATUSES, type EventStatus } from "@/features/event/validators";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = {
  title: "Thẩm định sự kiện | TicketsCenter Admin",
};

const VALID_STATUSES = new Set<string>(["ALL", ...EVENT_STATUSES]);

export default async function AdminEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireAdmin({ redirectOnFail: true });
  const params = await searchParams;
  const rawStatus = params.status?.toUpperCase() ?? "PENDING_APPROVAL";
  const initialStatus = (VALID_STATUSES.has(rawStatus) ? rawStatus : "PENDING_APPROVAL") as
    | "ALL"
    | EventStatus;

  const { items, counts } = await listEventsForAdmin("ALL");

  const serializedItems = items.map((item) => ({
    ...item,
    archivedAt: item.archivedAt ? item.archivedAt.toISOString() : null,
    saleStart: item.saleStart.toISOString(),
    saleEnd: item.saleEnd.toISOString(),
    startTime: item.startTime.toISOString(),
    endTime: item.endTime.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    commissionRules: item.commissionRules.map((r) => ({
      ...r,
      effectiveFrom: r.effectiveFrom.toISOString(),
      effectiveTo: r.effectiveTo.toISOString(),
    })),
  }));

  return (
    <div>
      <div className="mb-4 pb-3 border-bottom">
        <h1 className="tc-section-title mb-2">Thẩm định sự kiện</h1>
        <p className="small text-secondary mb-0">
          Kiểm tra ảnh bìa, lịch trình, tồn kho khu/ghế và chọn chính sách hoa hồng hợp lệ trước khi
          công khai sự kiện lên sàn.
        </p>
      </div>

      <div className="tc-callout mb-4">
        <strong>Điều kiện công khai:</strong> Sự kiện phải thuộc tổ chức <code>APPROVED</code>, có
        ảnh bìa, có ít nhất 1 khu vực vé, mọi khu ghế ngồi có ít nhất 1 ghế và chính sách hoa hồng
        được chọn phải có hiệu lực tại cả thời điểm duyệt lẫn thời điểm bắt đầu sự kiện.
      </div>

      <AdminEventApprovalList
        items={serializedItems}
        counts={counts}
        initialStatus={initialStatus}
      />
    </div>
  );
}
