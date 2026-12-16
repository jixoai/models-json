import { AlertTriangleIcon, CalculatorIcon, RefreshCwIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { CostCurve } from "@/components/cost-curve";
import { ErrorPanel, EmptyPanel, LoadingPanel } from "@/components/state-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadMeta, loadModel, loadSearchIndex } from "@/data/catalog";
import type { SearchIndexRow } from "@/data/types";
import { formatCurrency, formatTokens } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";
import {
  calcModelCost,
  normalizeModelConfig,
  tierBoundaryRows,
  type PricingMode,
} from "@/pricing/pricing";
import { searchNames } from "@/search/name-search";

const currencyOptions = [
  { value: "USD", label: "USD" },
  { value: "CNY", label: "CNY" },
];

function keyOf(model: SearchIndexRow): string {
  return model.provider + "/" + model.id;
}

function splitKey(key: string): { provider: string; id: string } | null {
  const index = key.indexOf("/");
  if (index <= 0 || index === key.length - 1) return null;
  return { provider: key.slice(0, index), id: key.slice(index + 1) };
}

function numberValue(value: string, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function appliedTierLabel(result: ReturnType<typeof calcModelCost>): string {
  const tier = result.prices.appliedTier;
  if (!tier) return "Baseline";
  if (tier.kind === "catalog-tier") return "≥ " + formatTokens(tier.minContextTokens) + " tokens tier";
  return (
    "> " +
    formatTokens(tier.minContextTokens) +
    " tokens · ×" +
    (tier.inputMultiplier ?? 1) +
    " input / ×" +
    (tier.outputMultiplier ?? 1) +
    " output"
  );
}

export function CalculatorPage() {
  usePageMeta(
    "Token price calculator — models-json",
    "Calculate the cost of a model turn from published prices, context size, cache hit rate and output volume.",
  );

  const [params, setParams] = useSearchParams();
  const requestedKey = params.get("model") || "";
  const metaState = useAsyncData(loadMeta, []);
  const [pickerRequested, setPickerRequested] = useState(false);
  const indexState = useAsyncData(
    () => (pickerRequested ? loadSearchIndex() : Promise.resolve(null)),
    [pickerRequested],
  );
  const defaultKey = metaState.data?.featured?.[0] ? keyOf(metaState.data.featured[0]) : "";
  const [modelKey, setModelKey] = useState(requestedKey);
  const [pickerQuery, setPickerQuery] = useState("");

  useEffect(() => {
    if (!modelKey && defaultKey) setModelKey(defaultKey);
  }, [modelKey, defaultKey]);

  useEffect(() => {
    if (requestedKey && requestedKey !== modelKey) setModelKey(requestedKey);
  }, [requestedKey, modelKey]);

  const selected = splitKey(modelKey);
  const modelState = useAsyncData(
    () => (selected ? loadModel(selected.provider, selected.id) : Promise.resolve(null)),
    [selected?.provider, selected?.id],
  );

  const normalized = useMemo(
    () => (modelState.data ? normalizeModelConfig(modelState.data, { custom: false }).model : null),
    [modelState.data],
  );
  const model = normalized;

  const [contextK, setContextK] = useState("200");
  const [hitRatePct, setHitRatePct] = useState("98");
  const [outPerTurnK, setOutPerTurnK] = useState("4");
  const [displayCurrency, setDisplayCurrency] = useState("USD");
  const [fxRate, setFxRate] = useState("7.2");
  const [mode, setMode] = useState<PricingMode>("auto");

  useEffect(() => {
    if (!model) return;
    const maxK = model.maxContextTokens ? model.maxContextTokens / 1000 : 200;
    setContextK(String(Math.min(200, Math.max(1, Math.round(maxK)))));
    setMode("auto");
  }, [model?.key]);

  const modeOptions = useMemo(() => {
    const options = [{ value: "auto", label: "Automatic" }];
    if (model?.tiers.length) options.push({ value: "tiers", label: "Catalog tiers" });
    if (model?.multiplier.enabled) options.push({ value: "multiplier", label: "Long-context multiplier" });
    options.push({ value: "base", label: "Baseline only" });
    return options;
  }, [model]);

  const options = {
    contextK: Math.max(0, numberValue(contextK, 0)),
    hitRatePct: numberValue(hitRatePct, 98),
    outPerTurnK: Math.max(0, numberValue(outPerTurnK, 4)),
    displayCurrency,
    fxRate: numberValue(fxRate, 7.2),
    mode,
  };
  const result = model ? calcModelCost(model, options) : null;
  const rows = model && result ? tierBoundaryRows(model, options) : [];
  const maxContextK = model?.maxContextTokens ? model.maxContextTokens / 1000 : null;
  const contextExceedsMax = Boolean(maxContextK && options.contextK > maxContextK);

  const pickerSource = indexState.data?.models || [];
  const matches = useMemo(() => {
    if (pickerQuery.trim()) return searchNames(pickerSource, pickerQuery, 6).map((entry) => entry.model);
    return metaState.data?.featured?.slice(0, 6) || [];
  }, [pickerSource, pickerQuery, metaState.data]);

  const selectModel = (model: SearchIndexRow) => {
    const key = keyOf(model);
    setModelKey(key);
    const next = new URLSearchParams(params);
    next.set("model", key);
    setParams(next, { replace: true });
  };

  const warnings: string[] = [];
  if (result) {
    if (result.warnings.includes("input-missing")) warnings.push("Input price is missing; it is treated as 0.");
    if (result.warnings.includes("output-missing")) warnings.push("Output price is missing; it is treated as 0.");
    if (result.warnings.includes("cache-missing")) {
      warnings.push("Cache-read price is missing; cache hits are priced as uncached input.");
    }
  }
  if (contextExceedsMax) warnings.push("Context exceeds this model's published maximum; the result is an extrapolation.");

  return (
    <div className="space-y-6">
      <header className="max-w-3xl">
        <p className="section-label">Calculator</p>
        <h1 className="mt-1 flex items-center gap-2 text-3xl font-semibold tracking-tight md:text-4xl">
          <CalculatorIcon className="size-7 text-muted-foreground" aria-hidden="true" />
          Token price calculator
        </h1>
        <p className="mt-2 text-muted-foreground">
          The Owner price-chart formula, unchanged: mixed input price at the cache hit rate, plus output cost.
          Prices are per 1,000,000 tokens; context and output are in thousands of tokens.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Model</CardTitle>
          <CardDescription>Search the catalog by name, or pick a featured model.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative max-w-xl">
            <SearchIcon className="pointer-events-none absolute inset-y-0 start-2.5 my-auto size-4 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search models for the calculator"
              placeholder="Search by model name…"
              value={pickerQuery}
              onFocus={() => setPickerRequested(true)}
              onChange={(event) => {
                setPickerRequested(true);
                setPickerQuery(event.target.value);
              }}
              className="ps-8"
            />
          </div>
          {pickerRequested && indexState.status === "loading" ? (
            <p role="status" className="text-sm text-muted-foreground">Loading the model index…</p>
          ) : null}
          {indexState.status === "error" ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>Could not load the model index.</span>
              <Button variant="outline" size="sm" onClick={indexState.retry}>
                <RefreshCwIcon aria-hidden="true" />
                Retry
              </Button>
            </div>
          ) : null}
          {matches.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {matches.map((entry) => {
                const key = keyOf(entry);
                return (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant={key === modelKey ? "default" : "outline"}
                    onClick={() => selectModel(entry)}
                  >
                    {entry.displayName}
                  </Button>
                );
              })}
            </div>
          ) : pickerQuery.trim() && pickerRequested && indexState.status === "success" ? (
            <p className="text-sm text-muted-foreground">No model name matches “{pickerQuery.trim()}”.</p>
          ) : null}
          {modelKey ? (
            <p className="font-mono text-xs text-muted-foreground">Selected: {modelKey}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Choose a model to begin.</p>
          )}
        </CardContent>
      </Card>

      {modelState.status === "loading" ? <LoadingPanel label="Loading the selected model" rows={2} /> : null}
      {modelState.status === "error" ? (
        <ErrorPanel title="Could not load the selected model" error={modelState.error ?? new Error("Unknown error")} onRetry={modelState.retry} />
      ) : null}

      {modelState.status === "success" && modelKey && !modelState.data ? (
        <EmptyPanel title="Model not found" action={<Link className={buttonVariants({ variant: "outline" })} to="/models/">Browse models</Link>}>
          No catalog entry matches {modelKey}.
        </EmptyPanel>
      ) : null}

      {model && result ? (
        <>
          <div className="sm:hidden">
            <Card>
              <CardContent className="flex items-center justify-between gap-3 py-4">
                <div>
                  <p className="text-xs text-muted-foreground">Total per turn</p>
                  <p className="price-figure text-2xl font-semibold">
                    {formatCurrency(result.metrics.totalCost, result.displayCurrency)}
                  </p>
                </div>
                <Badge variant="outline">{appliedTierLabel(result)}</Badge>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{model.displayName}</CardTitle>
              <CardDescription className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{model.provider}/{model.id}</span>
                <Badge variant="outline" className="text-[0.625rem] uppercase tracking-wide">{model.kind}</Badge>
                <span>{model.currency} prices · {appliedTierLabel(result)}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Context (K tokens)" htmlFor="context-k">
                <Input id="context-k" type="number" min="0" step="1" value={contextK} onChange={(event) => setContextK(event.target.value)} />
              </Field>
              <Field label="Cache hit rate (%)" htmlFor="hit-rate">
                <Input id="hit-rate" type="number" min="0" max="100" step="1" value={hitRatePct} onChange={(event) => setHitRatePct(event.target.value)} />
              </Field>
              <Field label="Output per turn (K tokens)" htmlFor="out-per-turn">
                <Input id="out-per-turn" type="number" min="0" step="1" value={outPerTurnK} onChange={(event) => setOutPerTurnK(event.target.value)} />
              </Field>
              <Field label="Display currency" htmlFor="currency">
                <Select items={currencyOptions} value={displayCurrency} onValueChange={(value) => setDisplayCurrency(value || "USD")}>
                  <SelectTrigger id="currency" aria-label="Display currency" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencyOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="USD → CNY rate" htmlFor="fx-rate">
                <Input id="fx-rate" type="number" min="0.0001" step="0.01" value={fxRate} onChange={(event) => setFxRate(event.target.value)} disabled={displayCurrency !== "CNY"} />
              </Field>
              <Field label="Pricing mode" htmlFor="pricing-mode">
                <Select items={modeOptions} value={mode} onValueChange={(value) => setMode((value || "auto") as PricingMode)}>
                  <SelectTrigger id="pricing-mode" aria-label="Pricing mode" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {modeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </CardContent>
          </Card>

          {warnings.length > 0 ? (
            <Alert>
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>Notes on this calculation</AlertTitle>
              <AlertDescription>
                <ul className="list-inside list-disc">
                  {warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ResultStat className="hidden sm:block" label="Total per turn" value={formatCurrency(result.metrics.totalCost, result.displayCurrency)} emphasis />
            <ResultStat label="Input cost" value={formatCurrency(result.metrics.inputCost, result.displayCurrency)} />
            <ResultStat label="Output cost" value={formatCurrency(result.metrics.outputCost, result.displayCurrency)} />
            <ResultStat label="Mixed input / 1M" value={formatCurrency(result.metrics.mixedInputPricePer1M, result.displayCurrency)} />
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <CardHeader>
                <CardTitle>Cost curve</CardTitle>
                <CardDescription>
                  Single-turn cost across the published context window. Dashed lines mark price tiers.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CostCurve
                  model={model}
                  options={options}
                  currentContextK={result.contextK}
                  currentCost={result.metrics.totalCost}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Effective prices</CardTitle>
                <CardDescription>Per 1,000,000 tokens at this context size.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Row label="Cache hit" value={formatCurrency(result.money.hit, result.displayCurrency)} />
                <Row label="Input (miss)" value={formatCurrency(result.money.miss, result.displayCurrency)} />
                <Row label="Output" value={formatCurrency(result.money.out, result.displayCurrency)} />
                <Row label="Applied tier" value={appliedTierLabel(result)} />
                <Row label="Per-1M equivalent" value={formatCurrency(result.metrics.per1mEquivalent, result.displayCurrency)} />
                <Row label="Effective hit rate" value={(result.metrics.hitRate * 100).toFixed(0) + "%"} />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Tier boundaries</CardTitle>
              <CardDescription>Each row applies the same inputs at a tier boundary.</CardDescription>
            </CardHeader>
            <CardContent className="table-scroll">
              <Table>
                <TableCaption>Single-turn totals at each published pricing boundary.</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Boundary</TableHead>
                    <TableHead className="text-end">Context</TableHead>
                    <TableHead className="text-end">Input / 1M</TableHead>
                    <TableHead className="text-end">Output / 1M</TableHead>
                    <TableHead className="text-end">Cache hit / 1M</TableHead>
                    <TableHead className="text-end">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.label + row.contextK}>
                      <TableCell>{row.label}</TableCell>
                      <TableCell className="text-end">{formatTokens(row.contextK * 1000)} tokens</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(row.prices.miss, row.displayCurrency)}</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(row.prices.out, row.displayCurrency)}</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(row.prices.hit, row.displayCurrency)}</TableCell>
                      <TableCell className="price-figure text-end font-medium">{formatCurrency(row.metrics.totalCost, row.displayCurrency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : null}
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

function ResultStat({
  label,
  value,
  emphasis = false,
  className,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={"price-figure mt-1 " + (emphasis ? "text-2xl font-semibold" : "text-xl font-medium")}>{value}</p>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2 last:border-0 last:pb-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="price-figure text-end font-medium">{value}</span>
    </div>
  );
}
