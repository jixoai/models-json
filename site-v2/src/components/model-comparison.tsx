import { ArrowRightLeftIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ModelIdentity } from "@/components/model-identity";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SearchIndexRow } from "@/data/types";
import { useI18n } from "@/i18n";
import { formatCurrency, formatTokens, percent } from "@/lib/format";
import {
  calcModelCost,
  calcSessionCost,
  type CostOptions,
  type CurveMetric,
  type ModelCost,
  type NormalizedModel,
  type PricingMode,
} from "@/pricing/pricing";

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface CompareEntry {
  model: NormalizedModel;
  result: ModelCost;
  session: ReturnType<typeof calcSessionCost>;
  active: boolean;
}

function modeAvailable(model: NormalizedModel, mode: PricingMode | undefined): mode is PricingMode {
  if (!mode || mode === "auto" || mode === "base") return true;
  if (mode === "tiers") return model.tiers.length > 0;
  return model.multiplier.enabled;
}

export function optionsForModel(
  model: NormalizedModel,
  options: CostOptions,
  hitRatePct?: number,
): CostOptions {
  const mode = modeAvailable(model, options.mode) ? options.mode : "auto";
  const timeTierId = (model.timeTiers ?? []).some((tier) => tier.id === options.timeTierId)
    ? options.timeTierId
    : undefined;
  const hitRate = typeof hitRatePct === "number" && Number.isFinite(hitRatePct) ? hitRatePct : options.hitRatePct;
  return { ...options, mode, timeTierId, ...(hitRate !== undefined ? { hitRatePct: hitRate } : {}) };
}

