import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useI18n } from "@/i18n";
import { formatCurrency, formatTokens } from "@/lib/format";
import {
  sampleCostCurve,
  type CostOptions,
  type NormalizedModel,
} from "@/pricing/pricing";

export function CostCurve({
  model,
  options,
  currentContextK,
  currentCost,
}: {
  model: NormalizedModel;
  options: CostOptions;
  currentContextK: number;
  currentCost: number;
}) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(680);
  const [hover, setHover] = useState<{ contextK: number; cost: number } | null>(null);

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
    setHover(null);
  }, [
    model.key,
    options.displayCurrency,
    options.contextK,
    options.hitRatePct,
    options.outPerTurnK,
    options.mode,
    options.timeTierId,
  ]);

  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : null;
  if (!maxContextK || maxContextK <= 0) {
    return <p className="text-sm text-muted-foreground">{t("calc.noMaxCurve")}</p>;
  }

  const points = sampleCostCurve(model, options, 96);
  if (points.length === 0) return null;

  const maxK = maxContextK;
  const width = chartWidth;
  const height = 240;
  const pad = width < 420 ? { left: 66, right: 12, top: 18, bottom: 38 } : { left: 76, right: 18, top: 18, bottom: 40 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxY = Math.max(1e-12, ...points.map((point) => point.y), currentCost) * 1.12;
  const x = (value: number) => pad.left + (Math.min(maxContextK, Math.max(0, value)) / maxContextK) * plotW;
  const y = (value: number) => pad.top + plotH - (value / maxY) * plotH;
  const path = points
    .map((point, index) => (index === 0 ? "M" : "L") + x(point.x).toFixed(2) + "," + y(point.y).toFixed(2))
    .join(" ");

  const thresholds = new Set<number>();
  for (const tier of model.tiers || []) thresholds.add(tier.minContextTokens / 1000);
  if (model.multiplier?.enabled) thresholds.add(model.multiplier.thresholdTokens / 1000);

  const currency = options.displayCurrency || "USD";

  function costAt(contextK: number): number {
    let before = points[0];
    let after = points[points.length - 1];
    for (let index = 0; index < points.length - 1; index += 1) {
      if (contextK >= points[index].x && contextK <= points[index + 1].x) {
        before = points[index];
        after = points[index + 1];
        break;
      }
    }
    const span = after.x - before.x;
    const ratio = span > 0 ? (contextK - before.x) / span : 0;
    return before.y + (after.y - before.y) * ratio;
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.pointerType && event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, svgX));
    const contextK = ((clampedX - pad.left) / plotW) * maxK;
    setHover({ contextK, cost: costAt(contextK) });
  }

  return (
    <div ref={containerRef} className="w-full min-w-0">
      <svg
        className="cost-chart block w-full"
        style={{ height }}
        viewBox={"0 0 " + width + " " + height}
        role="img"
        aria-label={
          "Single-step cost curve from 0 to " +
          formatTokens(maxContextK * 1000) +
          " context tokens in " +
          currency
        }
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHover(null)}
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
          if (threshold <= 0 || threshold > maxContextK) return null;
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
        <path className="cost-line" d={path} />
        <circle
          className="cost-point"
          cx={x(Math.min(maxContextK, Math.max(0, currentContextK)))}
          cy={y(currentCost)}
          r={5}
        />
        {hover ? (
          <g aria-hidden="true">
            <line
              className="hover-line"
              x1={x(hover.contextK)}
              y1={pad.top}
              x2={x(hover.contextK)}
              y2={pad.top + plotH}
            />
            <circle className="hover-point" cx={x(hover.contextK)} cy={y(hover.cost)} r={4} />
            {(() => {
              const label =
                formatTokens(hover.contextK * 1000) + " · " + formatCurrency(hover.cost, currency);
              const boxW = Math.min(width - 8, Math.max(96, label.length * 6.1 + 14));
              const boxX = Math.max(4, Math.min(width - boxW - 4, x(hover.contextK) - boxW / 2));
              const boxY = Math.max(4, y(hover.cost) - 32);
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
            })()}
          </g>
        ) : null}
        {[0, 0.5, 1].map((fraction) => (
          <text
            key={fraction}
            x={x(maxContextK * fraction)}
            y={height - 14}
            textAnchor="middle"
          >
            {formatTokens(maxContextK * fraction * 1000)}
          </text>
        ))}
        <text x={width / 2} y={height - 1} textAnchor="middle">
          context tokens
        </text>
      </svg>
    </div>
  );
}
