import { buildSafeCsv } from "@/lib/csv";
import { formatVnDateTime } from "@/lib/time";
import type { ReportResult } from "./queries";

export interface ReportCsvExport {
  filename: string;
  csv: string;
}

export function formatReportAsCsv(report: ReportResult): ReportCsvExport {
  const slug = report.type.toLowerCase().replaceAll("_", "-");
  const filename = `ticketscenter-${slug}-${report.fromDate}-to-${report.toDate}.csv`;

  switch (report.type) {
    case "COHORT_REVENUE": {
      const headers = [
        "Ngày thanh toán (VN)",
        "Số đơn đã thanh toán",
        "Doanh thu gộp (VND)",
        "Hoàn tiền hoàn tất (VND)",
        "Doanh thu ròng (VND)",
      ];
      const rows = report.rows.map((r) => [
        r.date,
        r.paidOrders,
        r.grossRevenue,
        r.completedRefunds,
        r.netRevenue,
      ]);
      return { filename, csv: buildSafeCsv(headers, rows) };
    }

    case "CASH_FLOW": {
      const headers = [
        "Ngày giao dịch (VN)",
        "Thu bán vé (VND)",
        "Thu bồi hoàn / trùng lặp (VND)",
        "Chi hoàn vé khách (VND)",
        "Chi bồi hoàn (VND)",
        "Dòng tiền ròng (VND)",
      ];
      const rows = report.rows.map((r) => [
        r.date,
        r.ticketInflow,
        r.compensationInflow,
        r.customerRefundOutflow,
        r.compensationOutflow,
        r.netCashFlow,
      ]);
      return { filename, csv: buildSafeCsv(headers, rows) };
    }

    case "EVENT_SALES": {
      const headers = [
        "Mã sự kiện",
        "Tên sự kiện",
        "Tổ chức",
        "Trạng thái sự kiện",
        "Kết thúc (VN)",
        "Đơn đã thanh toán",
        "Vé hoạt động",
        "Vé đã soát",
        "Vé đã hoàn",
        "Doanh thu gộp (VND)",
        "Hoàn tiền hoàn tất (VND)",
        "Hoa hồng (VND)",
        "Doanh thu ròng (VND)",
        "Trạng thái quyết toán",
      ];
      const rows = report.rows.map((r) => [
        r.eventId,
        r.eventTitle,
        r.organizationName,
        r.eventStatus,
        formatVnDateTime(r.endTime),
        r.paidOrders,
        r.activeTickets,
        r.usedTickets,
        r.refundedTickets,
        r.grossRevenue,
        r.completedRefunds,
        r.commissionAmount,
        r.netRevenue,
        r.settlementStatus,
      ]);
      return { filename, csv: buildSafeCsv(headers, rows) };
    }

    case "SETTLEMENT_BALANCE": {
      const headers = [
        "Mã quyết toán",
        "Mã sự kiện",
        "Tên sự kiện",
        "Tổ chức",
        "Kết thúc (VN)",
        "Trạng thái",
        "Doanh thu gộp (VND)",
        "Tổng hoàn tiền (VND)",
        "Tổng hoa hồng (VND)",
        "Phải trả (VND)",
        "Đã chi trả (VND)",
        "Còn phải trả (VND)",
        "Ngày xác nhận (VN)",
        "Ngày chi trả (VN)",
      ];
      const rows = report.rows.map((r) => [
        r.settlementId,
        r.eventId,
        r.eventTitle,
        r.organizationName,
        formatVnDateTime(r.endTime),
        r.status,
        r.grossRevenue,
        r.totalRefund,
        r.totalCommission,
        r.netPayable,
        r.paidAmount,
        r.availableToPay,
        r.confirmedAt ? formatVnDateTime(r.confirmedAt) : "",
        r.paidAt ? formatVnDateTime(r.paidAt) : "",
      ]);
      return { filename, csv: buildSafeCsv(headers, rows) };
    }
  }
}
