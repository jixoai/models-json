import { RotateCcwIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n";
import { currencyLabel, formatCurrency, formatTokens, percent } from "@/lib/format";
import { ChartZoomControls } from "@/components/chart-zoom-controls";
import { FxRateInput } from "@/components/fx-rate-input";
import {
  calcModelCost,
  calcSessionCost,
  DISPLAY_CURRENCIES,
  FX_RATES,
  fxPairFor,
  overrideRate,
  RATES_DATE,
  rateBetween,
  type CostOptions,
  type CurveMetric,
  type ModelCost,
  type NormalizedModel,
  type PricingMode,
} from "@/pricing/pricing";
import { Button } from "@/components/ui/button";
import { sampleCurveRange } from "@/lib/curve-range";
import { useChartViewport, visibleYRange } from "@/lib/chart-viewport";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Translate = (key: string, params?: Record<string, string | number>) => string;

const CHART_W = 720;
const CHART_H = 300;
const PAD = { left: 74, right: 18, top: 20, bottom: 42 };
const PLOT_W = CHART_W - PAD.left - PAD.right;
const PLOT_H = CHART_H - PAD.top - PAD.bottom;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function parseDraft(value: string, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function roundDraft(value: number) {
  return String(Math.round(value * 10) / 10);
}

function timeTierLabel(model: NormalizedModel, id: string, t: Translate) {
  const tier = (model.timeTiers ?? []).find((entry) => entry.id === id);
  if (!tier) return id;
  return (
    (tier.id === "off-peak" ? t("model.offPeak") : tier.id === "peak" ? t("model.peak") : tier.id) +
    (tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
    (tier.default ? " " + t("model.defaultSuffix") : "")
  );
}

function defaultTimeTierId(model: NormalizedModel) {
  const tiers = model.timeTiers ?? [];
  return (tiers.find((tier) => tier.default) ?? tiers[0])?.id ?? "";
}

function modeOptionsFor(model: NormalizedModel, t: Translate): Array<{ value: PricingMode; label: string }> {
  const options: Array<{ value: PricingMode; label: string }> = [
    { value: "auto", label: t("calc.modeAuto") },
  ];
  if (model.tiers.length) options.push({ value: "tiers", label: t("calc.modeTiers") });
  if (model.multiplier.enabled) options.push({ value: "multiplier", label: t("calc.modeMultiplier") });
  options.push({ value: "base", label: t("calc.modeBase") });
  return options;
}

function appliedTierLabel(result: ModelCost, t: Translate) {
  const tier = result.prices.appliedTier;
  const timeTier = result.prices.appliedTimeTier;
  const timeLabel = timeTier
    ? (timeTier.id === "off-peak" ? t("model.offPeak") : timeTier.id === "peak" ? t("model.peak") : timeTier.id) +
      (timeTier.multiplier && timeTier.multiplier !== 1 ? " ×" + timeTier.multiplier : "")
    : "";
  if (!tier) return timeLabel || t("model.baseline");
  const baseLabel =
    tier.kind === "catalog-tier"
      ? t("model.atLeastTokens", { tokens: formatTokens(tier.minContextTokens) }) + " " + t("model.tier")
      : "×" + tier.inputMultiplier + " / ×" + tier.outputMultiplier;
  return timeLabel ? timeLabel + ", " + baseLabel : baseLabel;
}

function CurveTooltip({
  leftPct,
  topPct,
  below,
  contextK,
  cost,
  extra,
  currency,
  t,
}: {
  leftPct: number;
  topPct: number;
  below: boolean;
  contextK: number;
  cost: number;
  extra?: Array<{ label: string; cost: number; dashed?: boolean }>;
  currency: string;
  t: Translate;
}) {
  return (
    <div
      className={
        "pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-border/80 bg-popover/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur transition-opacity " +
        (below ? "translate-y-2" : "-translate-y-[calc(100%+10px)]")
      }
      style={{ left: leftPct + "%", top: topPct + "%" }}
    >
      <p className="price-figure font-semibold text-foreground">{formatCurrency(cost, currency)}</p>
      <p className="mt-0.5 whitespace-nowrap text-muted-foreground">
        {t("model.curvePointContext", { tokens: formatTokens(contextK * 1000) })}
      </p>
      {extra && extra.length > 0 ? (
        <div className="mt-1 space-y-0.5 border-t border-border/60 pt-1 text-[0.7rem] text-muted-foreground">
          {extra.map((row) => (
            <p key={row.label} className="flex items-center justify-between gap-3 whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5">
                <svg width="14" height="8" aria-hidden="true" className="shrink-0">
                  <line
                    x1="0"
                    y1="4"
                    x2="14"
                    y2="4"
                    stroke="var(--brand)"
                    strokeWidth="2"
                    strokeDasharray={row.dashed ? "4 3" : undefined}
                  />
                </svg>
                {row.label}
              </span>
              <span className="price-figure">{formatCurrency(row.cost, currency)}</span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PriceExplorer({ model }: { model: NormalizedModel }) {
  const { t } = useI18n();
  const maxContextK = model.maxContextTokens && model.maxContextTokens > 0 ? model.maxContextTokens / 1000 : null;
  const initialContextK = useMemo(() => {
    if (!maxContextK) return Math.max(0, model.defaultContextK ?? 0);
    if (typeof model.defaultContextK === "number" && model.defaultContextK >= 0) {
      return Math.min(maxContextK, model.defaultContextK);
    }
    return Math.min(maxContextK, maxContextK >= 32 ? 32 : Math.max(1, maxContextK / 2));
  }, [maxContextK, model.defaultContextK]);

  const defaultHitRatePct =
    typeof model.avgCacheHitRatePct === "number" && Number.isFinite(model.avgCacheHitRatePct)
      ? clamp(model.avgCacheHitRatePct, 0, 100)
      : 98;
  const [contextDraft, setContextDraft] = useState(() => roundDraft(initialContextK));
  const [hitRateDraft, setHitRateDraft] = useState(() => String(Number(defaultHitRatePct.toFixed(1))));
  const [outputDraft, setOutputDraft] = useState("4");
  const [outputUnit, setOutputUnit] = useState<"k" | "steps">("k");
  const [displayCurrency, setDisplayCurrency] = useState<string>(() =>
    (DISPLAY_CURRENCIES as readonly string[]).includes(model.currency) ? model.currency : "USD",
  );
  const [mode, setMode] = useState<PricingMode>("auto");
  const [timeTierId, setTimeTierId] = useState(() => defaultTimeTierId(model));
  const [metric, setMetric] = useState<CurveMetric>("session");
  const [customFx, setCustomFx] = useState("");
  const [hoverContextK, setHoverContextK] = useState<number | null>(null);
  const chartViewport = useChartViewport({
    domainMax: maxContextK ?? 1,
    resetKey: model.key + "|" + metric + "|" + timeTierId + "|" + displayCurrency,
    geometry: { width: CHART_W, padLeft: PAD.left, plotW: PLOT_W },
    onHover: setHoverContextK,
    onTap: (contextK) => setContextDraft(roundDraft(contextK)),
  });

  const safeContextK = maxContextK
    ? clamp(parseDraft(contextDraft, 0), 0, maxContextK)
    : Math.max(0, parseDraft(contextDraft, 0));
  const hitRatePct = clamp(parseDraft(hitRateDraft, defaultHitRatePct), 0, 100);
  const outPerTurnK = Math.max(0, parseDraft(outputDraft, 4));
  const stepsPerM = outPerTurnK > 0 ? 1000 / outPerTurnK : 0;
  const stepsPerMDraft = outPerTurnK > 0 ? String(Number(stepsPerM.toPrecision(6))) : "0";

  const fxPair = fxPairFor(model.currency || "USD", displayCurrency);
  const fxSnapshotRate = rateBetween(fxPair.from, fxPair.to, FX_RATES);
  const parsedCustomFx = Number(customFx);
  const fxRates = useMemo(
    () =>
      customFx.trim() !== "" && Number.isFinite(parsedCustomFx) && parsedCustomFx > 0
        ? overrideRate(FX_RATES, fxPair.from, fxPair.to, parsedCustomFx)
        : FX_RATES,
    [customFx, parsedCustomFx, fxPair.from, fxPair.to],
  );

  const options: CostOptions = useMemo(
    () => ({
      contextK: safeContextK,
      hitRatePct,
      outPerTurnK,
      displayCurrency,
      rates: fxRates,
      mode,
      timeTierId: timeTierId || undefined,
    }),
    [safeContextK, hitRatePct, outPerTurnK, displayCurrency, fxRates, mode, timeTierId],
  );

  const result = useMemo(() => calcModelCost(model, options), [model, options]);
  const session = useMemo(() => calcSessionCost(model, options), [model, options]);
  const curveOptions: CostOptions = useMemo(
    () => ({
      hitRatePct,
      outPerTurnK,
      displayCurrency,
      rates: fxRates,
      mode,
      timeTierId: timeTierId || undefined,
    }),
    [hitRatePct, outPerTurnK, displayCurrency, fxRates, mode, timeTierId],
  );
  const modeOptions = modeOptionsFor(model, t);
  const timeTiers = model.timeTiers ?? [];
  const timeTierOptions = timeTiers.map((tier) => ({
    value: tier.id,
    label: timeTierLabel(model, tier.id, t),
  }));
  const currencyOptions = DISPLAY_CURRENCIES.map((currency) => ({
    value: currency,
    label: currencyLabel(currency),
  }));
  const reservedTimeTier = timeTierOptions.some((option) => option.value === timeTierId)
    ? timeTierId
    : defaultTimeTierId(model);
  const tierCurveSpecs = useMemo(
    () =>
      timeTiers.length > 1
        ? timeTiers.map((tier) => ({
            id: tier.id,
            label: timeTierLabel(model, tier.id, t),
            options: { ...curveOptions, timeTierId: tier.id },
          }))
        : [
            {
              id: reservedTimeTier || "",
              label: "",
              options: curveOptions,
            },
          ],
    [model, curveOptions, timeTiers, reservedTimeTier, t],
  );

  const thresholdSet = useMemo(() => {
    const thresholds = new Set<number>();
    if (!maxContextK) return thresholds;
    for (const tier of model.tiers) thresholds.add(tier.minContextTokens / 1000);
    if (model.multiplier.enabled) thresholds.add(model.multiplier.thresholdTokens / 1000);
    return new Set([...thresholds].filter((value) => value > 0 && value <= maxContextK));
  }, [model, maxContextK]);

  const activeCostValue = metric === "session" ? session.totalCost : result.metrics.totalCost;
  const activeResult = {
    inputCost: metric === "session" ? session.inputCost : result.metrics.inputCost,
    outputCost: metric === "session" ? session.outputCost : result.metrics.outputCost,
    totalCost: activeCostValue,
  };
  const view = chartViewport.view;
  const chart = useMemo(() => {
    if (!maxContextK || maxContextK <= 0) return null;
    const sampledCurves = tierCurveSpecs.map((spec) => ({
      ...spec,
      points: sampleCurveRange(
        model,
        spec.options,
        metric,
        view.xMin,
        view.xMax,
        metric === "session" ? 72 : 110,
      ),
    }));
    const primaryCurve = sampledCurves.find((entry) => entry.id === reservedTimeTier) ?? sampledCurves[0];
    if (!primaryCurve || primaryCurve.points.length === 0) return null;
    const markerInView = safeContextK >= view.xMin && safeContextK <= view.xMax;
    const yRange = visibleYRange(
      sampledCurves.map((curve) => curve.points),
      view.xMin,
      view.xMax,
      markerInView ? [activeCostValue] : [],
    );
    const minY = yRange.min;
    const maxY = Math.max(yRange.max, minY + 1e-12);
    const viewSpan = Math.max(view.xMax - view.xMin, 1e-12);
    const xFor = (contextK: number) =>
      PAD.left + ((clamp(contextK, view.xMin, view.xMax) - view.xMin) / viewSpan) * PLOT_W;
    const yFor = (cost: number) =>
      PAD.top + PLOT_H - ((clamp(cost, minY, maxY) - minY) / (maxY - minY)) * PLOT_H;
    const pathFor = (seriesPoints: typeof primaryCurve.points) =>
      seriesPoints
        .map((point, index) => (index === 0 ? "M" : "L") + xFor(point.x).toFixed(2) + "," + yFor(point.y).toFixed(2))
        .join(" ");
    const line = pathFor(primaryCurve.points);
    const others = sampledCurves
      .filter((curve) => curve.id !== primaryCurve.id && curve.points.length > 0)
      .map((curve) => ({ id: curve.id, label: curve.label, line: pathFor(curve.points) }));
    return { xFor, yFor, minY, maxY, line, others };
  }, [maxContextK, tierCurveSpecs, metric, view.xMin, view.xMax, reservedTimeTier, model, activeCostValue, safeContextK]);

  const activeContextK =
    hoverContextK === null ? safeContextK : clamp(hoverContextK, 0, maxContextK ?? hoverContextK);
  const activeCost =
    hoverContextK === null
      ? activeCostValue
      : metric === "session"
        ? calcSessionCost(model, { ...options, contextK: activeContextK }).totalCost
        : calcModelCost(model, { ...options, contextK: activeContextK }).metrics.totalCost;
  const extraHover =
    hoverContextK === null || timeTiers.length <= 1
      ? undefined
      : timeTiers
          .filter((tier) => tier.id !== reservedTimeTier)
          .map((tier) => ({
            label: timeTierLabel(model, tier.id, t),
            cost:
              metric === "session"
                ? calcSessionCost(model, { ...options, contextK: activeContextK, timeTierId: tier.id }).totalCost
                : calcModelCost(model, { ...options, contextK: activeContextK, timeTierId: tier.id }).metrics.totalCost,
            dashed: true,
          }));


  const reset = () => {
    setContextDraft(roundDraft(initialContextK));
    setHitRateDraft(String(Number(defaultHitRatePct.toFixed(1))));
    setOutputDraft("4");
    setDisplayCurrency(
      (DISPLAY_CURRENCIES as readonly string[]).includes(model.currency) ? model.currency : "USD",
    );
    setMode("auto");
    setTimeTierId(defaultTimeTierId(model));
    setMetric("session");
    setCustomFx("");
    setHoverContextK(null);
    chartViewport.resetView();
  };

  const activeInView = view.xMin <= activeContextK && activeContextK <= view.xMax;
  const markerInView = view.xMin <= safeContextK && safeContextK <= view.xMax;
  const activePoint = chart && activeInView ? { x: chart.xFor(activeContextK), y: chart.yFor(activeCost) } : null;
  const markerPoint = chart && markerInView ? { x: chart.xFor(safeContextK), y: chart.yFor(activeCostValue) } : null;
  const hoverPoint = chart && activeInView ? { x: chart.xFor(activeContextK), y: chart.yFor(activeCost) } : null;
  const contextStep = maxContextK ? Math.max(0.1, maxContextK / 200) : 1;
  const contextOverflow =
    maxContextK !== null && parseDraft(contextDraft, 0) > maxContextK + 1e-6;

  return (
    <Card className="price-explorer">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{t("model.explorerTitle")}</CardTitle>
          </div>
          <Button type="button" variant="ghost" size="sm" className="h-9 sm:h-7" onClick={reset}>
            <RotateCcwIcon aria-hidden="true" />
            {t("model.explorerReset")}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,0.9fr)]">
          <div className="min-w-0 rounded-xl bg-muted/20 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-xs text-muted-foreground">
                    {metric === "session" ? t("calc.sessionTotal") : t("calc.totalPerTurn")}
                  </p>
                  <div
                    role="group"
                    aria-label={t("calc.metricLabel")}
                    className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={metric === "step"}
                      onClick={() => setMetric("step")}
                      className={
                        "h-8 rounded-md px-2 text-[0.68rem] font-medium transition-colors sm:h-5 sm:px-1.5 sm:text-[0.62rem] " +
                        (metric === "step"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      {t("calc.metricStep")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={metric === "session"}
                      onClick={() => setMetric("session")}
                      className={
                        "h-8 rounded-md px-2 text-[0.68rem] font-medium transition-colors sm:h-5 sm:px-1.5 sm:text-[0.62rem] " +
                        (metric === "session"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      {t("calc.metricSession")}
                    </button>
                  </div>
                </div>
                <p className="price-figure mt-1 text-3xl font-semibold tracking-tight">
                  {formatCurrency(
                    hoverContextK === null ? activeCostValue : activeCost,
                    result.displayCurrency,
                  )}
                </p>
                {metric === "session" ? (
                  <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    <p>
                      {t("calc.sessionSteps", { steps: String(Number(session.steps.toFixed(1))) })}
                    </p>
                    <p>
                      {t("calc.sessionSpan", {
                        start: formatTokens(session.startContextK * 1000),
                        end: formatTokens(session.endContextK * 1000),
                        avg: formatTokens(session.averageContextK * 1000),
                      })}
                    </p>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
                <span className="text-xs text-muted-foreground">{appliedTierLabel(result, t)}</span>
                <span className="font-mono" dir="ltr">
                  {t("model.explorerAtContext", { tokens: formatTokens(activeContextK * 1000) })}
                </span>
              </div>
            </div>

            {!maxContextK || !chart ? (
              <p className="mt-6 rounded-lg bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
                {t("calc.noMaxCurve")}
              </p>
            ) : (
              <div className="mt-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{t("chart.hint")}</span>
                  <ChartZoomControls
                    zoomIn={chartViewport.zoomIn}
                    zoomOut={chartViewport.zoomOut}
                    resetView={chartViewport.resetView}
                    canZoomIn={chartViewport.canZoomIn}
                    canZoomOut={chartViewport.canZoomOut}
                    atDefault={!chartViewport.zoomed}
                  />
                </div>
                <div className="relative">
                <svg
                  ref={chartViewport.svgRef}
                  className={
                    "cost-chart select-none " + (chartViewport.dragging ? "cursor-grabbing" : "cursor-crosshair")
                  }
                  viewBox={"0 0 " + CHART_W + " " + CHART_H}
                  data-view-min={view.xMin.toFixed(3)}
                  data-view-max={view.xMax.toFixed(3)}
                  data-y-min={chart.minY.toFixed(6)}
                  data-y-max={chart.maxY.toFixed(6)}
                  role="img"
                  aria-label={
                    metric === "session"
                      ? t("model.sessionCurveAria", {
                          max: formatTokens(maxContextK * 1000),
                          currency: displayCurrency,
                        })
                      : t("model.curveAria", {
                          max: formatTokens(maxContextK * 1000),
                          currency: displayCurrency,
                        })
                  }
                  style={{ touchAction: "pan-y" }}
                  {...chartViewport.pointerHandlers}
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
                    const value = chart.minY + (chart.maxY - chart.minY) * fraction;
                    const lineY = chart.yFor(value);
                    return (
                      <g key={fraction}>
                        <line
                          className="grid-line"
                          x1={PAD.left}
                          y1={lineY}
                          x2={CHART_W - PAD.right}
                          y2={lineY}
                        />
                        <text x={PAD.left - 10} y={lineY + 4} textAnchor="end">
                          {formatCurrency(value, displayCurrency)}
                        </text>
                      </g>
                    );
                  })}
                  {[...thresholdSet].map((threshold) => {
                    if (threshold <= view.xMin || threshold >= view.xMax) return null;
                    const lineX = chart.xFor(threshold);
                    return (
                      <line
                        key={threshold}
                        className="threshold-line"
                        x1={lineX}
                        y1={PAD.top}
                        x2={lineX}
                        y2={PAD.top + PLOT_H}
                      />
                    );
                  })}
                  {chart.others.map((curve) => (
                    <path
                      key={"tier-" + curve.id}
                      className="cost-line cost-line-other"
                      data-tier-id={curve.id}
                      data-dashed="true"
                      d={curve.line}
                      style={{ stroke: "var(--brand)", strokeDasharray: "6 4", strokeWidth: 2, opacity: 0.72 }}
                    />
                  ))}
                  <path
                    className="cost-line"
                    data-tier-id={reservedTimeTier || undefined}
                    data-dashed="false"
                    d={chart.line}
                  />
                  {hoverPoint ? (
                    <line
                      className="hover-line"
                      x1={hoverPoint.x}
                      y1={PAD.top}
                      x2={hoverPoint.x}
                      y2={PAD.top + PLOT_H}
                    />
                  ) : null}
                  {timeTiers.length > 1 && markerInView
                    ? timeTiers.map((tier) => {
                        if (tier.id === reservedTimeTier) return null;
                        const tierOptions = {
                          ...options,
                          contextK: safeContextK,
                          timeTierId: tier.id,
                        };
                        const cost =
                          metric === "session"
                            ? calcSessionCost(model, tierOptions).totalCost
                            : calcModelCost(model, tierOptions).metrics.totalCost;
                        const x = chart.xFor(safeContextK);
                        const y = chart.yFor(cost);
                        return (
                          <rect
                            key={"tier-dot-" + tier.id}
                            className="cost-point"
                            data-tier-id={tier.id}
                            x={x - 4}
                            y={y - 4}
                            width={8}
                            height={8}
                            style={{ fill: "var(--brand)", opacity: 0.72 }}
                          />
                        );
                      })
                    : null}
                  {markerPoint ? (
                    <rect
                      className="cost-point"
                      x={markerPoint.x - 5}
                      y={markerPoint.y - 5}
                      width={10}
                      height={10}
                    />
                  ) : null}
                  {hoverPoint && activePoint ? (
                    <rect
                      className="cost-point hover-point"
                      x={hoverPoint.x - 6}
                      y={hoverPoint.y - 6}
                      width={12}
                      height={12}
                    />
                  ) : null}
                  {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
                    const value = view.xMin + (view.xMax - view.xMin) * fraction;
                    return (
                      <text
                        key={fraction}
                        x={chart.xFor(value)}
                        y={CHART_H - 20}
                        textAnchor="middle"
                      >
                        {formatTokens(value * 1000)}
                      </text>
                    );
                  })}
                  <text x={PAD.left + PLOT_W / 2} y={CHART_H - 4} textAnchor="middle">
                    {t("model.curveXAxis")}
                  </text>
                </svg>
                {timeTiers.length > 1 ? (
                  <div
                    className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.7rem] text-muted-foreground"
                    data-testid="explorer-tier-legend"
                  >
                    {timeTiers.map((tier) => (
                      <span key={tier.id} className="inline-flex items-center gap-1.5">
                        <svg width="18" height="8" aria-hidden="true" className="shrink-0">
                          <line
                            x1="0"
                            y1="4"
                            x2="18"
                            y2="4"
                            stroke="var(--brand)"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeDasharray={tier.id === reservedTimeTier ? undefined : "4 3"}
                          />
                        </svg>
                        <span className={tier.id === reservedTimeTier ? "font-medium text-foreground" : undefined}>
                          {timeTierLabel(model, tier.id, t)}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}
                {hoverPoint && hoverContextK !== null ? (
                  <CurveTooltip
                    leftPct={clamp((hoverPoint.x / CHART_W) * 100, 12, 88)}
                    topPct={(hoverPoint.y / CHART_H) * 100}
                    below={hoverPoint.y < CHART_H * 0.3}
                    contextK={activeContextK}
                    cost={activeCost}
                    extra={extraHover}
                    currency={displayCurrency}
                    t={t}
                  />
                ) : null}
                </div>
              </div>
            )}

          </div>

          <div className="min-w-0 space-y-4">
            <RangeControl
              id="explorer-context"
              label={t("calc.contextK")}
              sliderLabel={t("model.sliderAria", { label: t("calc.contextK") })}
              display={formatTokens(safeContextK * 1000)}
              inputValue={contextDraft}
              onInputChange={setContextDraft}
              inputProps={{
                min: 0,
                max: maxContextK ?? undefined,
                step: contextStep,
              }}
              rangeValue={safeContextK}
              rangeMin={0}
              rangeMax={maxContextK ?? 0}
              rangeStep={contextStep}
              onRangeChange={(value) => setContextDraft(roundDraft(value))}
              rangeDisabled={!maxContextK}
            />
            {contextOverflow ? (
              <p className="-mt-2 text-xs text-amber-600 dark:text-amber-400">
                {t("model.contextClamped", { max: formatTokens(maxContextK! * 1000) })}
              </p>
            ) : null}

            <RangeControl
              id="explorer-hit"
              label={t("calc.hitRate")}
              sliderLabel={t("model.sliderAria", { label: t("calc.hitRate") })}
              action={
                <button
                  type="button"
                  className="rounded-md px-1.5 py-0.5 text-[0.62rem] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  onClick={() => setHitRateDraft(String(Number(defaultHitRatePct.toFixed(1))))}
                  title={t("calc.cacheHitEstimateNote")}
                >
                  {t("calc.modelDefaultHit", { rate: String(Number(defaultHitRatePct.toFixed(1))) })}
                </button>
              }
              display={
                percent(hitRatePct)
              }
              inputValue={hitRateDraft}
              onInputChange={setHitRateDraft}
              inputProps={{ min: 0, max: 100, step: 0.1 }}
              rangeValue={hitRatePct}
              rangeMin={0}
              rangeMax={100}
              rangeStep={0.1}
              onRangeChange={(value) => setHitRateDraft(String(Math.round(value * 10) / 10))}
            />

            <RangeControl
              id="explorer-output"
              label={t("calc.outPerStep")}
              sliderLabel={t("model.sliderAria", { label: t("calc.outPerStep") })}
              action={
                <div
                  role="group"
                  aria-label={t("calc.outputUnitLabel")}
                  className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={outputUnit === "k"}
                    onClick={() => setOutputUnit("k")}
                    className={
                      "h-8 rounded-md px-2.5 text-[0.68rem] font-medium transition-colors sm:h-6 sm:px-2 sm:text-[0.7rem] " +
                      (outputUnit === "k"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground")
                    }
                  >
                    {t("calc.unitPerStep")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={outputUnit === "steps"}
                    onClick={() => setOutputUnit("steps")}
                    className={
                      "h-8 rounded-md px-2.5 text-[0.68rem] font-medium transition-colors sm:h-6 sm:px-2 sm:text-[0.7rem] " +
                      (outputUnit === "steps"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground")
                    }
                  >
                    {t("calc.unitStepsPerM")}
                  </button>
                </div>
              }
              display={
                outputUnit === "steps"
                  ? stepsPerMDraft + " " + t("calc.unitStepsPerM")
                  : formatTokens(outPerTurnK * 1000)
              }
              inputValue={outputUnit === "steps" ? stepsPerMDraft : outputDraft}
              onInputChange={(value) => {
                if (outputUnit === "steps") {
                  const steps = Number(value);
                  setOutputDraft(Number.isFinite(steps) && steps > 0 ? String(1000 / steps) : "0");
                } else {
                  setOutputDraft(value);
                }
              }}
              inputProps={{
                min: 0,
                max: outputUnit === "steps" ? 1000 : 64,
                step: outputUnit === "steps" ? 1 : 0.5,
              }}
              rangeValue={outputUnit === "steps" ? stepsPerM : outPerTurnK}
              rangeMin={0}
              rangeMax={outputUnit === "steps" ? 1000 : 64}
              rangeStep={outputUnit === "steps" ? 5 : 0.5}
              onRangeChange={(value) => {
                if (outputUnit === "steps") {
                  setOutputDraft(value > 0 ? String(1000 / value) : "0");
                } else {
                  setOutputDraft(roundDraft(value));
                }
              }}
            />

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <Field label={t("calc.displayCurrency")} htmlFor="explorer-currency">
                <Select
                  items={currencyOptions}
                  value={displayCurrency}
                  onValueChange={(value) => {
                    const next = value || "USD";
                    if (fxPairFor(model.currency || "USD", next).to !== fxPair.to) setCustomFx("");
                    setDisplayCurrency(next);
                  }}
                >
                  <SelectTrigger id="explorer-currency" aria-label={t("calc.displayCurrency")} className="h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencyOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label={t("calc.pricingMode")} htmlFor="explorer-mode">
                <Select
                  items={modeOptions}
                  value={mode}
                  onValueChange={(value) => setMode((value || "auto") as PricingMode)}
                >
                  <SelectTrigger id="explorer-mode" aria-label={t("calc.pricingMode")} className="h-11 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {modeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            <div className="sm:col-span-2">
              <FxRateInput
                id="explorer-fx-rate"
                sourceCurrency={model.currency || "USD"}
                displayCurrency={displayCurrency}
                rates={fxRates}
                onRatesChange={(nextRates) => {
                  const nextRate = rateBetween(fxPair.from, fxPair.to, nextRates);
                  setCustomFx(
                    Math.abs(nextRate - fxSnapshotRate) > 1e-9
                      ? String(Number(nextRate.toPrecision(10)))
                      : "",
                  );
                }}
              />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2">
              {t("calc.ratesNote", { date: RATES_DATE, source: "exchangerate-api.com" })}
            </p>

              {timeTierOptions.length > 0 ? (
                <Field label={t("calc.timeOfDay")} htmlFor="explorer-time-tier">
                  <Select
                    items={timeTierOptions}
                    value={reservedTimeTier}
                    onValueChange={(value) => setTimeTierId(value || defaultTimeTierId(model))}
                  >
                    <SelectTrigger id="explorer-time-tier" aria-label={t("calc.timeOfDay")} className="h-11 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {timeTierOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
            </div>
          </div>
        </div>

        <div className="grid gap-3 pt-2 sm:grid-cols-2 lg:grid-cols-4">
          <ExplorerStat
            label={metric === "session" ? t("calc.sessionTotal") : t("calc.totalPerTurn")}
            value={formatCurrency(activeResult.totalCost, result.displayCurrency)}
            emphasis
          />
          <ExplorerStat
            label={t("calc.inputCost")}
            value={formatCurrency(activeResult.inputCost, result.displayCurrency)}
          />
          <ExplorerStat
            label={t("calc.outputCost")}
            value={formatCurrency(activeResult.outputCost, result.displayCurrency)}
          />
          <ExplorerStat
            label={t("calc.mixedInput")}
            value={formatCurrency(result.metrics.mixedInputPricePer1M, result.displayCurrency)}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function RangeControl({
  id,
  label,
  sliderLabel,
  action,
  display,
  inputValue,
  onInputChange,
  inputProps,
  rangeValue,
  rangeMin,
  rangeMax,
  rangeStep,
  onRangeChange,
  rangeDisabled,
}: {
  id: string;
  label: string;
  sliderLabel: string;
  action?: ReactNode;
  display: string;
  inputValue: string;
  onInputChange: (value: string) => void;
  inputProps?: { min?: number; max?: number; step?: number };
  rangeValue: number;
  rangeMin: number;
  rangeMax: number;
  rangeStep: number;
  onRangeChange: (value: number) => void;
  rangeDisabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={id}>{label}</Label>
          {action}
        </div>
        <span className="price-figure text-xs text-muted-foreground">{display}</span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-3">
        <input
          type="range"
          aria-label={sliderLabel}
          className="range-input h-9 w-full cursor-pointer appearance-none bg-transparent accent-[var(--brand)] disabled:cursor-not-allowed disabled:opacity-50"
          min={rangeMin}
          max={rangeMax}
          step={rangeStep}
          value={rangeValue}
          disabled={rangeDisabled}
          onChange={(event) => onRangeChange(Number(event.target.value))}
        />
        <Input
          id={id}
          type="number"
          value={inputValue}
          onChange={(event) => onInputChange(event.target.value)}
          className="price-figure h-11 text-end"
          {...inputProps}
        />
      </div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function ExplorerStat({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="px-0.5 py-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={"price-figure mt-0.5 " + (emphasis ? "text-lg font-semibold" : "text-base font-medium")}>
        {value}
      </p>
    </div>
  );
}