export function comparisonColor(index: number): string {
  if (index <= 0) return "var(--brand)";
  return "var(--comparison-" + (((index - 1) % 3) + 1) + ")";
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

function modelKey(model: NormalizedModel): string {
  return model.provider + "/" + model.id;
}

const XL_GRID =
  "xl:grid-cols-[minmax(0,1.9fr)_minmax(5.5rem,0.7fr)_repeat(3,minmax(0,0.65fr))_minmax(0,4.5rem)_minmax(0,0.9fr)_4.5rem]";

export function ModelComparison({
  activeModel,
  peers,
  loading,
  options,
  hitRates,
  metric,
  suggestions,
  addControl,
  onAdd,
  onRemove,
  onPromote,
  onFocusAdd,
}: {
  activeModel: NormalizedModel;
  peers: NormalizedModel[];
  loading: boolean;
  options: CostOptions;
  hitRates?: Record<string, number>;
  metric: CurveMetric;
  suggestions: SearchIndexRow[];
  addControl?: ReactNode;
  onAdd: (key: string) => void;
  onRemove: (key: string) => void;
  onPromote: (model: NormalizedModel) => void;
  onFocusAdd?: () => void;
}) {
  const { t } = useI18n();
  const entries: CompareEntry[] = [activeModel, ...peers].map((model, index) => {
    const modelOptions = optionsForModel(model, options, hitRates?.[model.key]);
    const session = calcSessionCost(model, modelOptions);
    const resultOptions =
      metric === "session" && Math.abs(session.endContextK - (modelOptions.contextK ?? 0)) > 1e-9
        ? { ...modelOptions, contextK: session.endContextK, steps: undefined }
        : modelOptions;
    return {
      model,
      result: calcModelCost(model, resultOptions),
      session,
      active: index === 0,
    };
  });
  const totals = entries.map((entry) =>
    metric === "session" ? entry.session.totalCost : entry.result.metrics.totalCost,
  );
  const lowestTotal = Math.min(...totals);

  return (
    <section className="min-w-0 space-y-2" aria-label={t("calc.compareTitle")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight">{t("calc.compareTitle")}</h2>
          <Badge variant="outline" className="price-figure text-[0.6rem] font-normal text-muted-foreground">
            {entries.length} / 4
          </Badge>
          <span className="hidden text-xs text-muted-foreground lg:inline">{t("calc.compareDesc")}</span>
          {loading ? (
            <span role="status" className="text-xs text-muted-foreground">
              {t("calc.compareLoading")}
            </span>
          ) : null}
        </div>
        {addControl ? <div className="ms-auto w-full sm:w-72">{addControl}</div> : null}
      </div>

      <div className="overflow-hidden rounded-xl border border-border/60 bg-background/30">
        <div
          className={
            "hidden items-center gap-3 border-b border-border/50 px-3 py-1.5 text-[0.62rem] font-medium uppercase tracking-[0.06em] text-muted-foreground xl:grid " +
            XL_GRID
          }
        >
          <span>{t("calc.model")}</span>
          <span className="text-end">
            {metric === "session" ? t("calc.sessionTotal") : t("calc.totalPerTurn")}
          </span>
          <span className="text-end">{t("calc.inputCost")}</span>
          <span className="text-end">{t("calc.outputCost")}</span>
          <span className="text-end">{t("calc.mixedInput")}</span>
          <span className="text-end">{t("calc.cacheHitRate")}</span>
          <span className="text-end">{t("calc.appliedTier")}</span>
          <span />
        </div>
        <ul className="divide-y divide-border/50">
          {entries.map((entry, index) => {
            const total =
              metric === "session" ? entry.session.totalCost : entry.result.metrics.totalCost;
            const inputCost =
              metric === "session" ? entry.session.inputCost : entry.result.metrics.inputCost;
            const outputCost =
              metric === "session" ? entry.session.outputCost : entry.result.metrics.outputCost;
            const mixedInput = entry.result.metrics.mixedInputPricePer1M;
            const lowest = total <= lowestTotal + 1e-12;
            const tier = appliedTierLabel(entry.result, t);
            const seriesColor = comparisonColor(index);
            const sessionSteps =
              metric === "session"
                ? t("calc.sessionSteps", {
                    steps: String(Number(entry.session.steps.toFixed(1))),
                  })
                : "";
            const currency = entry.result.displayCurrency;
            const activeClass = entry.active ? " bg-brand-muted/25" : " cursor-pointer hover:bg-muted/25";
            const interactiveClass = entry.active ? "" : " pe-11 xl:pe-0";
            return (
              <li
                key={modelKey(entry.model)}
                data-active={entry.active ? "true" : undefined}
                title={entry.active ? undefined : t("calc.comparePromote", { name: entry.model.displayName })}
                onClick={(event) => {
                  if (entry.active) return;
                  const target = event.target as HTMLElement | null;
                  if (target?.closest("button, a, input, select, textarea")) return;
                  onPromote(entry.model);
                }}
                className={
                  "relative flex flex-col gap-2 px-3 py-2.5 transition-colors xl:grid xl:items-center xl:gap-3 xl:py-2 " +
                  XL_GRID +
                  activeClass
                }
              >
                <div className={"flex min-w-0 items-start gap-2 xl:items-center " + interactiveClass}>
                  <span
                    className="mt-0.5 h-7 w-1 shrink-0 rounded-full xl:mt-0"
                    style={{ backgroundColor: seriesColor }}
                    aria-hidden="true"
                    data-series-color={index}
                  />
                  <div className="min-w-0 flex-1">
                    <ModelIdentity
                      model={entry.model}
                      size={24}
                      className="min-w-0"
                      nameClassName="flex-wrap"
                      meta={entry.model.provider + "/" + entry.model.id}
                    >
                      {entry.active ? (
                        <Badge className="h-5 shrink-0 bg-brand px-1.5 text-[0.55rem] text-brand-foreground">
                          {t("calc.compareActive")}
                        </Badge>
                      ) : null}
                      {lowest ? (
                        <Badge variant="secondary" className="h-5 shrink-0 px-1.5 text-[0.55rem]">
                          {t("calc.compareLowest")}
                        </Badge>
                      ) : null}
                    </ModelIdentity>
                  </div>
                </div>

                <div className="min-w-0 space-y-0.5 ps-3 xl:hidden">
                  <div className="flex min-w-0 items-baseline justify-between gap-2">
                    <span className="block text-[0.55rem] uppercase tracking-wide text-muted-foreground">
                      {metric === "session" ? t("calc.sessionTotal") : t("calc.totalPerTurn")}
                    </span>
                    <span className="price-figure shrink-0 text-base font-semibold">
                      {formatCurrency(total, currency)}
                    </span>
                  </div>
                  {sessionSteps ? (
                    <p className="text-[0.62rem] leading-snug text-muted-foreground">{sessionSteps}</p>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-1.5 ps-3 xl:hidden" data-testid="comparison-mobile-details">
                  {[
                    [t("calc.inputCost"), formatCurrency(inputCost, currency)],
                    [t("calc.outputCost"), formatCurrency(outputCost, currency)],
                    [t("calc.mixedInput"), formatCurrency(mixedInput, currency)],
                    [t("calc.cacheHitRate"), percent(entry.result.metrics.hitRate * 100)],
                    [t("calc.appliedTier"), tier],
                  ].map(([label, value]) => (
                    <span
                      key={label}
                      className="inline-flex max-w-full items-baseline gap-1 rounded-md border border-border/60 bg-background/40 px-1.5 py-0.5 text-[0.62rem] leading-tight"
                    >
                      <span className="shrink-0 text-muted-foreground">{label}</span>
                      <span className="price-figure truncate font-medium">{value}</span>
                    </span>
                  ))}
                </div>

                <div className="hidden shrink-0 flex-col items-end xl:block xl:text-end">
                  <span className="price-figure text-sm font-semibold xl:text-base">
                    {formatCurrency(total, currency)}
                  </span>
                  {sessionSteps ? (
                    <span className="block text-[0.55rem] text-muted-foreground">{sessionSteps}</span>
                  ) : null}
                </div>
                <div className="price-figure hidden text-end text-xs xl:block">
                  {formatCurrency(inputCost, currency)}
                </div>
                <div className="price-figure hidden text-end text-xs xl:block">
                  {formatCurrency(outputCost, currency)}
                </div>
                <div className="price-figure hidden text-end text-xs xl:block">
                  {formatCurrency(mixedInput, currency)}
                </div>
                <div className="price-figure hidden text-end text-xs xl:block">
                  {percent(entry.result.metrics.hitRate * 100)}
                </div>
                <div
                  className="hidden min-w-0 text-end text-[0.65rem] text-muted-foreground xl:block"
                  title={tier}
                >
                  <span className="block truncate">{tier}</span>
                </div>
                {entry.active ? null : (
                  <div className="absolute end-2 top-1.5 flex shrink-0 items-center justify-end gap-0.5 xl:static xl:end-auto xl:top-auto">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="size-9 sm:size-6"
                      title={t("calc.comparePromote", { name: entry.model.displayName })}
                      aria-label={t("calc.comparePromote", { name: entry.model.displayName })}
                      onClick={() => onPromote(entry.model)}
                    >
                      <ArrowRightLeftIcon aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="size-9 sm:size-6"
                      title={t("calc.compareRemove", { name: entry.model.displayName })}
                      aria-label={t("calc.compareRemove", { name: entry.model.displayName })}
                      onClick={() => onRemove(modelKey(entry.model))}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
          {peers.length === 0 ? (
            <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
              <span>{t("calc.compareEmptyHint")}</span>
              {onFocusAdd ? (
                <button
                  type="button"
                  onClick={onFocusAdd}
                  className="font-medium text-foreground underline-offset-2 hover:underline"
                >
                  {t("calc.compareAddSearch")}
                </button>
              ) : null}
            </li>
          ) : null}
        </ul>
      </div>

      {suggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[0.65rem] text-muted-foreground">{t("calc.compareSuggest")}</span>
          {suggestions.map((suggestion) => {
            const key = suggestion.provider + "/" + suggestion.id;
            return (
              <Button
                key={key}
                type="button"
                size="sm"
                variant="outline"
                className="h-9 rounded-full bg-background/55 px-2.5 text-[0.7rem] sm:h-8"
                onClick={() => onAdd(key)}
              >
                <ModelIdentity model={suggestion} size={20} nameClassName="text-[0.7rem]" />
              </Button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
