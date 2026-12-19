import { ArrowRightLeftIcon, PlusIcon, XIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { ModelIcon } from "@/components/model-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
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
  onAdd,
  onRemove,
  onPromote,
}: {
  activeModel: NormalizedModel;
  peers: NormalizedModel[];
  loading: boolean;
  options: CostOptions;
  suggestions: SearchIndexRow[];
  onAdd: (key: string) => void;
  onRemove: (key: string) => void;
  onPromote: (model: NormalizedModel) => void;
}) {
  const { t } = useI18n();
  const entries: CompareEntry[] = [activeModel, ...peers].map((model, index) => ({
    model,
    result: calcModelCost(model, optionsForModel(model, options)),
    active: index === 0,
  }));
  const lowestTotal = Math.min(...entries.map((entry) => entry.result.metrics.totalCost));
  const columns = entries.length;

  const metrics: Array<{
    key: string;
    label: string;
    render: (entry: CompareEntry) => ReactNode;
  }> = [
    {
      key: "total",
      label: t("calc.totalPerTurn"),
      render: (entry) => {
        const lowest = entry.result.metrics.totalCost <= lowestTotal + 1e-12;
        return (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <span className="price-figure text-base font-semibold">
              {formatCurrency(entry.result.metrics.totalCost, entry.result.displayCurrency)}
            </span>
            {lowest ? (
              <Badge variant="secondary" className="text-[0.6rem]">
                {t("calc.compareLowest")}
              </Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "input",
      label: t("calc.inputCost"),
      render: (entry) => formatCurrency(entry.result.metrics.inputCost, entry.result.displayCurrency),
    },
    {
      key: "output",
      label: t("calc.outputCost"),
      render: (entry) => formatCurrency(entry.result.metrics.outputCost, entry.result.displayCurrency),
    },
    {
      key: "mixed",
      label: t("calc.mixedInput"),
      render: (entry) => formatCurrency(entry.result.metrics.mixedInputPricePer1M, entry.result.displayCurrency),
    },
    {
      key: "input1m",
      label: t("calc.inputPerM"),
      render: (entry) => formatCurrency(entry.result.money.miss, entry.result.displayCurrency),
    },
    {
      key: "output1m",
      label: t("calc.outputPerM"),
      render: (entry) => formatCurrency(entry.result.money.out, entry.result.displayCurrency),
    },
    {
      key: "cacheHit1m",
      label: t("calc.cacheHitPerM"),
      render: (entry) => formatCurrency(entry.result.money.hit, entry.result.displayCurrency),
    },
    {
      key: "tier",
      label: t("calc.appliedTier"),
      render: (entry) => <span className="text-xs text-muted-foreground">{appliedTierLabel(entry.result, t)}</span>,
    },
    {
      key: "maxContext",
      label: t("calc.maxContextFact"),
      render: (entry) =>
        entry.model.maxContextTokens
          ? formatTokens(entry.model.maxContextTokens) + " " + t("model.tokensUnit")
          : "—",
    },
  ];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>{t("calc.compareTitle")}</CardTitle>
            <CardDescription>{t("calc.compareDesc")}</CardDescription>
          </div>
          <Badge variant="outline" className="price-figure shrink-0">
            {columns} / 4
          </Badge>
        </div>
        {loading ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t("calc.compareLoading")}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="min-w-0 space-y-4">
        <ScrollArea
          orientation="horizontal"
          className="w-full rounded-xl border border-border bg-background/30"
          contentClassName="min-w-full"
        >
          <div
            className="grid w-full"
            style={{
              gridTemplateColumns: "8.5rem repeat(" + columns + ", minmax(10.5rem, 1fr))",
              minWidth: 8.5 + columns * 10.5 + "rem",
            }}
          >
            <div className="sticky inset-inline-start-0 z-10 flex items-end border-b border-border/70 bg-card/95 px-3 py-2.5 text-[0.65rem] font-medium uppercase tracking-[0.08em] text-muted-foreground backdrop-blur">
              {t("calc.compareMetricLabel")}
            </div>
            {entries.map((entry) => (
              <div
                key={modelKey(entry.model)}
                className={
                  "min-w-0 border-b border-border/70 p-3 " +
                  (entry.active ? "bg-brand-muted/40" : "")
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                      {entry.active ? (
                        <Badge className="bg-brand text-brand-foreground text-[0.6rem]">
                          {t("calc.compareActive")}
                        </Badge>
                      ) : null}
                      <Badge variant="outline" className="text-[0.6rem] uppercase tracking-wide">
                        {entry.model.kind}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <ModelIcon
                        vendorId={entry.model.provider}
                        name={entry.model.provider}
                        size={24}
                        decorative
                        className="shrink-0"
                      />
                      <p className="line-clamp-2 text-sm font-semibold leading-snug">{entry.model.displayName}</p>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[0.65rem] text-muted-foreground">
                      {entry.model.provider}/{entry.model.id}
                    </p>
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
              </div>
            ))}

            {metrics.map((metric) => (
              <Fragment key={metric.key}>
                <div className="sticky inset-inline-start-0 z-10 flex items-center border-b border-border/60 bg-card/95 px-3 py-2 text-xs text-muted-foreground backdrop-blur last:border-b-0">
                  {metric.label}
                </div>
                {entries.map((entry) => (
                  <div
                    key={metric.key + ":" + modelKey(entry.model)}
                    className={
                      "flex items-center justify-end border-b border-border/60 px-3 py-2 text-end text-sm " +
                      (entry.active ? "bg-brand-muted/20" : "")
                    }
                  >
                    <span className={metric.key === "total" ? "" : "price-figure"}>{metric.render(entry)}</span>
                  </div>
                ))}
              </Fragment>
            ))}
          </div>
        </ScrollArea>

        <div className="flex flex-wrap items-center gap-2">
          {peers.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("calc.compareEmptyHint")}</p>
          ) : null}
          {suggestions.length > 0 ? (
            <>
              <span className="text-xs text-muted-foreground">{t("calc.compareSuggest")}</span>
              {suggestions.map((suggestion) => {
                const key = suggestion.provider + "/" + suggestion.id;
                return (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onAdd(key)}
                  >
                    <PlusIcon aria-hidden="true" />
                    {suggestion.displayName}
                  </Button>
                );
              })}
            </>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
