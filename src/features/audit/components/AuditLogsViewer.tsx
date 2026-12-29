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
  validationError: string | null;
}

function formatPreviewValue(value: unknown): string {
  if (value === null) return "null";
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

function truncateUuid(id: string): string {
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
    setFromDate(filter.fromDate);
    setToDate(filter.toDate);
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
          <strong>Chỉ đọc &amp; bất biến cấp cơ sở dữ liệu:</strong> Bảng{" "}
          <code className="tc-mono text-dark">audit_logs</code> chỉ cho phép ghi thêm (append-only)
          và chặn mọi thao tác sửa/xóa trực tiếp. Các trường nhạy cảm (mật khẩu, token, mã QR, chữ
          ký, số tài khoản đầy đủ) được tự động loại bỏ trước khi hiển thị.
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
        className="tc-panel mb-4"
        aria-label="Bộ lọc nhật ký hệ thống"
      >
        <div className="row g-3">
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
            <div className="form-text mt-1">Múi giờ Việt Nam (UTC+7)</div>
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
                  {act}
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
                  {type}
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
              placeholder="Tên, email hoặc username..."
              value={actorSearch}
              onChange={(e) => setActorSearch(e.target.value)}
            />
          </div>

          <div className="col-sm-6 col-lg-5">
            <label htmlFor="audit-entity-id" className="form-label small fw-semibold mb-1">
              Mã đối tượng (UUID)
            </label>
            <input
              id="audit-entity-id"
              name="entityId"
              type="text"
              className="form-control tc-mono"
              placeholder="550e8400-e29b-41d4-a716-..."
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
              className="btn btn-tc-outline text-nowrap px-4"
              style={{ minHeight: 44 }}
              onClick={handleReset}
            >
              Đặt lại
            </button>
            <button
              type="submit"
              className="btn btn-tc-dark text-nowrap px-4"
              style={{ minHeight: 44 }}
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
                          <span className="tc-pill tc-mono text-dark">{row.action}</span>
                        </td>

                        <td className="py-3">
                          <div className="fw-semibold tc-mono">{row.entityType}</div>
                          <div
                            className="tc-mono text-secondary"
                            style={{ fontSize: "0.78rem" }}
                            title={row.entityId}
                          >
                            {truncateUuid(row.entityId)}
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
                                {isExpanded ? "Thu gọn" : "Xem JSON"}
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
                                  Metadata đã lọc bảo mật (chỉ đọc)
                                </span>
                                <span className="small tc-mono text-secondary">
                                  entityId: {row.entityId}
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
