import { ArrowUpRightIcon } from "lucide-react";
import { Link } from "react-router";
import { ModelIcon } from "@/components/model-icon";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SearchIndexRow } from "@/data/types";
import { useI18n } from "@/i18n";
import { formatCurrency, formatTokens } from "@/lib/format";
import { modelPath } from "@/lib/routes";

const CAPABILITY_KEYS: Record<string, string> = {
  reasoning: "model.reasoning",
  reasoningEffort: "model.reasoningEffort",
  toolCall: "model.toolCall",
  structuredOutput: "model.structuredOutput",
  webSearch: "model.webSearch",
  systemMessages: "model.systemMessages",
  midConversationSystemMessages: "model.midConversationSystemMessages",
  attachment: "model.attachment",
  openWeights: "model.openWeights",
  temperature: "model.temperature",
};

export function ModelCard({
  model,
  layout = "grid",
}: {
  model: SearchIndexRow;
  layout?: "grid" | "row";
}) {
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
      ? timingParts.join(", ")
      : t("model.cardBaselineOnly");
  const offPeakDefault = model.pricing?.defaultTimeTier === "off-peak";
  const currency = model.pricing?.currency || "USD";

  const header = (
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
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[0.6875rem] text-muted-foreground">
          <span>{model.provider}/{model.id}</span>
          {model.releaseDate ? <span className="font-sans">{model.releaseDate}</span> : null}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-[0.625rem] text-muted-foreground">{model.kind}</span>
        {model.pricing?.peak ? (
          <span className="text-[0.625rem] text-muted-foreground">
            Peak ×{model.pricing.peakMultiplier ?? 2}
          </span>
        ) : null}
        <ArrowUpRightIcon
          className="size-3.5 text-muted-foreground transition-colors group-hover:text-foreground"
          aria-hidden="true"
        />
      </div>
    </div>
  );

  const modalities = model.modalities ? (
    <div className="flex flex-wrap items-center gap-x-2 text-[0.65rem] text-muted-foreground" aria-label={t("model.inputModalities")}>
      <span>{model.modalities.input.join(", ")}</span>
      <span aria-hidden="true">→</span>
      <span>{model.modalities.output.join(", ")}</span>
    </div>
  ) : null;

  const capabilities = model.capabilities?.length ? (
    <p className="text-[0.65rem] text-muted-foreground">
      {model.capabilities.slice(0, 9).map((capability) => t(CAPABILITY_KEYS[capability] || "model.temperature")).join(", ")}
    </p>
  ) : null;

  const stats = (
    <>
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
          {priced ? formatCurrency(model.pricing?.input ?? null, currency) : "—"}
        </p>
      </div>
      <div>
        <p className="text-xs text-muted-foreground">
          {offPeakDefault ? t("calc.offPeakOutput") : t("calc.outputPerM")}
        </p>
        <p className="price-figure">
          {priced ? formatCurrency(model.pricing?.output ?? null, currency) : "—"}
        </p>
      </div>
      {model.pricing?.peak ? (
        <>
          <div>
            <p className="text-xs text-muted-foreground">{t("calc.peakInputPerM")}</p>
            <p className="price-figure">{formatCurrency(model.pricing.peak.input ?? null, currency)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">{t("calc.peakOutputPerM")}</p>
            <p className="price-figure">{formatCurrency(model.pricing.peak.output ?? null, currency)}</p>
          </div>
        </>
      ) : null}
    </>
  );

  if (layout === "row") {
    return (
      <Link
        to={modelPath(model.provider, model.id)}
        className="group block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Card className="model-card transition-shadow group-hover:ring-foreground/20">
          <CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:gap-6">
            <div className="min-w-0 flex-1 space-y-2">
              {header}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {modalities}
                {capabilities}
              </div>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-x-5 gap-y-2 border-t border-border/60 pt-3 text-sm sm:grid-cols-4 md:w-[25rem] md:grid-cols-2 md:border-s md:border-t-0 md:ps-5 md:pt-0  xl:grid-cols-4">
              {stats}
            </div>
          </CardContent>
        </Card>
      </Link>
    );
  }

  return (
    <Link
      to={modelPath(model.provider, model.id)}
      className="group rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="model-card h-full transition-shadow group-hover:ring-foreground/20">
        <CardHeader>{header}</CardHeader>
        <CardContent className="space-y-3">
          {modalities}
          {capabilities}
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">{stats}</div>
        </CardContent>
      </Card>
    </Link>
  );
}
