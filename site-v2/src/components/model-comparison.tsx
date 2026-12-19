import { ArrowRightLeftIcon, PlusIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ModelIcon } from "@/components/model-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SearchIndexRow } from "@/data/types";
import { useI18n } from "@/i18n";
import { formatCurrency, formatTokens } from "@/lib/format";
import {
  calcModelCost,
  type CostOptions,
  type ModelCost,
  type NormalizedModel,
  type PricingMode,
} from "@/pricing/pricing";

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface CompareEntry {
  model: NormalizedModel;
  result: ModelCost;
  active: boolean;
}

function modeAvailable(model: NormalizedModel, mode: PricingMode | undefined): mode is PricingMode {
  if (!mode || mode === "auto" || mode === "base") return true;
  if (mode === "tiers") return model.tiers.length > 0;
  return model.multiplier.enabled;
}

function optionsForModel(model: NormalizedModel, options: CostOptions): CostOptions {
  const mode = modeAvailable(model, options.mode) ? options.mode : "auto";
  const timeTierId = (model.timeTiers ?? []).some((tier) => tier.id === options.timeTierId)
    ? options.timeTierId
    : undefined;
  return { ...options, mode, timeTierId };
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

export function ModelComparison({
  activeModel,
  peers,
  loading,
  options,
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
  suggestions: SearchIndexRow[];
  addControl?: ReactNode;
  onAdd: (key: string) => void;
  onRemove: (key: string) => void;
  onPromote: (model: NormalizedModel) => void;
  onFocusAdd?: () => void;
}) {
  const { t } = useI18n();
  const entries: CompareEntry[] = [activeModel, ...peers].map((model, index) => ({
    model,
    result: calcModelCost(model, optionsForModel(model, options)),
    active: index === 0,
  }));
  const totals = entries.map((entry) => entry.result.metrics.totalCost);
  const lowestTotal = Math.min(...totals);
  const highestTotal = Math.max(...totals);

  return (
    <section className="space-y-3" aria-label={t("calc.compareTitle")}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight">{t("calc.compareTitle")}</h2>
            <Badge variant="outline" className="price-figure text-[0.65rem] font-normal text-muted-foreground">
              {entries.length} / 4
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("calc.compareDesc")}</p>
          {loading ? (
            <p role="status" className="mt-1 text-xs text-muted-foreground">
              {t("calc.compareLoading")}
            </p>
          ) : null}
        </div>
        {addControl ? <div className="w-full sm:w-80">{addControl}</div> : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
        {entries.map((entry) => {
          const total = entry.result.metrics.totalCost;
          const lowest = total <= lowestTotal + 1e-12;
          const barWidth =
            highestTotal > 0 ? Math.max(6, Math.round((total / highestTotal) * 100)) : 0;
          const barTone = lowest
            ? "bg-brand"
            : entry.active
              ? "bg-foreground/45"
              : "bg-muted-foreground/35";
          return (
            <article
              key={modelKey(entry.model)}
              className={
                "flex min-w-0 flex-col gap-3 rounded-2xl border p-4 transition-colors " +
                (entry.active
                  ? "border-brand/55 bg-card shadow-[inset_0_1px_0_var(--glass-rim),0_14px_34px_-26px_var(--glass-lift)] ring-1 ring-brand/25"
                  : "border-border/70 bg-card/55")
              }
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {entry.active ? (
                      <Badge className="bg-brand text-[0.6rem] text-brand-foreground">
                        {t("calc.compareActive")}
                      </Badge>
                    ) : null}
                    {lowest ? (
                      <Badge variant="secondary" className="text-[0.6rem]">
                        {t("calc.compareLowest")}
                      </Badge>
                    ) : null}
                    <Badge variant="outline" className="text-[0.6rem] uppercase tracking-wide">
                      {entry.model.kind}
                    </Badge>
                  </div>
                  <div className="mt-2.5 flex items-start gap-2.5">
                    <ModelIcon
                      vendorId={entry.model.provider}
                      name={entry.model.provider}
                      size={32}
                      decorative
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{entry.model.displayName}</h3>
                      <p className="mt-0.5 truncate font-mono text-[0.65rem] text-muted-foreground">
                        {entry.model.provider}/{entry.model.id}
                      </p>
                    </div>
                  </div>
                </div>
                {entry.active ? null : (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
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
                      title={t("calc.compareRemove", { name: entry.model.displayName })}
                      aria-label={t("calc.compareRemove", { name: entry.model.displayName })}
                      onClick={() => onRemove(modelKey(entry.model))}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>

              <div>
                <p className="text-[0.65rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                  {t("calc.totalPerTurn")}
                </p>
                <p className="price-figure mt-0.5 text-[1.7rem] font-semibold leading-tight tracking-tight">
                  {formatCurrency(total, entry.result.displayCurrency)}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted/70" aria-hidden="true">
                  <span
                    className={"block h-full rounded-full transition-[width] duration-300 " + barTone}
                    style={{ width: barWidth + "%" }}
                  />
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-border/60 pt-3 text-xs">
                <div>
                  <dt className="text-muted-foreground">{t("calc.inputCost")}</dt>
                  <dd className="price-figure mt-0.5 font-medium">
                    {formatCurrency(entry.result.metrics.inputCost, entry.result.displayCurrency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t("calc.outputCost")}</dt>
                  <dd className="price-figure mt-0.5 font-medium">
                    {formatCurrency(entry.result.metrics.outputCost, entry.result.displayCurrency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t("calc.mixedInput")}</dt>
                  <dd className="price-figure mt-0.5 font-medium">
                    {formatCurrency(entry.result.metrics.mixedInputPricePer1M, entry.result.displayCurrency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t("calc.maxContextFact")}</dt>
                  <dd className="price-figure mt-0.5 font-medium">
                    {entry.model.maxContextTokens
                      ? formatTokens(entry.model.maxContextTokens) + " " + t("model.tokensUnit")
                      : "—"}
                  </dd>
                </div>
              </dl>

              <p className="mt-auto truncate border-t border-border/50 pt-2 text-[0.65rem] text-muted-foreground">
                <span className="font-medium text-foreground/65">{t("calc.appliedTier")}:</span>{" "}
                {appliedTierLabel(entry.result, t)}
              </p>
            </article>
          );
        })}

        {peers.length === 0 ? (
          <button
            type="button"
            onClick={onFocusAdd}
            disabled={!onFocusAdd}
            className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/25 p-5 text-center text-muted-foreground transition-colors hover:border-brand/50 hover:bg-card/45 hover:text-foreground disabled:pointer-events-none"
          >
            <span className="flex size-9 items-center justify-center rounded-full border border-border bg-background">
              <PlusIcon className="size-4" aria-hidden="true" />
            </span>
            <span className="text-sm font-medium text-foreground">{t("calc.compareAddSearch")}</span>
            <span className="max-w-56 text-xs">{t("calc.compareEmptyHint")}</span>
          </button>
        ) : null}
      </div>

      {suggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <span className="text-xs text-muted-foreground">{t("calc.compareSuggest")}</span>
          {suggestions.map((suggestion) => {
            const key = suggestion.provider + "/" + suggestion.id;
            return (
              <Button
                key={key}
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full bg-background/70"
                onClick={() => onAdd(key)}
              >
                <PlusIcon aria-hidden="true" />
                {suggestion.displayName}
              </Button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
