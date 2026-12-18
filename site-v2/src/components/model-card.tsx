import { ArrowUpRightIcon } from "lucide-react";
import { Link } from "react-router";
import { ModelIcon } from "@/components/model-icon";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SearchIndexRow } from "@/data/types";
import { useI18n } from "@/i18n";
import { formatCurrency, formatTokens } from "@/lib/format";
import { modelPath } from "@/lib/routes";

export function ModelCard({ model }: { model: SearchIndexRow }) {
  const { t } = useI18n();
  const priced = Boolean(model.pricing && (model.pricing.input != null || model.pricing.output != null));
  const timingParts: string[] = [];
  const contextTiers = model.pricing?.tierCount ?? 0;
  const timeTiers = model.pricing?.timeTierCount ?? 0;
  if (contextTiers > 0) {
    timingParts.push(
      contextTiers === 1 ? t("model.cardTierOne") : t("model.cardTierMany", { count: contextTiers }),
    );
  }
  if (timeTiers > 0) timingParts.push(t("model.cardTimeOfDay"));
  const tierLabel = !priced
    ? t("model.unpriced")
    : timingParts.length > 0
      ? timingParts.join(" · ")
      : t("model.cardBaselineOnly");
  const offPeakDefault = model.pricing?.defaultTimeTier === "off-peak";
  return (
    <Link
      to={modelPath(model.provider, model.id)}
      className="group rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="model-card h-full transition-shadow group-hover:ring-foreground/20">
        <CardHeader>
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
            <ModelIcon
              iconName={model.iconName}
              vendorId={model.vendor}
              name={model.vendor ?? model.provider}
              size={32}
              decorative
              className="shrink-0"
            />
            <div className="min-w-0">
              <CardTitle className="line-clamp-2 text-sm leading-snug">{model.displayName}</CardTitle>
              <p className="mt-0.5 truncate font-mono text-[0.6875rem] text-muted-foreground">
                {model.provider}/{model.id}
                {model.releaseDate ? " · " + model.releaseDate : ""}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Badge variant="outline" className="shrink-0 text-[0.625rem] uppercase tracking-wide">
                {model.kind}
              </Badge>
              {model.pricing?.peak ? (
                <Badge variant="secondary" className="shrink-0 text-[0.625rem]">
                  Peak ×{model.pricing.peakMultiplier ?? 2}
                </Badge>
              ) : null}
              <ArrowUpRightIcon
                className="size-3.5 text-muted-foreground transition-colors group-hover:text-foreground"
                aria-hidden="true"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {model.modalities ? (
            <div className="flex flex-wrap items-center gap-1 text-[0.65rem] text-muted-foreground" aria-label={t("model.inputModalities")}>
              {model.modalities.input.map((modality) => (
                <Badge key={"in-" + modality} variant="outline" className="h-5 px-1.5 font-mono text-[0.6rem] uppercase">
                  {modality}
                </Badge>
              ))}
              <span aria-hidden="true">→</span>
              {model.modalities.output.map((modality) => (
                <Badge key={"out-" + modality} variant="secondary" className="h-5 px-1.5 font-mono text-[0.6rem] uppercase">
                  {modality}
                </Badge>
              ))}
            </div>
          ) : null}
          {model.capabilities?.length ? (
            <div className="flex flex-wrap gap-1">
              {model.capabilities.slice(0, 5).map((capability) => (
                <Badge key={capability} variant="secondary" className="h-5 px-1.5 text-[0.6rem] font-normal">
                  {t(
                    capability === "reasoning"
                      ? "model.reasoning"
                      : capability === "toolCall"
                        ? "model.toolCall"
                        : capability === "structuredOutput"
                          ? "model.structuredOutput"
                          : capability === "attachment"
                            ? "model.attachment"
                            : capability === "openWeights"
                              ? "model.openWeights"
                              : "model.temperature",
                  )}
                </Badge>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">{t("calc.context")}</p>
            <p className="price-figure">
              {model.contextWindow
                ? formatTokens(model.contextWindow) + " " + t("model.tokensUnit")
                : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("model.cardPriceTiers")}</p>
            <p className="price-figure">{tierLabel}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {offPeakDefault ? t("calc.offPeakInput") : t("calc.inputPerM")}
            </p>
            <p className="price-figure">
              {priced ? formatCurrency(model.pricing?.input ?? null, "USD") : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {offPeakDefault ? t("calc.offPeakOutput") : t("calc.outputPerM")}
            </p>
            <p className="price-figure">
              {priced ? formatCurrency(model.pricing?.output ?? null, "USD") : "—"}
            </p>
          </div>
          {model.pricing?.peak ? (
            <>
              <div>
                <p className="text-xs text-muted-foreground">{t("calc.peakInputPerM")}</p>
                <p className="price-figure">{formatCurrency(model.pricing.peak.input ?? null, "USD")}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("calc.peakOutputPerM")}</p>
                <p className="price-figure">{formatCurrency(model.pricing.peak.output ?? null, "USD")}</p>
              </div>
            </>
          ) : null}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
