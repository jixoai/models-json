import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { ModelIdentity } from "@/components/model-identity";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/i18n";
import { formatCurrency, formatTokens, percent } from "@/lib/format";
import {
  calcModelCost,
  calcSessionCost,
  type CostOptions,
  type CurveMetric,
  type ModelCost,
  type NormalizedModel,
} from "@/pricing/pricing";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function timeTierLabel(tier: NonNullable<NormalizedModel["timeTiers"]>[number], t: Translate): string {
  const name = tier.id === "off-peak" ? t("model.offPeak") : tier.id === "peak" ? t("model.peak") : tier.id;
  return (
    name +
    (tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
    (tier.default ? " " + t("model.defaultSuffix") : "")
  );
}

function defaultTierId(model: NormalizedModel): string {
  const tiers = model.timeTiers ?? [];
  return (tiers.find((tier) => tier.default) ?? tiers[0])?.id ?? "";
}

function appliedTierLabel(result: ModelCost, t: Translate): string {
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
      : t("calc.tierMultiplierLabel", {
          tokens: formatTokens(tier.minContextTokens),
          input: tier.inputMultiplier ?? 1,
          output: tier.outputMultiplier ?? 1,
        });
  return timeLabel ? timeLabel + " · " + baseLabel : baseLabel;
}

export function EffectivePricesCarousel({
  models,
  activeModel,
  options,
  hitRates,
  hitOverrides,
  metric,
  timeTierId,
  onTierSelect,
  onHitRateChange,
  onPromote,
}: {
  models: NormalizedModel[];
  activeModel: NormalizedModel;
  options: CostOptions;
  hitRates: Record<string, number>;
  hitOverrides: Record<string, string>;
  metric: CurveMetric;
  timeTierId: string;
  onTierSelect: (tierId: string) => void;
  onHitRateChange: (modelKey: string, value: string) => void;
  onPromote: (model: NormalizedModel) => void;
}) {
  const { t } = useI18n();
  const [slideIndex, setSlideIndex] = useState(0);
  const [localTiers, setLocalTiers] = useState<Record<string, string>>({});
  const carouselId = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  useEffect(() => {
    setSlideIndex(0);
  }, [activeModel.key]);

  const items = models.length > 0 ? models : [activeModel];
  const safeIndex = Math.min(Math.max(0, slideIndex), items.length - 1);
  const viewModel = items[safeIndex] ?? activeModel;
  const isActiveView = viewModel.key === activeModel.key;
  const tiers = viewModel.timeTiers ?? [];
  const activeTierId =
    tiers.some((tier) => tier.id === timeTierId) ? timeTierId : defaultTierId(viewModel);
  const viewTierId = isActiveView
    ? activeTierId
    : localTiers[viewModel.key] ?? defaultTierId(viewModel);
  const effectiveHit =
    hitRates[viewModel.key] ??
    (typeof viewModel.avgCacheHitRatePct === "number" ? viewModel.avgCacheHitRatePct : 98);
  const modelOptions = useMemo<CostOptions>(
    () => ({
      ...options,
      hitRatePct: effectiveHit,
      timeTierId: viewTierId || undefined,
    }),
    [options, effectiveHit, viewTierId],
  );
  const session = calcSessionCost(viewModel, modelOptions);
  const resultOptions = useMemo<CostOptions>(
    () =>
      metric === "session" &&
      Math.abs(session.endContextK - (modelOptions.contextK ?? 0)) > 1e-9
        ? { ...modelOptions, contextK: session.endContextK, steps: undefined }
        : modelOptions,
    [metric, modelOptions, session.endContextK],
  );
  const result = useMemo(() => calcModelCost(viewModel, resultOptions), [viewModel, resultOptions]);
  const activeTotal = metric === "session" ? session.totalCost : result.metrics.totalCost;
  const activeInputCost = metric === "session" ? session.inputCost : result.metrics.inputCost;
  const activeOutputCost = metric === "session" ? session.outputCost : result.metrics.outputCost;
  const currency = result.displayCurrency;
  const modelDefaultHit =
    typeof viewModel.avgCacheHitRatePct === "number" && Number.isFinite(viewModel.avgCacheHitRatePct)
      ? viewModel.avgCacheHitRatePct
      : 98;
  const hitOverridden =
    hitOverrides[viewModel.key] !== undefined &&
    Math.abs(effectiveHit - modelDefaultHit) > 1e-9;
  const hitDraft =
    hitOverrides[viewModel.key] ?? String(Number(effectiveHit.toFixed(1)));
  const hitInputId = "effective-hit-" + viewModel.key.replace(/[^a-zA-Z0-9_-]/g, "-") + "-" + carouselId;

  const selectTier = (tierId: string) => {
    if (isActiveView) onTierSelect(tierId);
    else setLocalTiers((previous) => ({ ...previous, [viewModel.key]: tierId }));
  };

  return (
    <Card
      className="min-w-0 border-border/60 bg-card/60 shadow-none"
      data-testid="effective-prices-carousel"
    >
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <CardTitle className="text-sm">{t("calc.effectivePrices")}</CardTitle>
              <Badge variant="outline" className="shrink-0 text-[0.6rem] uppercase tracking-wide">
                {viewModel.kind}
              </Badge>
            </div>
            <CardDescription className="mt-1 text-xs">
              {t("calc.effectivePricesDesc")}
            </CardDescription>
          </div>
          {items.length > 1 ? (
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                className="size-9 sm:size-7"
                aria-label={t("calc.carouselPrev")}
                title={t("calc.carouselPrev")}
                onClick={() => setSlideIndex((safeIndex - 1 + items.length) % items.length)}
              >
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <span className="price-figure min-w-7 text-center text-[0.62rem] text-muted-foreground">
                {safeIndex + 1}/{items.length}
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                className="size-9 sm:size-7"
                aria-label={t("calc.carouselNext")}
                title={t("calc.carouselNext")}
                onClick={() => setSlideIndex((safeIndex + 1) % items.length)}
              >
                <ChevronRightIcon aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
        {items.length > 1 ? (
          <div
            className="mt-2 flex flex-wrap items-center gap-1"
            role="tablist"
            aria-label={t("calc.carouselModels")}
          >
            {items.map((item, index) => {
              const selected = index === safeIndex;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-label={t("calc.showModelPrices", { name: item.displayName })}
                  onClick={() => setSlideIndex(index)}
                  className={
                    "inline-flex min-h-8 max-w-full items-center rounded-lg border px-2 text-[0.65rem] transition-colors " +
                    (selected
                      ? "border-brand/50 bg-brand-muted text-foreground"
                      : "border-border/60 bg-background/40 text-muted-foreground hover:bg-muted/50 hover:text-foreground")
                  }
                >
                  <ModelIdentity model={item} size={16} nameClassName="text-[0.65rem]" />
                </button>
              );
            })}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <ModelIdentity
            model={viewModel}
            size={24}
            className="min-w-0"
            nameClassName="text-sm font-semibold"
            meta={viewModel.provider + "/" + viewModel.id}
          />
          {!isActiveView ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => onPromote(viewModel)}
            >
              {t("calc.setCurrentModel")}
            </Button>
          ) : null}
        </div>
        {tiers.length > 1 ? (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label={t("calc.cardPriceTiers")}
            data-testid="card-time-tiers"
          >
            {tiers.map((tier) => {
              const selected = tier.id === viewTierId;
              return (
                <button
                  key={tier.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectTier(tier.id)}
                  className={
                    "inline-flex h-8 items-center rounded-lg border px-2.5 text-[0.68rem] font-medium transition-colors " +
                    (selected
                      ? "border-brand/50 bg-brand-muted text-foreground"
                      : "border-border/60 bg-background/40 text-muted-foreground hover:bg-muted/50 hover:text-foreground")
                  }
                >
                  {timeTierLabel(tier, t)}
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="flex flex-wrap items-end justify-between gap-2 rounded-xl border border-border/60 bg-background/40 px-3 py-2">
          <div className="min-w-0">
            <p className="text-[0.65rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              {metric === "session" ? t("calc.sessionTotal") : t("calc.totalPerTurn")}
            </p>
            <p className="price-figure mt-0.5 text-2xl font-semibold leading-tight tracking-tight">
              {formatCurrency(activeTotal, currency)}
            </p>
            {metric === "session" ? (
              <div className="mt-0.5 space-y-0.5 text-[0.65rem] text-muted-foreground">
                <p>{t("calc.sessionSteps", { steps: String(Number(session.steps.toFixed(1))) })}</p>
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
          <p
            className="max-w-[55%] truncate pb-0.5 text-end text-[0.65rem] text-muted-foreground"
            title={appliedTierLabel(result, t)}
          >
            {appliedTierLabel(result, t)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/35 px-2.5 py-1.5">
          <Label htmlFor={hitInputId} className="text-[0.65rem] text-muted-foreground">
            {t("calc.hitRate")}
          </Label>
          <div className="flex items-center gap-1.5">
            <Input
              id={hitInputId}
              type="number"
              min="0"
              max="100"
              step="0.1"
              inputMode="decimal"
              aria-label={t("calc.hitRateForModel", { name: viewModel.displayName })}
              value={hitDraft}
              placeholder={String(Number(modelDefaultHit.toFixed(1)))}
              onChange={(event) => onHitRateChange(viewModel.key, event.target.value)}
              className="price-figure h-8 w-20 shrink-0 px-2 text-end text-xs"
            />
            {hitOverridden ? (
              <button
                type="button"
                onClick={() => onHitRateChange(viewModel.key, "")}
                title={t("calc.resetHitRate")}
                aria-label={t("calc.resetHitRate")}
                className="inline-flex h-8 items-center rounded-md border border-border/70 px-2 text-[0.62rem] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                {t("calc.modelDefaultHit", { rate: String(Number(modelDefaultHit.toFixed(1))) })}
              </button>
            ) : (
              <span
                className="text-[0.62rem] text-muted-foreground"
                title={t("calc.cacheHitEstimateNote")}
              >
                {t("calc.modelDefaultHit", { rate: String(Number(modelDefaultHit.toFixed(1))) })}
              </span>
            )}
          </div>
        </div>
        <p className="-mt-1 text-[0.6rem] leading-relaxed text-muted-foreground">
          {t("calc.cacheHitEstimateNote")}
        </p>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {[
            [t("calc.inputCost"), formatCurrency(activeInputCost, currency)],
            [t("calc.outputCost"), formatCurrency(activeOutputCost, currency)],
            [t("calc.cacheHit"), formatCurrency(result.money.hit, currency)],
            [t("calc.inputMiss"), formatCurrency(result.money.miss, currency)],
            [t("calc.output"), formatCurrency(result.money.out, currency)],
            [t("calc.per1mEquivalent"), formatCurrency(result.metrics.per1mEquivalent, currency)],
            [t("calc.effectiveHitRate"), percent(result.metrics.hitRate * 100)],
            [
              t("calc.maxContextFact"),
              viewModel.maxContextTokens
                ? formatTokens(viewModel.maxContextTokens) + " " + t("model.tokensUnit")
                : "—",
            ],
          ].map(([label, value]) => (
            <div
              key={label}
              className="min-w-0 rounded-lg border border-border/60 bg-background/35 px-2.5 py-1.5"
            >
              <p className="truncate text-[0.62rem] text-muted-foreground">{label}</p>
              <p className="price-figure mt-0.5 truncate text-xs font-medium" title={value}>
                {value}
              </p>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
