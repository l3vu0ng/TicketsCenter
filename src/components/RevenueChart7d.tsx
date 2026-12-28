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
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return String(value);
}

export function RevenueChart7d({ data, title = "Doanh thu 7 ngày gần nhất" }: RevenueChart7dProps) {
  const maxVal = Math.max(4, ...data.flatMap((d) => [d.gross, d.net]));

  const width = 640;
  const height = 240;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const groupWidth = data.length > 0 ? chartW / data.length : chartW;
  const barWidth = Math.max(8, Math.min(22, (groupWidth - 18) / 2));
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
                backgroundColor: "#e50914",
              }}
            />
            <span>Tổng thu (Gross)</span>
          </span>
          <span className="d-inline-flex align-items-center gap-1">
            <span
              style={{
                display: "inline-block",
                width: 12,
                height: 12,
                backgroundColor: "#111111",
              }}
            />
            <span>Thực nhận (Net)</span>
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="text-secondary small py-4 text-center">Chưa có dữ liệu doanh thu 7 ngày.</div>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={title}
          className="w-100 h-auto tc-tabular"
          style={{ display: "block" }}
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
                  stroke="#e0e0e0"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#666666"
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
                <rect x={grossX} y={grossY} width={barWidth} height={grossHeight} fill="#e50914">
                  <title>{`${point.label} — Tổng thu: ${formatCurrencyVnd(point.gross)}`}</title>
                </rect>
                <rect x={netX} y={netY} width={barWidth} height={netHeight} fill="#111111">
                  <title>{`${point.label} — Thực nhận: ${formatCurrencyVnd(point.net)}`}</title>
                </rect>
                <text
                  x={groupCenterX}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#111111"
                >
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
