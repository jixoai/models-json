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
  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : null;
  if (!maxContextK || maxContextK <= 0) {
    return <p className="text-sm text-muted-foreground">{t("calc.noMaxCurve")}</p>;
  }

  const points = sampleCostCurve(model, options, 96);
  if (points.length === 0) return null;

  const width = 680;
  const height = 240;
  const pad = { left: 76, right: 18, top: 18, bottom: 40 };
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

  return (
    <svg
      className="cost-chart"
      viewBox={"0 0 " + width + " " + height}
      role="img"
      aria-label={
        "Single-turn cost curve from 0 to " +
        formatTokens(maxContextK * 1000) +
        " context tokens in " +
        currency
      }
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
  );
}
