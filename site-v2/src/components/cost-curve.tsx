import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ModelIdentity } from "@/components/model-identity";
import { useI18n } from "@/i18n";
import { formatCurrency, formatTokens } from "@/lib/format";
import {
  calcModelCost,
  calcSessionCost,
  sampleCostCurve,
  sampleSessionCurve,
  type CostOptions,
  type CurveMetric,
  type NormalizedModel,
} from "@/pricing/pricing";

export interface CostCurveSeries {
  /** Unique series key; one model can contribute several time-tier curves. */
  id?: string;
  model: NormalizedModel;
  label: string;
  /** Localized time-of-day tier label when the curve is a specific tier. */
  tierLabel?: string;
  options: CostOptions;
  color: string;
  active?: boolean;
  dashed?: boolean;
  metric?: CurveMetric;
}

interface PreparedSeries extends CostCurveSeries {
  maxK: number | null;
  points: ReturnType<typeof sampleCostCurve>;
}

function truncateLabel(label: string, maxUnits: number): string {
  let units = 0;
  let out = "";
  for (const char of label) {
    const width = char.codePointAt(0)! > 255 ? 2 : 1;
    if (units + width > maxUnits - 1) return out.trimEnd() + "…";
    units += width;
    out += char;
  }
  return out;
}

export function CostCurve({
  model,
  options,
  metric: metricProp,
  currentContextK,
  currentCost,
  series,
}: {
  model: NormalizedModel;
  options: CostOptions;
  metric?: CurveMetric;
  currentContextK: number;
  currentCost: number;
  series?: CostCurveSeries[];
}) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(680);
  const [hoverContextK, setHoverContextK] = useState<number | null>(null);

  const seriesList = useMemo<CostCurveSeries[]>(
    () =>
      series && series.length > 0
        ? series
        : [{ model, label: model.displayName, options, color: "var(--brand)", active: true }],
    [series, model, options],
  );
  const metric: CurveMetric = metricProp ?? seriesList[0]?.metric ?? "step";
  const prepared = useMemo<PreparedSeries[]>(
    () =>
      seriesList.map((entry) => {
        const maxK = entry.model.maxContextTokens ? entry.model.maxContextTokens / 1000 : null;
        const curveMetric = entry.metric ?? metric;
        const points =
          maxK && maxK > 0
            ? curveMetric === "session"
              ? sampleSessionCurve(entry.model, entry.options, 64)
              : sampleCostCurve(entry.model, entry.options, 96)
            : [];
        return { ...entry, metric: curveMetric, maxK, points };
      }),
    [seriesList, metric],
  );
  const activeSeries = prepared.find((entry) => entry.active) ?? prepared[0];
  const legendGroups: Array<{ model: NormalizedModel; entries: PreparedSeries[] }> = [];
  for (const entry of prepared) {
    let group = legendGroups.find((item) => item.model.key === entry.model.key);
    if (!group) {
      group = { model: entry.model, entries: [] };
      legendGroups.push(group);
    }
    group.entries.push(entry);
  }

  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const updateWidth = () => {
      const next = Math.round(element.getBoundingClientRect().width);
      if (next > 0) setChartWidth(Math.max(280, Math.min(1100, next)));
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setHoverContextK(null);
  }, [seriesList]);

  if (!activeSeries || !activeSeries.maxK || activeSeries.maxK <= 0) {
    return <p className="text-sm text-muted-foreground">{t("calc.noMaxCurve")}</p>;
  }
  if (activeSeries.points.length === 0) return null;

  const width = chartWidth;
  const height = 240;
  const pad =
    width < 420
      ? { left: 66, right: 12, top: 18, bottom: 38 }
      : { left: 76, right: 18, top: 18, bottom: 40 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const xMaxK = Math.max(activeSeries.maxK, ...prepared.map((entry) => entry.maxK ?? 0));
  const currency = options.displayCurrency || "USD";

  function costAt(entry: PreparedSeries, contextK: number): number | null {
    if (entry.maxK === null || contextK > entry.maxK + 1e-9) return null;
    return entry.metric === "session"
      ? calcSessionCost(entry.model, { ...entry.options, steps: undefined, contextK }).totalCost
      : calcModelCost(entry.model, { ...entry.options, contextK }).metrics.totalCost;
  }

  const currentMarkers = prepared
    .map((entry) => {
      if (entry.active) return { entry, cost: currentCost };
      if (entry.maxK === null || currentContextK > entry.maxK + 1e-9) return null;
      const cost = costAt(entry, currentContextK);
      return cost === null ? null : { entry, cost };
    })
    .filter((marker): marker is { entry: PreparedSeries; cost: number } => marker !== null);

  const maxY =
    Math.max(
      1e-12,
      ...prepared.flatMap((entry) => entry.points.map((point) => point.y)),
      ...currentMarkers.map((marker) => marker.cost),
      currentCost,
    ) * 1.12;
  const x = (value: number) =>
    pad.left + (Math.min(xMaxK, Math.max(0, value)) / xMaxK) * plotW;
  const y = (value: number) => pad.top + plotH - (value / maxY) * plotH;

  const thresholds = new Set<number>();
  for (const tier of activeSeries.model.tiers || []) thresholds.add(tier.minContextTokens / 1000);
  if (activeSeries.model.multiplier?.enabled) {
    thresholds.add(activeSeries.model.multiplier.thresholdTokens / 1000);
  }

  const drawOrder = [...prepared].sort((a, b) => {
    const rank = (entry: PreparedSeries) => (entry.active ? 2 : entry.dashed ? 0 : 1);
    return rank(a) - rank(b);
  });
  const hoverRows =
    hoverContextK === null
      ? []
      : prepared.map((entry) => ({ entry, cost: costAt(entry, hoverContextK) }));

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.pointerType && event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, svgX));
    setHoverContextK(((clampedX - pad.left) / plotW) * xMaxK);
  }

  const metricLabel = metric === "session" ? "Cumulative session cost" : "Single-step cost";
  const ariaLabel =
    prepared.length > 1
      ? metricLabel +
        " curves for " +
        prepared
          .map((entry) => entry.label + (entry.tierLabel ? " (" + entry.tierLabel + ")" : ""))
          .join(", ") +
        " from 0 to " +
        formatTokens(xMaxK * 1000) +
        " context tokens in " +
        currency
      : metricLabel +
        " curve from 0 to " +
        formatTokens(xMaxK * 1000) +
        " context tokens in " +
        currency;

  return (
    <div ref={containerRef} className="w-full min-w-0">
      {prepared.length > 1 ? (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 text-[0.68rem]">
          {legendGroups.map((group) => (
            <span key={group.model.key} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
              {!group.entries.some((entry) => entry.tierLabel) && group.entries[0] ? (
                <span
                  className="h-1 w-4 shrink-0 rounded-full"
                  style={{ backgroundColor: group.entries[0].color }}
                  aria-hidden="true"
                />
              ) : null}
              <ModelIdentity
                model={group.model}
                size={16}
                className="min-w-0"
                nameClassName={
                  group.entries.some((entry) => entry.active) ? "font-medium" : "text-muted-foreground"
                }
              />
              {group.entries.some((entry) => entry.tierLabel) ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {group.entries.map((entry, index) => (
                    <span
                      key={entry.id ?? entry.model.key + "-" + index}
                      className="inline-flex items-center gap-1"
                    >
                      <svg width="16" height="8" aria-hidden="true" className="shrink-0">
                        <line
                          x1="0"
                          y1="4"
                          x2="16"
                          y2="4"
                          stroke={entry.color}
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeDasharray={entry.dashed ? "4 3" : undefined}
                        />
                      </svg>
                      <span className={entry.active ? "font-medium text-foreground" : "text-muted-foreground"}>
                        {entry.tierLabel}
                      </span>
                    </span>
                  ))}
                </span>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
      <svg
        className="cost-chart block w-full"
        style={{ height }}
        viewBox={"0 0 " + width + " " + height}
        role="img"
        aria-label={ariaLabel}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverContextK(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const value = maxY * fraction;
          const lineY = y(value);
          return (
            <g key={fraction}>
              <line className="grid-line" x1={pad.left} y1={lineY} x2={width - pad.right} y2={lineY} />
              <text x={pad.left - 10} y={lineY + 4} textAnchor="end">
                {formatCurrency(value, currency)}
              </text>
            </g>
          );
        })}
        {[...thresholds].map((threshold) => {
          if (threshold <= 0 || threshold > xMaxK) return null;
          const lineX = x(threshold);
          return (
            <line
              key={threshold}
              className="threshold-line"
              x1={lineX}
              y1={pad.top}
              x2={lineX}
              y2={pad.top + plotH}
            />
          );
        })}
        {drawOrder.map((entry) => {
          if (entry.points.length === 0) return null;
          const d = entry.points
            .map(
              (point, index) =>
                (index === 0 ? "M" : "L") + x(point.x).toFixed(2) + "," + y(point.y).toFixed(2),
            )
            .join(" ");
          const seriesIndex = seriesList.indexOf(entry);
          return (
            <path
              key={"curve-" + (entry.id ?? entry.model.key) + "-" + seriesIndex}
              className="cost-line"
              data-series-index={seriesIndex}
              data-dashed={entry.dashed ? "true" : "false"}
              data-tier-id={
                entry.tierLabel
                  ? entry.options.timeTierId ?? undefined
                  : undefined
              }
              d={d}
              style={{
                stroke: entry.color,
                ...(entry.dashed ? { strokeDasharray: "6 4", strokeWidth: 2, opacity: 0.78 } : {}),
              }}
            />
          );
        })}
        {currentMarkers.map((marker, index) => {
          const size = marker.entry.active ? 9 : 7;
          return (
            <rect
              key={"current-" + (marker.entry.id ?? marker.entry.model.key) + "-" + index}
              className="cost-point"
              x={x(currentContextK) - size / 2}
              y={y(marker.cost) - size / 2}
              width={size}
              height={size}
              style={{ fill: marker.entry.color, opacity: marker.entry.dashed ? 0.72 : 1 }}
            />
          );
        })}
        {hoverContextK !== null ? (
          <g aria-hidden="true">
            <line
              className="hover-line"
              x1={x(hoverContextK)}
              y1={pad.top}
              x2={x(hoverContextK)}
              y2={pad.top + plotH}
            />
            {hoverRows.map(({ entry, cost }, index) => {
              if (cost === null) return null;
              const size = entry.active ? 9 : 7;
              return (
                <rect
                  key={"hover-" + (entry.id ?? entry.model.key) + "-" + index}
                  className="hover-point"
                  x={x(hoverContextK) - size / 2}
                  y={y(cost) - size / 2}
                  width={size}
                  height={size}
                  style={{ fill: entry.color, opacity: entry.dashed ? 0.72 : 1 }}
                />
              );
            })}
            {prepared.length === 1 ? (
              (() => {
                const row = hoverRows[0];
                if (!row || row.cost === null) return null;
                const label =
                  formatTokens(hoverContextK * 1000) + ", " + formatCurrency(row.cost, currency);
                const boxW = Math.min(width - 8, Math.max(96, label.length * 6.1 + 14));
                const boxX = Math.max(4, Math.min(width - boxW - 4, x(hoverContextK) - boxW / 2));
                const boxY = Math.max(4, y(row.cost) - 32);
                return (
                  <g>
                    <rect
                      x={boxX}
                      y={boxY}
                      width={boxW}
                      height={20}
                      rx={5}
                      fill="var(--popover)"
                      stroke="var(--border)"
                    />
                    <text
                      x={boxX + boxW / 2}
                      y={boxY + 13.5}
                      textAnchor="middle"
                      style={{ fill: "var(--foreground)", fontSize: 10 }}
                    >
                      {label}
                    </text>
                  </g>
                );
              })()
            ) : (
              (() => {
                const boxW = Math.min(width - 8, 224);
                const boxH = 20 + hoverRows.length * 14 + 5;
                const hx = x(hoverContextK);
                const rightX = hx + 12;
                const boxX =
                  rightX + boxW <= width - 4
                    ? rightX
                    : Math.max(4, Math.min(width - boxW - 4, hx - boxW - 12));
                const boxY = pad.top + 2;
                return (
                  <g>
                    <rect
                      x={boxX}
                      y={boxY}
                      width={boxW}
                      height={boxH}
                      rx={6}
                      fill="var(--popover)"
                      stroke="var(--border)"
                    />
                    <text
                      x={boxX + 8}
                      y={boxY + 13}
                      style={{ fill: "var(--muted-foreground)", fontSize: 9.5, fontWeight: 600 }}
                    >
                      {formatTokens(hoverContextK * 1000) + " " + t("model.tokensUnit")}
                    </text>
                    {hoverRows.map((row, index) => {
                      const rowY = boxY + 24 + index * 14;
                      return (
                        <g key={(row.entry.id ?? row.entry.model.key) + "-" + index}>
                          <rect x={boxX + 9} y={rowY - 6} width={6} height={6} style={{ fill: row.entry.color }} />
                          <text
                            x={boxX + 19}
                            y={rowY}
                            style={{ fill: "var(--foreground)", fontSize: 9.5 }}
                          >
                            {truncateLabel(
                              row.entry.label + (row.entry.tierLabel ? ", " + row.entry.tierLabel : ""),
                              24,
                            )}
                          </text>
                          <text
                            x={boxX + boxW - 8}
                            y={rowY}
                            textAnchor="end"
                            className="price-figure"
                            style={{
                              fill: row.cost === null ? "var(--muted-foreground)" : "var(--foreground)",
                              fontSize: 9.5,
                            }}
                          >
                            {row.cost === null ? "—" : formatCurrency(row.cost, currency)}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()
            )}
          </g>
        ) : null}
        {[0, 0.5, 1].map((fraction) => (
          <text
            key={fraction}
            x={x(xMaxK * fraction)}
            y={height - 14}
            textAnchor="middle"
          >
            {formatTokens(xMaxK * fraction * 1000)}
          </text>
        ))}
        <text x={width / 2} y={height - 1} textAnchor="middle">
          context tokens
        </text>
      </svg>
    </div>
  );
}
