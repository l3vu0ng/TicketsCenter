import { formatCurrencyVnd } from "@/lib/money";

export interface RevenuePoint7d {
  /** Short date label (e.g. "24/12") */
  label: string;
  gross: number;
  net: number;
}

export interface RevenueChart7dProps {
  data: RevenuePoint7d[];
  title?: string;
}

function formatAxisCompact(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1).replace(".", ",")} tỷ`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".", ",")} tr`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

export function RevenueChart7d({ data, title = "Doanh thu 7 ngày gần nhất" }: RevenueChart7dProps) {
  const maxVal = Math.max(4, ...data.flatMap((d) => [d.gross, d.net]));
  const totalGross = data.reduce((sum, d) => sum + d.gross, 0);
  const totalNet = data.reduce((sum, d) => sum + d.net, 0);
  const peakPoint =
    data.length > 0
      ? data.reduce((best, cur) => (cur.gross > best.gross ? cur : best), data[0]!)
      : null;

  const width = 640;
  const height = 250;
  const padLeft = 64;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 38;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const groupWidth = data.length > 0 ? chartW / data.length : chartW;
  const barWidth = Math.max(10, Math.min(24, (groupWidth - 18) / 2));
  const barGap = 4;

  const gridSteps = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="tc-panel">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <h3 className="h6 fw-bold mb-0">{title}</h3>
        <div className="d-flex align-items-center gap-3 small">
          <span className="d-inline-flex align-items-center gap-1">
            <span
              style={{
                display: "inline-block",
                width: 12,
                height: 12,
                backgroundColor: "var(--primary)",
              }}
              aria-hidden="true"
            />
            <span>Tổng thu</span>
          </span>
          <span className="d-inline-flex align-items-center gap-1">
            <span
              style={{
                display: "inline-block",
                width: 12,
                height: 12,
                backgroundColor: "var(--black)",
              }}
              aria-hidden="true"
            />
            <span>Thực nhận</span>
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="text-secondary small py-4 text-center">Chưa có dữ liệu doanh thu 7 ngày.</div>
      ) : (
        <>
          <div className="overflow-x-auto pb-1">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={title}
              className="tc-tabular"
              style={{ display: "block", width: "100%", minWidth: 520, height: "auto" }}
            >
              {/* Horizontal grid lines & Y axis labels */}
              {gridSteps.map((step) => {
                const y = padTop + chartH * (1 - step);
                const val = Math.round(maxVal * step);
                return (
                  <g key={step}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={width - padRight}
                      y2={y}
                      stroke="var(--gray-border)"
                      strokeWidth={1}
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="12"
                      fill="var(--gray-text)"
                    >
                      {formatAxisCompact(val)}
                    </text>
                  </g>
                );
              })}

              {/* Dual bars per day */}
              {data.map((point, idx) => {
                const groupCenterX = padLeft + groupWidth * idx + groupWidth / 2;
                const grossHeight = Math.max(0, (point.gross / maxVal) * chartH);
                const netHeight = Math.max(0, (point.net / maxVal) * chartH);

                const grossX = groupCenterX - barWidth - barGap / 2;
                const netX = groupCenterX + barGap / 2;
                const grossY = padTop + chartH - grossHeight;
                const netY = padTop + chartH - netHeight;

                return (
                  <g key={`${point.label}-${idx}`}>
                    <rect
                      x={grossX}
                      y={grossY}
                      width={barWidth}
                      height={grossHeight}
                      fill="var(--primary)"
                    />
                    <rect
                      x={netX}
                      y={netY}
                      width={barWidth}
                      height={netHeight}
                      fill="var(--black)"
                    />
                    <text
                      x={groupCenterX}
                      y={height - 12}
                      textAnchor="middle"
                      fontSize="12"
                      fill="var(--black)"
                    >
                      {point.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="d-flex flex-wrap gap-3 gap-md-4 pt-3 mt-2 border-top small tc-tabular">
            <div>
              <span className="text-secondary me-1">Tổng thu 7 ngày:</span>
              <strong className="text-danger">{formatCurrencyVnd(totalGross)}</strong>
            </div>
            <div>
              <span className="text-secondary me-1">Thực nhận 7 ngày:</span>
              <strong>{formatCurrencyVnd(totalNet)}</strong>
            </div>
            {peakPoint && peakPoint.gross > 0 ? (
              <div>
                <span className="text-secondary me-1">Cao nhất ({peakPoint.label}):</span>
                <strong>{formatCurrencyVnd(peakPoint.gross)}</strong>
              </div>
            ) : null}
          </div>

          <div className="table-responsive mt-2">
            <table className="table table-sm mb-0 small tc-tabular">
              <caption className="visually-hidden">Giá trị tổng thu và thực nhận từng ngày</caption>
              <thead>
                <tr className="text-secondary">
                  <th scope="row" className="fw-semibold border-0 ps-0 text-nowrap">
                    Ngày
                  </th>
                  {data.map((point, idx) => (
                    <th
                      key={`${point.label}-h-${idx}`}
                      scope="col"
                      className="text-end fw-semibold border-0 text-nowrap"
                    >
                      {point.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="fw-normal text-secondary ps-0 text-nowrap">
                    Tổng thu
                  </th>
                  {data.map((point, idx) => (
                    <td
                      key={`${point.label}-g-${idx}`}
                      className="text-end text-nowrap"
                    >
                      {formatAxisCompact(point.gross)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className="fw-normal text-secondary border-0 ps-0 text-nowrap">
                    Thực nhận
                  </th>
                  {data.map((point, idx) => (
                    <td
                      key={`${point.label}-n-${idx}`}
                      className="text-end border-0 fw-semibold text-nowrap"
                    >
                      {formatAxisCompact(point.net)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
