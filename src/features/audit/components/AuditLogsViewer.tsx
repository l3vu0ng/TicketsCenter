"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, Fragment, useState } from "react";
import { Pagination } from "@/components/Pagination";
import { formatVnDateTime } from "@/lib/time";
import {
  AUDIT_PAGE_SIZES,
  type AuditPageSize,
  buildAuditQueryString,
} from "../query-string";

export interface SerializedAuditLogRow {
  id: number;
  createdAtIso: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorUsername: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
}

export interface AuditFilterView {
  fromDate: string;
  toDate: string;
  action: string;
  entityType: string;
  actorSearch: string;
  entityId: string;
  page: number;
  pageSize: AuditPageSize;
}

interface AuditLogsViewerProps {
  rows: SerializedAuditLogRow[];
  total: number;
  page: number;
  pageSize: AuditPageSize;
  totalPages: number;
  availableActions: string[];
  availableEntityTypes: string[];
  filter: AuditFilterView;
  defaultFromDate: string;
  defaultToDate: string;
  validationError: string | null;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  COMMISSION_RULE_CREATED: "Tạo chính sách hoa hồng",
  COMMISSION_RULE_UPDATED: "Cập nhật chính sách hoa hồng",
  COMMISSION_RULE_DELETED: "Xóa chính sách hoa hồng",
  COUPON_CREATED: "Tạo mã giảm giá",
  COUPON_UPDATED: "Cập nhật mã giảm giá",
  COUPON_TOGGLED: "Bật / tắt mã giảm giá",
  COUPON_DELETED: "Xóa mã giảm giá",
  EVENT_CREATED: "Tạo sự kiện",
  EVENT_UPDATED: "Cập nhật sự kiện",
  EVENT_COVER_UPDATED: "Cập nhật ảnh bìa sự kiện",
  EVENT_DELETED: "Xóa bản nháp sự kiện",
  EVENT_SUBMITTED: "Gửi duyệt sự kiện",
  EVENT_PUBLISHED: "Xuất bản sự kiện",
  EVENT_REJECTED: "Từ chối sự kiện",
  EVENT_ARCHIVED: "Lưu trữ sự kiện",
  EVENT_UNARCHIVED: "Khôi phục sự kiện",
  EVENT_CANCELLATION_REQUESTED: "Gửi yêu cầu hủy sự kiện",
  EVENT_CANCELLATION_REJECTED: "Từ chối yêu cầu hủy sự kiện",
  EVENT_CANCELLATION_USED_TICKET_EXCEPTION: "Ngoại lệ vé đã soát khi hủy sự kiện",
  EVENT_CANCELLED: "Hủy sự kiện",
  ORDER_CREATED: "Tạo đơn hàng",
  ORDER_PAID_FREE: "Hoàn tất đơn miễn phí",
  ORG_MEMBER_ADDED: "Thêm thành viên tổ chức",
  ORG_MEMBER_REACTIVATED: "Kích hoạt lại thành viên",
  ORG_MEMBER_UPDATED: "Cập nhật thành viên tổ chức",
  ORGANIZATION_REQUESTED: "Gửi đăng ký tổ chức",
  ORGANIZATION_APPROVED: "Phê duyệt tổ chức",
  ORGANIZATION_REJECTED: "Từ chối tổ chức",
  ORG_APPROVED: "Phê duyệt tổ chức",
  ORG_REJECTED: "Từ chối tổ chức",
  PAYMENT_INITIATED: "Khởi tạo thanh toán",
  PAYMENT_CAPTURED: "Thu tiền thành công",
  PAYMENT_FAILED: "Thanh toán thất bại",
  PAYMENT_COMPENSATION_CREATED: "Tạo bồi hoàn thanh toán",
  REFUND_REQUESTED: "Gửi yêu cầu hoàn vé",
  REFUND_APPROVED: "Phê duyệt hoàn tiền",
  REFUND_COMPLETED: "Hoàn tiền thành công",
  REFUND_REJECTED: "Từ chối hoàn tiền",
  REFUND_TRANSFER_FAILED: "Chuyển tiền hoàn thất bại",
  SETTLEMENT_RECALCULATED: "Tính lại quyết toán",
  SETTLEMENT_CONFIRMED: "Chốt quyết toán",
  SETTLEMENT_PAID: "Đã chi trả quyết toán",
  TICKET_HOLD_CREATED: "Giữ chỗ vé",
  TICKET_HOLD_CANCELLED: "Hủy giữ chỗ vé",
  ZONE_CREATED: "Tạo khu vực vé",
  ZONE_UPDATED: "Cập nhật khu vực vé",
  ZONE_PRICE_UPDATED: "Cập nhật giá vé",
  ZONE_DELETED: "Xóa khu vực vé",
  ZONE_SEATS_GENERATED: "Khởi tạo sơ đồ ghế",
  TAMPERED: "Phát hiện mã vé bất thường",
};

