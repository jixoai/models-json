import { AlertTriangleIcon, CalculatorIcon, ExternalLinkIcon } from "lucide-react";
import { useMemo } from "react";
import { Link, useParams } from "react-router";
import { ModelIcon } from "@/components/model-icon";
import { ErrorPanel, EmptyPanel, LoadingPanel } from "@/components/state-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadMeta, loadModel } from "@/data/catalog";
import { normalizeModelConfig, resolveTierLines } from "@/pricing/pricing";
import { formatContext, formatCurrency, formatDate, formatTimeTierWindow, formatTokens } from "@/lib/format";
import { calculatorPath, parseRoute } from "@/lib/routes";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

export function ModelPage() {
  const params = useParams();
  const route = parseRoute("/models/" + (params["*"] || ""));
  const provider = route.name === "detail" ? route.provider : "";
  const id = route.name === "detail" ? route.id : "";

  const modelState = useAsyncData(
    () => (provider && id ? loadModel(provider, id) : Promise.resolve(null)),
    [provider, id],
  );
  const titleName =
    modelState.data?.displayName ?? (route.name === "detail" ? provider + "/" + id : "Model not found");
  usePageMeta(
    titleName + " — models-json",
    "Parameters, context window, capabilities and published prices for this model.",
  );
  const metaState = useAsyncData(loadMeta, []);
  const sourceUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const source of metaState.data?.sources || []) {
      if (source.url) map.set(source.id, source.url);
    }
    return map;
  }, [metaState.data]);

  if (route.name !== "detail") {
    return (
      <EmptyPanel title="Model not found" action={<Link className={buttonVariants({ variant: "outline" })} to="/models/">Browse models</Link>}>
        The URL does not contain a provider and model id.
      </EmptyPanel>
    );
  }
  if (modelState.status === "loading") {
    return <LoadingPanel label="Loading model details" rows={4} />;
  }
  if (modelState.status === "error") {
    return <ErrorPanel title="Could not load this model" error={modelState.error ?? new Error("Unknown error")} onRetry={modelState.retry} />;
  }
  const model = modelState.data;
  if (!model) {
    return (
      <EmptyPanel title="Model not found" action={<Link className={buttonVariants({ variant: "outline" })} to="/models/">Browse models</Link>}>
        No catalog entry matches {provider}/{id}. The id may have changed, or the model may not be in this snapshot.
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
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li><Link className="hover:text-foreground" to="/models/">Models</Link></li>
          <li aria-hidden="true">/</li>
          <li className="truncate font-mono text-xs">{model.provider}</li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="truncate text-foreground">{model.displayName}</li>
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
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[0.625rem] uppercase tracking-wide">{model.kind}</Badge>
                  {model.family ? <Badge variant="secondary">{model.family}</Badge> : null}
                  {!priced ? <Badge variant="destructive">Unpriced</Badge> : null}
                </div>
                <h1 className="mt-2 break-words text-xl font-semibold tracking-tight sm:text-2xl md:text-3xl">{model.displayName}</h1>
                <p className="mt-1 truncate font-mono text-sm text-muted-foreground">{model.provider}/{model.id}</p>
              </div>
            </div>
            <div className="flex shrink-0">
              <Link
                to={calculatorPath({ model: model.provider + "/" + model.id })}
                className={buttonVariants({ variant: "secondary", className: "h-11 w-full sm:w-auto" })}
              >
                <CalculatorIcon aria-hidden="true" />
                Calculate cost
              </Link>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Fact label="Context window" value={formatContext(caps.contextWindow)} />
          <Fact label="Max output" value={caps.maxOutput ? formatTokens(caps.maxOutput) + " tokens" : "—"} />
          <Fact label="Released" value={formatDate(caps.releaseDate)} />
          <Fact label="Knowledge cutoff" value={formatDate(caps.knowledgeCutoff)} />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <Card>
          <CardHeader>
            <CardTitle>Capabilities</CardTitle>
            <CardDescription>Published capabilities from the catalog snapshot.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Fact label="Input modalities" value={(caps.modalities?.input || []).join(", ") || "—"} />
              <Fact label="Output modalities" value={(caps.modalities?.output || []).join(", ") || "—"} />
            </div>
            <div className="flex flex-wrap gap-2">
              {caps.reasoning ? <Badge variant="secondary">Reasoning</Badge> : null}
              {caps.toolCall ? <Badge variant="secondary">Tool calling</Badge> : null}
              {caps.structuredOutput ? <Badge variant="secondary">Structured output</Badge> : null}
              {caps.attachment ? <Badge variant="secondary">Attachments</Badge> : null}
              {caps.temperature ? <Badge variant="secondary">Temperature</Badge> : null}
              {caps.openWeights ? <Badge variant="secondary">Open weights</Badge> : null}
            </div>
            {model.subcategories?.length ? (
              <div>
                <p className="text-xs text-muted-foreground">Subcategories</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {model.subcategories.map((subcategory) => (
                    <Badge key={subcategory} variant="outline">{subcategory}</Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Provenance</CardTitle>
            <CardDescription>Sources attached to this catalog entry.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(model.sources || []).length === 0 ? <p className="text-muted-foreground">No sources recorded.</p> : null}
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
              <p className="pt-2 text-xs text-muted-foreground">Pricing source: {model.pricing.source}</p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pricing</CardTitle>
          <CardDescription>
            Prices per 1,000,000 tokens in {currency}. Context tiers apply when the context size is at or above the threshold.
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0 space-y-5">
          {!priced ? (
            <Alert>
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>No baseline price in this snapshot</AlertTitle>
              <AlertDescription>
                This model is browsable, but the snapshot has no published input or output price.
              </AlertDescription>
            </Alert>
          ) : null}

          <Table>
            <TableCaption>
              {baselineIsOffPeak
                ? "Off-peak baseline price line for " + model.displayName + "."
                : "Baseline price line for " + model.displayName + "."}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Line</TableHead>
                <TableHead className="text-end">Input</TableHead>
                <TableHead className="text-end">Output</TableHead>
                <TableHead className="text-end">Cache read</TableHead>
                <TableHead className="text-end">Cache write</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">
                  {baselineIsOffPeak ? "Off-peak baseline" : "Baseline"}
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
                Official time-of-day pricing is published. The baseline above is the default
                {baselineIsOffPeak ? " off-peak" : ""} line; the peak line applies during the
                published window.
              </p>
              <Table>
                <TableCaption>
                  Official time-of-day tiers for {model.displayName}. Prices are per 1,000,000
                  tokens.
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tier</TableHead>
                    <TableHead className="text-end">Input</TableHead>
                    <TableHead className="text-end">Output</TableHead>
                    <TableHead className="text-end">Cache read</TableHead>
                    <TableHead className="text-end">Cache write</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {timeTiers.map((tier) => (
                    <TableRow key={tier.id}>
                      <TableCell className="font-medium">
                        {tier.id === "off-peak"
                          ? "Off-peak"
                          : tier.id === "peak"
                            ? "Peak"
                            : tier.id}
                        {tier.multiplier && tier.multiplier !== 1 ? " · ×" + tier.multiplier : ""}
                        {tier.default ? " (default)" : ""}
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
                    {tier.id === "off-peak" ? "Off-peak" : tier.id === "peak" ? "Peak" : tier.id}
                    {(tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
                      " window: " +
                      formatTimeTierWindow(tier.window)}
                  </li>
                ))}
              </ul>
              {pricing?.sourceUrl ? (
                <a
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                  href={pricing.sourceUrl}
                >
                  Official pricing source
                  <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                </a>
              ) : null}
            </>
          ) : null}

          {tierLines.length > 0 ? (
            <Table>
              <TableCaption>
                Effective price line at each context threshold. A blank tier field inherits the baseline.
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Context tier</TableHead>
                  <TableHead className="text-end">Input</TableHead>
                  <TableHead className="text-end">Output</TableHead>
                  <TableHead className="text-end">Cache read</TableHead>
                  <TableHead className="text-end">Cache write</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tierLines.map((tier) => (
                  <TableRow key={tier.minContextTokens}>
                    <TableCell>≥ {formatTokens(tier.minContextTokens)} tokens</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.input, currency)}</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.output, currency)}</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.cacheRead, currency)}</TableCell>
                    <TableCell className="price-figure text-end">{formatCurrency(tier.line.cacheWrite, currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : timeTiers.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              No context-size tiers; official time-of-day tiers are listed above.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">No catalog price tiers are published for this model.</p>
          )}
        </CardContent>
      </Card>
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm">{value}</p>
    </div>
  );
}
