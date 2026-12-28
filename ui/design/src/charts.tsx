/**
 * Small charts for rates over time, drawn as plain SVG (no chart library).
 * The look follows the platform's data-visualization rules: thin 2px lines,
 * one axis (0 to 100%), a recessive grid, a legend for two or more series
 * with their names at the line ends, colors in a fixed order (blue, then
 * orange; their own steps in dark mode), the text in the text colors, a
 * native tooltip on every point and a table view beside it.
 */
import type { ReactNode } from "react";

/** One series: its name and a value (0 to 1) per period, null where there's none. */
export type TrendSeries = {
  name: string;
  values: readonly (number | null)[];
};

/** Where a series' points sit, in the plot's coordinates (0 to 1 is the y range). */
export function plotPoints(
  values: readonly (number | null)[],
  width: number,
  height: number,
): ({ x: number; y: number } | null)[] {
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values.map((value, index) =>
    value === null
      ? null
      : {
          x: values.length > 1 ? index * step : width / 2,
          y: height - Math.min(Math.max(value, 0), 1) * height,
        },
  );
}

/** An SVG path through the points, broken where a value is missing. */
export function linePath(
  points: readonly ({ x: number; y: number } | null)[],
): string {
  let path = "";
  let drawing = false;
  for (const point of points) {
    if (!point) {
      drawing = false;
      continue;
    }
    path += `${drawing ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    drawing = true;
  }
  return path;
}

// Categorical slots 1 and 2, light and dark.
const SERIES_STROKE = [
  "stroke-[#257de0] dark:stroke-[#338ced]",
  "stroke-[#f47230] dark:stroke-[#e76624]",
];
const SERIES_FILL = [
  "fill-[#257de0] dark:fill-[#338ced]",
  "fill-[#f47230] dark:fill-[#e76624]",
];
const SURFACE_STROKE = "stroke-white dark:stroke-zinc-950";

const percent = (value: number | null) =>
  value === null ? "–" : `${Math.round(value * 100)}%`;

/**
 * Rates per period on one 0–100% axis: at most two series. `faint` periods
 * (too few to read much into) are shaded; `markers` put a labelled line at a
 * period (e.g. where a version was published). `detail` describes a
 * period's point in its tooltip and table row.
 */
export function TrendChart({
  label,
  periods,
  series,
  faint = [],
  markers = [],
  detail,
}: {
  label: string;
  periods: readonly string[];
  series: readonly TrendSeries[];
  faint?: readonly boolean[];
  markers?: readonly { index: number; label: string }[];
  detail?: (seriesIndex: number, periodIndex: number) => string;
}) {
  const shown = series.slice(0, 2);
  const width = 640;
  const height = 180;
  const left = 40;
  const right = 120;
  const top = 24;
  const bottom = 24;
  const plotWidth = width - left - right;
  const step = periods.length > 1 ? plotWidth / (periods.length - 1) : 0;
  const describe = (seriesIndex: number, periodIndex: number) =>
    `${shown[seriesIndex]!.name}, ${periods[periodIndex]}: ${percent(
      shown[seriesIndex]!.values[periodIndex] ?? null,
    )}${detail ? ` (${detail(seriesIndex, periodIndex)})` : ""}`;

  return (
    <figure className="space-y-2">
      {shown.length > 1 ? (
        <ul className="flex flex-wrap gap-4 text-xs text-zinc-600 dark:text-zinc-400">
          {shown.map((entry, index) => (
            <li key={entry.name} className="flex items-center gap-1.5">
              <svg width="16" height="8" aria-hidden="true">
                <line
                  x1="0"
                  y1="4"
                  x2="16"
                  y2="4"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className={SERIES_STROKE[index]}
                />
              </svg>
              {entry.name}
            </li>
          ))}
        </ul>
      ) : null}
      <svg
        viewBox={`0 0 ${width} ${height + top + bottom}`}
        className="w-full max-w-3xl"
        role="img"
        aria-label={label}
      >
        <g transform={`translate(${left} ${top})`}>
          {faint.map((isFaint, index) =>
            isFaint ? (
              <rect
                key={`faint-${index}`}
                x={Math.max(index * step - step / 2, 0)}
                y={0}
                width={
                  periods.length > 1
                    ? Math.min(index * step + step / 2, plotWidth) -
                      Math.max(index * step - step / 2, 0)
                    : plotWidth
                }
                height={height}
                className="fill-zinc-100 dark:fill-zinc-900"
              />
            ) : null,
          )}
          {[0, 0.5, 1].map((tick) => (
            <g key={tick}>
              <line
                x1={0}
                x2={plotWidth}
                y1={height - tick * height}
                y2={height - tick * height}
                strokeWidth="1"
                className="stroke-zinc-200 dark:stroke-zinc-800"
              />
              <text
                x={-8}
                y={height - tick * height}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-zinc-500 text-[11px]"
              >
                {percent(tick)}
              </text>
            </g>
          ))}
          {markers.map((marker) => (
            <g key={`${marker.index}-${marker.label}`}>
              <line
                x1={marker.index * step}
                x2={marker.index * step}
                y1={-6}
                y2={height}
                strokeWidth="1"
                strokeDasharray="3 3"
                className="stroke-zinc-400 dark:stroke-zinc-600"
              />
              <text
                x={marker.index * step + 4}
                y={-10}
                className="fill-zinc-600 text-[11px] dark:fill-zinc-400"
              >
                {marker.label}
              </text>
            </g>
          ))}
          {shown.map((entry, seriesIndex) => {
            const points = plotPoints(entry.values, plotWidth, height);
            const last = [...points].reverse().find((point) => point);
            return (
              <g key={entry.name}>
                <path
                  d={linePath(points)}
                  fill="none"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className={SERIES_STROKE[seriesIndex]}
                />
                {points.map((point, periodIndex) =>
                  point ? (
                    <g key={periodIndex}>
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r={4}
                        strokeWidth="2"
                        className={`${SERIES_FILL[seriesIndex]} ${SURFACE_STROKE}`}
                      />
                      {/* A hit target bigger than the mark, for the tooltip. */}
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r={10}
                        fill="transparent"
                      >
                        <title>{describe(seriesIndex, periodIndex)}</title>
                      </circle>
                    </g>
                  ) : null,
                )}
                {last && shown.length > 1 ? (
                  <text
                    x={plotWidth + 10}
                    y={last.y + (seriesIndex === 0 ? -6 : 10)}
                    dominantBaseline="middle"
                    className="fill-zinc-700 text-[11px] dark:fill-zinc-300"
                  >
                    {entry.name}
                  </text>
                ) : null}
              </g>
            );
          })}
          {periods.map((period, index) =>
            index === 0 ||
            index === periods.length - 1 ||
            (periods.length > 6 &&
              index % Math.ceil(periods.length / 6) === 0 &&
              index < periods.length - 2) ? (
              <text
                key={period}
                x={index * step}
                y={height + 16}
                textAnchor="middle"
                className="fill-zinc-500 text-[11px]"
              >
                {period}
              </text>
            ) : null,
          )}
        </g>
      </svg>
      <details className="text-sm">
        <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">
          Table
        </summary>
        <ChartTable
          head={["Period", ...shown.map((entry) => entry.name)]}
          rows={periods.map((period, periodIndex) => [
            period,
            ...shown.map((_, seriesIndex) =>
              detail
                ? `${percent(shown[seriesIndex]!.values[periodIndex] ?? null)} (${detail(seriesIndex, periodIndex)})`
                : percent(shown[seriesIndex]!.values[periodIndex] ?? null),
            ),
          ])}
        />
      </details>
    </figure>
  );
}

function ChartTable({
  head,
  rows,
}: {
  head: readonly string[];
  rows: readonly (readonly ReactNode[])[];
}) {
  return (
    <table className="mt-2 text-left">
      <thead className="text-zinc-600 dark:text-zinc-400">
        <tr>
          {head.map((cell, index) => (
            <th key={index} className="pr-6 font-normal">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, index) => (
              <td key={index} className="pr-6 tabular-nums">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A rate's trend in a row: a 2px line in the de-emphasis gray, the latest
 * point in the accent blue, labelled for screen readers and in its tooltip.
 */
export function Sparkline({
  label,
  values,
}: {
  label: string;
  values: readonly (number | null)[];
}) {
  const width = 96;
  const height = 24;
  const points = plotPoints(values, width - 8, height - 8).map((point) =>
    point ? { x: point.x + 4, y: point.y + 4 } : null,
  );
  const lastIndex = points.findLastIndex((point) => point);
  const last = lastIndex >= 0 ? points[lastIndex] : null;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
    >
      <title>{label}</title>
      <path
        d={linePath(points)}
        fill="none"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        className="stroke-zinc-400 dark:stroke-zinc-500"
      />
      {last ? (
        <circle
          cx={last.x}
          cy={last.y}
          r={3}
          className="fill-[#257de0] dark:fill-[#338ced]"
        />
      ) : null}
    </svg>
  );
}