const AUDIT_ENTITY_TYPE_LABELS: Record<string, string> = {
  ORGANIZATION: "Tổ chức",
  ORGANIZATION_MEMBER: "Thành viên tổ chức",
  EVENT: "Sự kiện",
  ZONE: "Khu vực vé",
  TICKET: "Vé điện tử",
  TICKET_HOLD: "Giữ chỗ vé",
  ORDER: "Đơn hàng",
  PAYMENT: "Thanh toán",
  REFUND: "Hoàn tiền",
  COMMISSION_RULE: "Chính sách hoa hồng",
  SETTLEMENT: "Quyết toán",
  COUPON: "Mã giảm giá",
  USER: "Tài khoản",
};

function formatReadableFallback(code: string): string {
  const words = code.replace(/_/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : code;
}

function getActionLabel(code: string): string {
  return AUDIT_ACTION_LABELS[code.toUpperCase()] ?? formatReadableFallback(code);
}

function getEntityTypeLabel(code: string): string {
  return AUDIT_ENTITY_TYPE_LABELS[code.toUpperCase()] ?? formatReadableFallback(code);
}

function formatPreviewValue(value: unknown): string {
  if (value === null) return "Trống";
  if (typeof value === "string") {
    return value.length > 36 ? `${value.slice(0, 36)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.length} mục]`;
  }
  if (typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).length} trường}`;
  }
  return String(value);
}

function truncateId(id: string): string {
  return id.length > 13 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

export function AuditLogsViewer({
  rows,
  total,
  page,
  pageSize,
  totalPages,
  availableActions,
  availableEntityTypes,
  filter,
  defaultFromDate,
  defaultToDate,
  validationError,
}: AuditLogsViewerProps) {
  const router = useRouter();

  const [fromDate, setFromDate] = useState(filter.fromDate);
  const [toDate, setToDate] = useState(filter.toDate);
  const [action, setAction] = useState(filter.action);
  const [entityType, setEntityType] = useState(filter.entityType);
  const [actorSearch, setActorSearch] = useState(filter.actorSearch);
  const [entityId, setEntityId] = useState(filter.entityId);
  const [selectedPageSize, setSelectedPageSize] = useState<AuditPageSize>(filter.pageSize);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set());

  const actionOptions =
    filter.action && !availableActions.includes(filter.action)
      ? [filter.action, ...availableActions]
      : availableActions;

  const entityTypeOptions =
    filter.entityType && !availableEntityTypes.includes(filter.entityType)
      ? [filter.entityType, ...availableEntityTypes]
      : availableEntityTypes;

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const qs = buildAuditQueryString({
      from: fromDate,
      to: toDate,
      action,
      entityType,
      actor: actorSearch,
      entityId,
      page: 1,
      pageSize: selectedPageSize,
    });
    router.push(qs ? `/admin/audit?${qs}` : "/admin/audit");
  }

  function handleReset() {
    setFromDate(defaultFromDate);
    setToDate(defaultToDate);
    setAction("");
    setEntityType("");
    setActorSearch("");
    setEntityId("");
    setSelectedPageSize(20);
    router.push("/admin/audit");
  }

  function toggleExpand(rowId: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  }

  function buildPageHref(targetPage: number): string {
    const qs = buildAuditQueryString({
      from: filter.fromDate,
      to: filter.toDate,
      action: filter.action,
      entityType: filter.entityType,
      actor: filter.actorSearch,
      entityId: filter.entityId,
      page: targetPage,
      pageSize,
    });
    return qs ? `/admin/audit?${qs}` : "/admin/audit";
  }

  return (
    <div>
      {/* Read-only immutability notice */}
      <div
        className="d-flex align-items-start gap-3 p-3 mb-4"
        style={{
          background: "var(--gray-bg)",
          border: "1px solid var(--gray-border)",
        }}
        role="note"
      >
        <i
          className="fa-solid fa-shield-halved mt-1"
          style={{ color: "var(--black)" }}
          aria-hidden="true"
        />
        <div className="small">
          <strong>Nhật ký hệ thống chỉ đọc, không thể sửa hoặc xóa.</strong> Các thông tin nhạy cảm
          (mật khẩu, mã truy cập, mã QR, chữ ký, số tài khoản đầy đủ) được tự động ẩn trước khi
          hiển thị.
        </div>
      </div>

      {/* Inline validation alert */}
      {validationError ? (
        <div
          className="p-3 mb-4 small"
          style={{
            background: "var(--status-red-bg)",
            color: "var(--status-red-fg)",
            border: "1px solid var(--status-red-bd)",
          }}
          role="alert"
        >
          <i className="fa-solid fa-circle-exclamation me-2" aria-hidden="true" />
          <strong>Tham số lọc chưa hợp lệ:</strong> {validationError}
        </div>
      ) : null}

      {/* Filter form */}
      <form
        onSubmit={handleSubmit}
        method="get"
        action="/admin/audit"
        className="tc-panel p-3 p-md-4 mb-4"
        aria-label="Bộ lọc nhật ký hệ thống"
      >
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h2 className="h6 fw-bold mb-0">Bộ lọc nhật ký</h2>
          <span className="small text-secondary">Múi giờ Việt Nam (UTC+7)</span>
        </div>

        <div className="row g-3 align-items-end">
          <div className="col-sm-6 col-lg-3">
            <label htmlFor="audit-from-date" className="form-label small fw-semibold mb-1">
              Từ ngày
            </label>
            <input
              id="audit-from-date"
              name="from"
              type="date"
              className="form-control tc-tabular"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div className="col-sm-6 col-lg-3">
            <label htmlFor="audit-to-date" className="form-label small fw-semibold mb-1">
              Đến ngày
            </label>
            <input
              id="audit-to-date"
              name="to"
              type="date"
              className="form-control tc-tabular"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          <div className="col-sm-6 col-lg-3">
            <label htmlFor="audit-action" className="form-label small fw-semibold mb-1">
              Hành động
            </label>
            <select
              id="audit-action"
              name="action"
              className="form-select"
              value={action}
              onChange={(e) => setAction(e.target.value)}
            >
              <option value="">Tất cả hành động</option>
              {actionOptions.map((act) => (
                <option key={act} value={act}>
                  {getActionLabel(act)}
                </option>
              ))}
            </select>
          </div>

          <div className="col-sm-6 col-lg-3">
            <label htmlFor="audit-entity-type" className="form-label small fw-semibold mb-1">
              Loại đối tượng
            </label>
            <select
              id="audit-entity-type"
              name="entityType"
              className="form-select"
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
            >
              <option value="">Tất cả đối tượng</option>
              {entityTypeOptions.map((type) => (
                <option key={type} value={type}>
                  {getEntityTypeLabel(type)}
                </option>
              ))}
            </select>
          </div>

          <div className="col-sm-6 col-lg-5">
            <label htmlFor="audit-actor" className="form-label small fw-semibold mb-1">
              Người thực hiện
            </label>
            <input
              id="audit-actor"
              name="actor"
              type="text"
              className="form-control"
              maxLength={100}
              placeholder="Tên, email hoặc tên đăng nhập..."
              value={actorSearch}
              onChange={(e) => setActorSearch(e.target.value)}
            />
          </div>

          <div className="col-sm-6 col-lg-5">
            <label htmlFor="audit-entity-id" className="form-label small fw-semibold mb-1">
              Mã đối tượng
            </label>
            <input
              id="audit-entity-id"
              name="entityId"
              type="text"
              className="form-control tc-mono"
              placeholder="Nhập mã đối tượng..."
              value={entityId}
              onChange={(e) => setEntityId(e.target.value)}
            />
          </div>

          <div className="col-sm-4 col-lg-2">
            <label htmlFor="audit-page-size" className="form-label small fw-semibold mb-1">
              Số dòng/trang
            </label>
            <select
              id="audit-page-size"
              name="pageSize"
              className="form-select tc-tabular"
              value={selectedPageSize}
              onChange={(e) => setSelectedPageSize(Number(e.target.value) as AuditPageSize)}
            >
              {AUDIT_PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} dòng
                </option>
              ))}
            </select>
          </div>

          <div className="col-12 d-flex flex-wrap justify-content-end gap-2 pt-1">
            <button
              type="button"
              className="btn btn-tc-outline px-4"
              onClick={handleReset}
            >
              Đặt lại
            </button>
            <button
              type="submit"
              className="btn btn-tc-dark px-4"
            >
              Lọc nhật ký
            </button>
          </div>
        </div>
      </form>

      {/* Summary Bar */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <p className="small text-secondary mb-0 tc-tabular">
          Hiển thị <strong>{rows.length.toLocaleString("vi-VN")}</strong> /{" "}
          <strong>{total.toLocaleString("vi-VN")}</strong> bản ghi (Trang{" "}
          <strong>{page.toLocaleString("vi-VN")}</strong> /{" "}
          <strong>{totalPages.toLocaleString("vi-VN")}</strong>)
        </p>
        <span className="small text-secondary tc-tabular">
          Khoảng lọc: {filter.fromDate} → {filter.toDate} (UTC+7)
        </span>
      </div>

      {/* Flat Audit Table */}
      <div className="tc-panel p-0">
        {rows.length === 0 ? (
          <div className="text-center py-5 px-3">
            <i
              className="fa-solid fa-scroll fa-2x text-secondary mb-3 opacity-50"
              aria-hidden="true"
            />
            <h2 className="h6 fw-bold mb-2">Không có bản ghi nhật ký phù hợp</h2>
            <p className="small text-secondary mb-3">
              Thử mở rộng khoảng ngày hoặc xóa bớt tiêu chí lọc để xem lịch sử hoạt động hệ thống.
            </p>
            <button
              type="button"
              className="btn btn-tc-outline px-4"
              style={{ minHeight: 44 }}
              onClick={handleReset}
            >
              Đặt lại bộ lọc
            </button>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table align-middle mb-0 small tc-tabular">
              <thead>
                <tr
                  style={{
                    background: "var(--gray-bg)",
                    borderBottom: "1px solid var(--gray-border)",
                  }}
                >
                  <th scope="col" className="ps-3 py-3 text-nowrap">
                    Thời gian (VN)
                  </th>
                  <th scope="col" className="py-3">
                    Người thực hiện
                  </th>
                  <th scope="col" className="py-3">
                    Hành động
                  </th>
                  <th scope="col" className="py-3">
                    Đối tượng
                  </th>
                  <th scope="col" className="pe-3 py-3">
                    Dữ liệu chi tiết
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const entries = row.metadata ? Object.entries(row.metadata) : [];
                  const previewEntries = entries.slice(0, 3);
                  const isExpanded = expandedIds.has(row.id);
                  const detailId = `audit-metadata-${row.id}`;

                  return (
                    <Fragment key={row.id}>
                      <tr style={{ borderBottom: "1px solid var(--gray-border)" }}>
                        <td className="ps-3 py-3 text-nowrap text-secondary">
                          <div className="text-dark fw-semibold">
                            {formatVnDateTime(row.createdAtIso)}
                          </div>
                          <div className="tc-mono" style={{ fontSize: "0.72rem" }}>
                            #{row.id}
                          </div>
                        </td>

                        <td className="py-3">
                          {row.actorId === null ? (
                            <span className="text-secondary fw-semibold">
                              Hệ thống / Tự động
                            </span>
                          ) : (
                            <div>
                              <div className="fw-semibold text-dark">
                                {row.actorName ?? "Tài khoản không xác định"}
                              </div>
                              <div className="text-secondary" style={{ fontSize: "0.78rem" }}>
                                {row.actorUsername ? `@${row.actorUsername}` : ""}
                                {row.actorUsername && row.actorEmail ? " · " : ""}
                                {row.actorEmail ?? ""}
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-3">
                          <span className="tc-pill text-dark" title={row.action}>
                            {getActionLabel(row.action)}
                          </span>
                        </td>

                        <td className="py-3">
                          <div className="fw-semibold" title={row.entityType}>
                            {getEntityTypeLabel(row.entityType)}
                          </div>
                          <div
                            className="tc-mono text-secondary"
                            style={{ fontSize: "0.78rem" }}
                            title={row.entityId}
                          >
                            {truncateId(row.entityId)}
                          </div>
                        </td>

                        <td className="pe-3 py-3" style={{ minWidth: 260 }}>
                          {entries.length === 0 ? (
                            <span className="text-secondary">—</span>
                          ) : (
                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
                              <div className="d-flex flex-wrap gap-1">
                                {previewEntries.map(([key, value]) => (
                                  <span
                                    key={key}
                                    className="px-2 py-1 tc-mono"
                                    style={{
                                      fontSize: "0.72rem",
                                      background: "var(--gray-bg)",
                                      border: "1px solid var(--gray-border)",
                                      color: "var(--black)",
                                    }}
                                  >
                                    <span className="text-secondary">{key}:</span>{" "}
                                    {formatPreviewValue(value)}
                                  </span>
                                ))}
                                {entries.length > 3 ? (
                                  <span
                                    className="px-2 py-1 text-secondary"
                                    style={{ fontSize: "0.72rem" }}
                                  >
                                    +{entries.length - 3} trường
                                  </span>
                                ) : null}
                              </div>

                              <button
                                type="button"
                                className="btn btn-tc-outline btn-sm px-3 text-nowrap"
                                style={{ minHeight: 44 }}
                                aria-expanded={isExpanded}
                                aria-controls={isExpanded && row.metadata ? detailId : undefined}
                                onClick={() => toggleExpand(row.id)}
                              >
                                {isExpanded ? "Thu gọn" : "Xem chi tiết"}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>

                      {isExpanded && row.metadata ? (
                        <tr style={{ background: "var(--gray-surface)" }}>
                          <td colSpan={5} className="px-3 py-3">
                            <div id={detailId}>
                              <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                                <span className="small fw-semibold text-uppercase text-secondary">
                                  Chi tiết đã ẩn thông tin nhạy cảm (chỉ đọc)
                                </span>
                                <span className="small tc-mono text-secondary">
                                  Mã đối tượng: {row.entityId}
                                </span>
                              </div>
                              <pre
                                className="tc-mono p-3 mb-0 small"
                                style={{
                                  background: "var(--white)",
                                  border: "1px solid var(--gray-border)",
                                  maxHeight: 320,
                                  overflow: "auto",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word",
                                }}
                              >
                                {JSON.stringify(row.metadata, null, 2)}
                              </pre>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Pagination
        currentPage={page}
        totalPages={totalPages}
        buildHref={buildPageHref}
        className="mt-4"
      />
    </div>
  );
}
