import { AlertTriangleIcon, ExternalLinkIcon, ScaleIcon } from "lucide-react";
import { useMemo } from "react";
import { Link, useParams } from "react-router";
import { ModelIcon } from "@/components/model-icon";
import { ModelIdentity } from "@/components/model-identity";
import { PriceExplorer } from "@/components/price-explorer";
import { ErrorPanel, EmptyPanel, LoadingPanel } from "@/components/state-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadMeta, loadModel } from "@/data/catalog";
import { useInitialSiteData } from "@/data/site-data-context";
import { normalizeModelConfig, resolveTierLines } from "@/pricing/pricing";
import { useI18n } from "@/i18n";
import { formatCurrency, formatDate, formatTimeTierWindow, formatTokens } from "@/lib/format";
import { calculatorPath, parseRoute } from "@/lib/routes";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

export function ModelPage() {
  const { t } = useI18n();
  const params = useParams();
  const route = parseRoute("/models/" + (params["*"] || ""));
  const provider = route.name === "detail" ? route.provider : "";
  const id = route.name === "detail" ? route.id : "";

  const initial = useInitialSiteData();
  const initialModel =
    initial?.model && initial.model.provider === provider && initial.model.id === id
      ? initial.model
      : undefined;
  const modelState = useAsyncData(
    () => (provider && id ? loadModel(provider, id) : Promise.resolve(null)),
    [provider, id],
    initialModel,
  );
  const titleName =
    modelState.data?.displayName ?? (route.name === "detail" ? provider + "/" + id : t("model.notFound"));
  usePageMeta(titleName + " — JixoAI Models", t("model.metaDescription"));
  const metaState = useAsyncData(loadMeta, [], initial?.meta);
  const sourceUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const source of metaState.data?.sources || []) {
      if (source.url) map.set(source.id, source.url);
    }
    return map;
  }, [metaState.data]);

  if (route.name !== "detail") {
    return (
      <EmptyPanel title={t("model.notFound")} action={<Link className={buttonVariants({ variant: "outline" })} to="/models/">{t("common.browseModels")}</Link>}>
        {t("model.notFoundRoute")}
      </EmptyPanel>
    );
  }
  if (modelState.status === "loading") {
    return <LoadingPanel label={t("model.loading")} rows={4} />;
  }
  if (modelState.status === "error") {
    return <ErrorPanel title={t("model.loadError")} error={modelState.error ?? new Error("Unknown error")} onRetry={modelState.retry} />;
  }
  const model = modelState.data;
  if (!model) {
    return (
      <EmptyPanel title={t("model.notFound")} action={<Link className={buttonVariants({ variant: "outline" })} to="/models/">{t("common.browseModels")}</Link>}>
        {t("model.notFoundBody", { provider, id })}
      </EmptyPanel>
    );
  }

  const normalized = normalizeModelConfig(model, { custom: false }).model;
  const tierLines = normalized ? resolveTierLines(normalized) : [];
  const pricing = model.pricing;
  const baseline = pricing?.baseline;
  const timeTiers = pricing?.timeTiers ?? [];
  const defaultTimeTier = timeTiers.find((tier) => tier.default) ?? timeTiers[0] ?? null;
  const baselineIsOffPeak = defaultTimeTier?.id === "off-peak";
  const currency = pricing?.currency || "USD";
  const priced = Boolean(baseline && (baseline.input != null || baseline.output != null));
  const caps = model.capabilities || {};

  return (
    <article className="space-y-6">
      <nav aria-label={t("common.breadcrumb")} className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li><Link className="hover:text-foreground" to="/models/">{t("nav.models")}</Link></li>
          <li aria-hidden="true">/</li>
          <li className="truncate font-mono text-xs">{model.provider}</li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="min-w-0 text-foreground">
            <ModelIdentity model={model} size={16} />
          </li>
        </ol>
      </nav>

      <Card>
        <CardHeader>
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <ModelIcon
                iconName={model.iconName}
                vendorId={model.vendor}
                name={model.vendor ?? model.provider}
                size={48}
                priority
                decorative
                className="shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{model.kind}</span>
                  {model.family ? <span>{model.family}</span> : null}
                  {!priced ? <Badge variant="destructive">{t("model.unpriced")}</Badge> : null}
                </div>
                <h1 className="mt-2 break-words text-xl font-semibold tracking-tight sm:text-2xl md:text-3xl">{model.displayName}</h1>
                <p className="mt-1 truncate font-mono text-sm text-muted-foreground" dir="ltr">{model.provider}/{model.id}</p>
              </div>
            </div>
            <div className="flex shrink-0">
              <Link
                to={calculatorPath({ model: model.provider + "/" + model.id })}
                className={buttonVariants({ variant: "secondary", className: "h-11 w-full sm:w-auto" })}
              >
                <ScaleIcon aria-hidden="true" />
                {t("model.calcCost")}
              </Link>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 pt-1">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Fact
              label={t("model.contextWindow")}
              value={caps.contextWindow ? formatTokens(caps.contextWindow) + " " + t("model.tokensUnit") : "—"}
            />
            <Fact
              label={t("model.maxOutput")}
              value={caps.maxOutput ? formatTokens(caps.maxOutput) + " " + t("model.tokensUnit") : "—"}
            />
            <Fact label={t("model.released")} value={formatDate(caps.releaseDate)} />
            <Fact label={t("model.knowledgeCutoff")} value={formatDate(caps.knowledgeCutoff)} />
          </div>
          <div className="space-y-3 pt-1">
            <h2 className="text-sm font-medium">{t("model.capabilities")}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Fact label={t("model.inputModalities")} value={(caps.modalities?.input || []).join(", ") || "—"} />
              <Fact label={t("model.outputModalities")} value={(caps.modalities?.output || []).join(", ") || "—"} />
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {caps.reasoning ? <span>{t("model.reasoning")}</span> : null}
              {caps.toolCall ? <span>{t("model.toolCall")}</span> : null}
              {caps.structuredOutput ? <span>{t("model.structuredOutput")}</span> : null}
              {caps.webSearch ? <span>{t("model.webSearch")}</span> : null}
              {caps.systemMessages ? <span>{t("model.systemMessages")}</span> : null}
              {caps.midConversationSystemMessages ? <span>{t("model.midConversationSystemMessages")}</span> : null}
              {caps.attachment ? <span>{t("model.attachment")}</span> : null}
              {caps.temperature ? <span>{t("model.temperature")}</span> : null}
              {caps.openWeights ? <span>{t("model.openWeights")}</span> : null}
            </div>
            {caps.reasoning && (caps.reasoningModes?.length || caps.reasoningEffort || caps.reasoningBudget) ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {caps.reasoningModes?.length ? (
                  <Fact
                    label={t("model.reasoningModes")}
                    value={caps.reasoningModes.map((mode) => mode === "toggle" ? t("model.reasoningMode.toggle") : mode === "effort" ? t("model.reasoningMode.effort") : mode === "budget_tokens" ? t("model.reasoningMode.budget_tokens") : mode).join(", ")}
                  />
                ) : null}
                {caps.reasoningEffort?.values?.length ? (
                  <Fact
                    label={t("model.reasoningEffort")}
                    value={
                      caps.reasoningEffort.default
                        ? t("model.reasoningEffortSummary", {
                            levels: caps.reasoningEffort.values.join(", "),
                            default: caps.reasoningEffort.default,
                          })
                        : t("model.reasoningEffortValues", { levels: caps.reasoningEffort.values.join(", ") })
                    }
                  />
                ) : null}
                {caps.reasoningBudget ? (
                  <Fact
                    label={t("model.reasoningBudget")}
                    value={
                      caps.reasoningBudget.min !== undefined && caps.reasoningBudget.max !== undefined
                        ? t("model.reasoningBudgetSummary", {
                            min: String(caps.reasoningBudget.min),
                            max: String(caps.reasoningBudget.max),
                          })
                        : caps.reasoningBudget.max !== undefined
                          ? t("model.reasoningBudgetMin", { max: String(caps.reasoningBudget.max) })
                          : t("model.reasoningBudgetMax", { min: String(caps.reasoningBudget.min) })
                    }
                  />
                ) : null}
              </div>
            ) : null}
            {model.subcategories?.length ? (
              <p className="text-xs text-muted-foreground">
                {t("model.subcategories")}: {model.subcategories.join(", ")}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {priced && normalized ? <PriceExplorer key={normalized.key} model={normalized} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("model.pricing")}</CardTitle>
        </CardHeader>
        <CardContent className="min-w-0 space-y-5">
          {!priced ? (
            <Alert>
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>{t("model.noBaseline")}</AlertTitle>
              <AlertDescription>{t("model.noBaselineDesc")}</AlertDescription>
            </Alert>
          ) : null}

          <Table>
            <TableCaption>
              {baselineIsOffPeak
                ? t("model.offPeakCaption", { model: model.displayName })
                : t("model.baselineCaption", { model: model.displayName })}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{t("model.line")}</TableHead>
                <TableHead className="text-end">{t("model.input")}</TableHead>
                <TableHead className="text-end">{t("model.output")}</TableHead>
                <TableHead className="text-end">{t("model.cacheRead")}</TableHead>
                <TableHead className="text-end">{t("model.cacheWrite")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">
                  {baselineIsOffPeak ? t("model.offPeakBaseline") : t("model.baseline")}
                </TableCell>
                <TableCell className="price-figure text-end">{formatCurrency(baseline?.input ?? null, currency)}</TableCell>
                <TableCell className="price-figure text-end">{formatCurrency(baseline?.output ?? null, currency)}</TableCell>
                <TableCell className="price-figure text-end">{formatCurrency(baseline?.cacheRead ?? null, currency)}</TableCell>
                <TableCell className="price-figure text-end">{formatCurrency(baseline?.cacheWrite ?? null, currency)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>

          {timeTiers.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">
                {t("model.timeTierNote", {
                  offPeak: baselineIsOffPeak ? " " + t("model.offPeak") : "",
                })}
              </p>
              <Table>
                <TableCaption>
                  {t("model.timeTierCaption", { model: model.displayName })}
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("model.tier")}</TableHead>
                    <TableHead className="text-end">{t("model.input")}</TableHead>
                    <TableHead className="text-end">{t("model.output")}</TableHead>
                    <TableHead className="text-end">{t("model.cacheRead")}</TableHead>
                    <TableHead className="text-end">{t("model.cacheWrite")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {timeTiers.map((tier) => (
                    <TableRow key={tier.id}>
                      <TableCell className="font-medium">
                        {tier.id === "off-peak"
                          ? t("model.offPeak")
                          : tier.id === "peak"
                            ? t("model.peak")
                            : tier.id}
                        {tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : ""}
                        {tier.default ? " " + t("model.defaultSuffix") : ""}
                      </TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(tier.prices.input ?? null, currency)}</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(tier.prices.output ?? null, currency)}</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(tier.prices.cacheRead ?? null, currency)}</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(tier.prices.cacheWrite ?? null, currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {timeTiers.map((tier) => (
                  <li key={tier.id}>
                    {tier.id === "off-peak" ? t("model.offPeak") : tier.id === "peak" ? t("model.peak") : tier.id}
                    {(tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier + " " : "") +
                      t("model.window") +
                      ": " +
                      formatTimeTierWindow(tier.window)}
                  </li>
                ))}
              </ul>
              {pricing?.sourceUrl ? (
                <a
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                  href={pricing.sourceUrl}
                >
                  {t("model.officialSource")}
                  <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                </a>
              ) : null}
            </>
          ) : null}

          {tierLines.length > 0 ? (
            <Table>
              <TableCaption>{t("model.contextTierCaption")}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("model.contextTier")}</TableHead>
                  <TableHead className="text-end">{t("model.input")}</TableHead>
                  <TableHead className="text-end">{t("model.output")}</TableHead>
                  <TableHead className="text-end">{t("model.cacheRead")}</TableHead>
                  <TableHead className="text-end">{t("model.cacheWrite")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tierLines.map((tier) => (
                  <TableRow key={tier.minContextTokens}>
                    <TableCell>{t("model.atLeastTokens", { tokens: formatTokens(tier.minContextTokens) })}</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.input, currency)}</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.output, currency)}</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.cacheRead, currency)}</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.cacheWrite, currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : timeTiers.length > 0 ? (
            <p className="text-sm text-muted-foreground">{t("model.noContextTiers")}</p>
          ) : (
            <p className="text-sm text-muted-foreground">{t("model.noTiers")}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("model.provenance")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(model.sources || []).length === 0 ? <p className="text-muted-foreground">{t("model.noSources")}</p> : null}
          {(model.sources || []).map((source) => {
            const url = sourceUrls.get(source);
            return url ? (
              <a key={source} className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground" href={url}>
                {source}
                <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
              </a>
            ) : (
              <p key={source} className="text-muted-foreground">{source}</p>
            );
          })}
          {model.pricing?.source ? (
            <p className="pt-2 text-xs text-muted-foreground">{t("model.pricingSource", { source: model.pricing.source })}</p>
          ) : null}
        </CardContent>
      </Card>

    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-0.5 py-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-medium">{value}</p>
    </div>
  );
}
