import { useId, useState } from "react";
import type { ChartStyle } from "../types/models";
import { formatTimeShort } from "../lib/format";

export interface SparklineSeries {
  label: string;
  color: string;
  values: number[];
}

interface SparklineChartProps {
  series: SparklineSeries[];
  timestamps: number[];
  height?: number;
  fixedMax?: number;
  styleVariant?: ChartStyle;
  showGrid?: boolean;
  formatValue: (val: number) => string;
}

export function SparklineChart({
  series,
  timestamps,
  height = 104,
  fixedMax,
  styleVariant = "area",
  showGrid = true,
  formatValue,
}: SparklineChartProps) {
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 400;
  const padTop = 6;
  const padBottom = 6;
  const plotHeight = height - padTop - padBottom;

  const count = Math.max(2, ...series.map((s) => s.values.length));

  let maxVal = fixedMax ?? 0;
  if (fixedMax === undefined) {
    for (const s of series) {
      for (const v of s.values) {
        if (v > maxVal) maxVal = v;
      }
    }
    maxVal = maxVal <= 0 ? 1 : maxVal * 1.15;
  }

  const xForIndex = (idx: number, len: number) => {
    if (len <= 1) return width;
    return (idx / (len - 1)) * width;
  };

  const yForValue = (val: number) => {
    const clamped = Math.max(0, Math.min(maxVal, val));
    const ratio = clamped / maxVal;
    return padTop + plotHeight * (1 - ratio);
  };

  const primary = series[0];
  const primaryLen = primary?.values.length ?? 0;

  const buildLinePath = (values: number[]) => {
    if (values.length === 0) return "";
    if (values.length === 1) {
      const y = yForValue(values[0]);
      return `M 0 ${y.toFixed(1)} L ${width} ${y.toFixed(1)}`;
    }
    if (styleVariant === "step") {
      const parts: string[] = [];
      let prevY = yForValue(values[0]);
      parts.push(`M ${xForIndex(0, values.length).toFixed(1)} ${prevY.toFixed(1)}`);
      for (let i = 1; i < values.length; i++) {
        const x = xForIndex(i, values.length);
        const y = yForValue(values[i]);
        parts.push(`L ${x.toFixed(1)} ${prevY.toFixed(1)}`);
        parts.push(`L ${x.toFixed(1)} ${y.toFixed(1)}`);
        prevY = y;
      }
      return parts.join(" ");
    }
    return values
      .map((val, idx) => {
        const x = xForIndex(idx, values.length);
        const y = yForValue(val);
        return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const buildAreaPath = (values: number[]) => {
    if (values.length === 0) return "";
    const line = buildLinePath(values);
    const baseline = height - padBottom;
    return `${line} L ${width} ${baseline} L 0 ${baseline} Z`;
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (primaryLen === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(relX * Math.max(0, primaryLen - 1));
    setHoverIdx(idx);
  };

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < primaryLen ? hoverIdx : null;

  return (
    <div className="relative select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full overflow-visible block"
        style={{ height }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={series.map((s) => s.label).join(" and ")}
      >
        <defs>
          {series.map((s, idx) => (
            <linearGradient
              key={s.label}
              id={`grad-${uid}-${idx}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={s.color} stopOpacity={idx === 0 ? 0.24 : 0.14} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
            </linearGradient>
          ))}
        </defs>

        {showGrid &&
          [0.25, 0.5, 0.75].map((pct) => {
            const y = padTop + plotHeight * pct;
            return (
              <line
                key={pct}
                x1={0}
                y1={y}
                x2={width}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
            );
          })}

        {series.map((s, idx) => {
          if (s.values.length === 0) return null;
          return (
            <g key={s.label}>
              {styleVariant === "area" && (
                <path
                  d={buildAreaPath(s.values)}
                  fill={`url(#grad-${uid}-${idx})`}
                />
              )}
              <path
                d={buildLinePath(s.values)}
                fill="none"
                stroke={s.color}
                strokeWidth={1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}

        {activeIdx !== null && (
          <line
            x1={xForIndex(activeIdx, primaryLen)}
            y1={padTop}
            x2={xForIndex(activeIdx, primaryLen)}
            y2={height - padBottom}
            stroke="var(--text-muted)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {activeIdx !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 rounded px-2 py-1 text-[11px] shadow-md surface-elevated"
          style={{
            left:
              activeIdx > count * 0.6
                ? undefined
                : `${Math.min(72, (activeIdx / Math.max(1, primaryLen - 1)) * 100)}%`,
            right:
              activeIdx > count * 0.6
                ? `${Math.max(4, 100 - (activeIdx / Math.max(1, primaryLen - 1)) * 100)}%`
                : undefined,
          }}
        >
          {timestamps[activeIdx] !== undefined && (
            <div className="font-mono-num text-[10px] text-[var(--text-muted)] mb-0.5">
              {formatTimeShort(timestamps[activeIdx])}
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            {series.map((s) => (
              <div key={s.label} className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ backgroundColor: s.color }}
                />
                <span className="text-[var(--text-secondary)]">{s.label}:</span>
                <span className="font-mono-num font-medium text-[var(--text-primary)]">
                  {formatValue(s.values[activeIdx] ?? 0)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
