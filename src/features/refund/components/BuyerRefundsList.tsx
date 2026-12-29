"use client";

import Link from "next/link";
import { useState } from "react";
import { StatusPill } from "@/components/StatusPill";
import { formatCurrencyVnd, formatVnd } from "@/lib/money";
import { formatVnDateTime } from "@/lib/time";
import {
  getRefundPurposeLabel,
  getRefundStatusLabel,
  type RefundPurpose,
  type RefundStatus,
} from "../validators";

export interface SerializedBuyerRefundTicket {
  id: string;
  ticketCode: string;
  zoneName: string;
  seatLabel: string | null;
  paidAmount: number;
  status: string;
}

export interface SerializedBuyerRefundItem {
  id: string;
  orderId: string;
  orderCode: string;
  eventId: string;
  eventTitle: string;
  eventStatus: string;
  eventArchivedAt: string | null;
  venueName: string;
  eventStartTime: string;
  purpose: RefundPurpose;
  reasonType: string | null;
  reason: string | null;
  rejectionReason: string | null;
  amount: number;
  status: RefundStatus;
  providerReference: string | null;
  createdAt: string;
  decidedAt: string | null;
  processedAt: string | null;
  ticketCount: number;
  tickets: SerializedBuyerRefundTicket[];
}

interface BuyerRefundsListProps {
  items: SerializedBuyerRefundItem[];
}

export function BuyerRefundsList({ items }: BuyerRefundsListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="d-flex flex-column gap-3">
      {items.map((item) => {
        const isExpanded = expandedId === item.id;
        const shortRef = `REF-${item.id.slice(0, 8).toUpperCase()}`;

        return (
          <article key={item.id} className="tc-order-card">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pb-3 mb-3 border-bottom">
              <div className="d-flex flex-wrap align-items-center gap-3 small">
                <span className="tc-mono fw-semibold text-dark">{shortRef}</span>
                <Link
                  href={`/me/orders/${item.orderId}`}
                  className="tc-mono text-secondary text-decoration-none"
                >
                  Đơn: {item.orderCode}
                </Link>
                <span className="text-secondary tc-tabular">
                  <i className="fa-regular fa-clock me-1" aria-hidden="true" />
                  {formatVnDateTime(item.createdAt)}
                </span>
              </div>
              <div className="d-flex flex-wrap align-items-center gap-2">
                {item.purpose === "PAYMENT_COMPENSATION" ? (
                  <span className="tc-pill">{getRefundPurposeLabel(item.purpose)}</span>
                ) : null}
                <StatusPill status={item.status} label={getRefundStatusLabel(item.status)} />
              </div>
            </div>

            <div className="row g-3 align-items-center">
              <div className="col-md-7">
                <h2 className="h5 fw-bold mb-1">
                  {item.eventStatus === "PUBLISHED" && !item.eventArchivedAt ? (
                    <Link
                      href={`/events/${item.eventId}`}
                      className="text-dark text-decoration-none"
                    >
                      {item.eventTitle}
                    </Link>
                  ) : (
                    <span className="text-dark">{item.eventTitle}</span>
                  )}
                </h2>
                <p className="small text-secondary mb-1">
                  <i className="fa-solid fa-location-dot me-2" aria-hidden="true" />
                  {item.venueName}
                </p>
                <p className="small text-secondary mb-2 tc-tabular">
                  <i className="fa-regular fa-calendar me-2" aria-hidden="true" />
                  {formatVnDateTime(item.eventStartTime)}
                </p>

                <div className="d-flex flex-wrap align-items-center gap-2 small">
                  {item.purpose === "CUSTOMER_REFUND" ? (
                    <span className="tc-pill tc-tabular">{item.ticketCount} vé</span>
                  ) : (
                    <span className="tc-pill">Hoàn trả tự động</span>
                  )}
                  {item.providerReference ? (
                    <span className="text-secondary tc-mono">
                      Mã giao dịch: {item.providerReference}
                    </span>
                  ) : null}
                </div>

                {item.reason ? (
                  <p className="small text-secondary mt-2 mb-0">
                    <strong className="text-dark">Lý do:</strong> {item.reason}
                  </p>
                ) : null}

                {item.status === "REJECTED" && item.rejectionReason ? (
                  <div className="tc-callout mt-2 py-2 px-3" role="note">
                    <strong>Lý do từ chối:</strong> {item.rejectionReason}
                  </div>
                ) : null}
              </div>

              <div className="col-md-5 text-md-end">
                <div className="mb-3">
                  <span className="small text-secondary d-block">Số tiền hoàn</span>
                  <span className="tc-price fs-4 tc-tabular">
                    {formatCurrencyVnd(item.amount)}
                  </span>
                </div>

                <div className="d-flex flex-wrap justify-content-md-end gap-2">
                  <button
                    type="button"
                    className="btn btn-tc-outline px-3 d-inline-flex align-items-center gap-2"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                  >
                    <i
                      className={`fa-solid ${isExpanded ? "fa-chevron-up" : "fa-chevron-down"}`}
                      aria-hidden="true"
                    />
                    <span>{isExpanded ? "Thu gọn" : "Xem tiến độ và vé"}</span>
                  </button>
                </div>
              </div>
            </div>

            {isExpanded ? (
              <div className="mt-3 pt-3 border-top">
                <h3 className="h6 fw-bold text-uppercase mb-2">Tiến độ xử lý</h3>
                <dl className="row g-2 small mb-3 tc-tabular">
                  <dt className="col-sm-4 text-secondary fw-normal">Gửi yêu cầu</dt>
                  <dd className="col-sm-8 mb-0">{formatVnDateTime(item.createdAt)}</dd>
                  <dt className="col-sm-4 text-secondary fw-normal">Thời điểm duyệt/từ chối</dt>
                  <dd className="col-sm-8 mb-0">
                    {item.decidedAt ? formatVnDateTime(item.decidedAt) : "Chưa xử lý"}
                  </dd>
                  <dt className="col-sm-4 text-secondary fw-normal">Hoàn tất chuyển tiền</dt>
                  <dd className="col-sm-8 mb-0">
                    {item.processedAt ? formatVnDateTime(item.processedAt) : "Chưa hoàn tất"}
                  </dd>
                </dl>

                {item.tickets.length > 0 ? (
                  <>
                    <h3 className="h6 fw-bold text-uppercase mb-2">
                      Vé trong yêu cầu ({item.tickets.length})
                    </h3>
                    <div className="table-responsive">
                      <table className="table table-bordered table-sm align-middle mb-0 small">
                        <thead className="table-light">
                          <tr>
                            <th scope="col">Mã vé</th>
                            <th scope="col">Khu vực / Ghế</th>
                            <th scope="col" className="text-end">
                              Giá đã trả
                            </th>
                            <th scope="col">Trạng thái</th>
                          </tr>
                        </thead>
                        <tbody>
                          {item.tickets.map((t) => (
                            <tr key={t.id}>
                              <td className="tc-mono fw-semibold">{t.ticketCode}</td>
                              <td>
                                <strong>{t.zoneName}</strong>
                                <span className="text-secondary d-block">
                                  {t.seatLabel ?? "Vé tự do / Standing"}
                                </span>
                              </td>
                              <td className="text-end tc-tabular">{formatVnd(t.paidAmount)}</td>
                              <td>
                                <StatusPill status={t.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p className="small text-secondary mb-0">
                    Yêu cầu bồi hoàn này không gắn với vé phát hành và được xử lý về giao dịch
                    thanh toán gốc.
                  </p>
                )}
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
