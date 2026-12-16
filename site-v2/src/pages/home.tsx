import { ArrowRightIcon, LayersIcon, LineChartIcon, SearchIcon } from "lucide-react";
import { Link } from "react-router";
import { ModelCard } from "@/components/model-card";
import { SearchTrigger } from "@/components/search/search-provider";
import { ErrorPanel, LoadingPanel } from "@/components/state-panel";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadMeta } from "@/data/catalog";
import { formatCount } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

export function HomePage() {
  usePageMeta(
    "models-json — public AI model catalog snapshot",
    "A daily-built public catalog of AI models: context windows, capabilities and prices, with a browser and a token price calculator.",
  );
  const state = useAsyncData(loadMeta, []);

  if (state.status === "loading") {
    return <LoadingPanel label="Loading the catalog snapshot" rows={3} />;
  }
  if (state.status === "error") {
    return <ErrorPanel title="Could not load the catalog snapshot" error={state.error ?? new Error("Unknown error")} onRetry={state.retry} />;
  }
  const meta = state.data;
  if (!meta) return null;

  return (
    <div className="space-y-16 md:space-y-24">
      <section className="hero-glow grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="max-w-2xl">
          <Badge variant="secondary" className="mb-5 gap-1.5">
            <span className="size-1.5 rounded-full bg-status-running" aria-hidden="true" />
            Public snapshot · {meta.asOf}
          </Badge>
          <h1 className="hero-title">
            Every model,
            <br />
            its price,
            <br />
            <span className="text-muted-foreground">in one place.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base text-muted-foreground md:text-lg">
            Browse {formatCount(meta.counts.models)} models across {formatCount(meta.counts.providers)} providers.
            Inspect context tiers, capabilities and published prices, then calculate the cost of a turn.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <SearchTrigger className="h-10 w-full justify-start sm:max-w-xs" />
            <Link to="/models/" className={buttonVariants({ size: "lg", variant: "secondary" })}>
              Browse models
              <ArrowRightIcon aria-hidden="true" />
            </Link>
          </div>
          <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <SearchIcon className="size-3.5" aria-hidden="true" />
            Name search opens anywhere with the keyboard shortcut.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Card className="bg-card/70 sm:col-span-2">
            <CardHeader>
              <CardDescription>Snapshot totals</CardDescription>
              <CardTitle className="text-lg">Catalog at a glance</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4">
              <Stat label="Models" value={formatCount(meta.counts.models)} />
              <Stat label="Providers" value={formatCount(meta.counts.providers)} />
              <Stat label="With baseline price" value={formatCount(meta.counts.withBaseline)} />
              <Stat label="With price tiers" value={formatCount(meta.counts.withTiers)} />
            </CardContent>
          </Card>
          <Card className="bg-card/60">
            <CardHeader>
              <CardDescription>Lite catalog</CardDescription>
              <CardTitle className="text-base">{formatCount(meta.counts.liteModels)} models</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Mainstream or recently released, ready for fast local loading.
            </CardContent>
          </Card>
          <Card className="bg-card/60">
            <CardHeader>
              <CardDescription>Schema</CardDescription>
              <CardTitle className="text-base">v{meta.catalogSchemaVersion}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Catalog JSON and CSV stay byte-compatible with the public schema.
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-labelledby="featured-heading" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="section-label">Featured</p>
            <h2 id="featured-heading" className="mt-1 text-2xl font-semibold tracking-tight">
              Commonly compared models
            </h2>
          </div>
          <Link to="/models/" className={buttonVariants({ variant: "outline", size: "sm" })}>
            All models
            <ArrowRightIcon aria-hidden="true" />
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {meta.featured.map((model) => (
            <ModelCard key={model.provider + "/" + model.id} model={model} />
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Card className="bg-card/60">
          <CardHeader>
            <LayersIcon className="size-5 text-muted-foreground" aria-hidden="true" />
            <CardTitle className="mt-2">Browse the catalog</CardTitle>
            <CardDescription>
              Filter by name or model kind, compare context windows and baseline prices.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/models/" className={buttonVariants({ variant: "outline" })}>
              Open browse
              <ArrowRightIcon aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
        <Card className="bg-card/60">
          <CardHeader>
            <LineChartIcon className="size-5 text-muted-foreground" aria-hidden="true" />
            <CardTitle className="mt-2">Calculate a token bill</CardTitle>
            <CardDescription>
              Use the published price chart formula with context size, cache hit rate and output volume.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/calculator/" className={buttonVariants({ variant: "outline" })}>
              Open calculator
              <ArrowRightIcon aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
      </section>

      <section className="rounded-2xl border border-border bg-card/40 p-6 md:p-8">
        <p className="section-label">Open data</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Download the snapshot</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              The full catalog is published as JSON and CSV. The site reads the same generated data from
              this origin; it never calls a third-party API at runtime.
            </p>
          </div>
          <a className={buttonVariants({ variant: "secondary" })} href="https://github.com/jixoai/models-json/releases/latest">
            Latest release
            <ArrowRightIcon aria-hidden="true" />
          </a>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="stat-value mt-0.5">{value}</p>
    </div>
  );
}
