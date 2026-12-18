import { ArrowRightIcon, LayersIcon, LineChartIcon, SearchIcon } from "lucide-react";
import { Link } from "react-router";
import { ModelCard } from "@/components/model-card";
import { SearchTrigger } from "@/components/search/search-provider";
import { ErrorPanel, LoadingPanel } from "@/components/state-panel";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadMeta } from "@/data/catalog";
import { useI18n } from "@/i18n";
import { formatCount } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

export function HomePage() {
  const { t, locale } = useI18n();
  usePageMeta(t("home.metaTitle"), t("home.metaDescription"));
  const state = useAsyncData(loadMeta, []);

  if (state.status === "loading") {
    return <LoadingPanel label={t("state.loadingCatalog")} rows={3} />;
  }
  if (state.status === "error") {
    return <ErrorPanel title={t("state.loadCatalogError")} error={state.error ?? new Error("Unknown error")} onRetry={state.retry} />;
  }
  const meta = state.data;
  if (!meta) return null;

  return (
    <div className="space-y-16 md:space-y-24">
      <section className="hero-glow grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="max-w-2xl">
          <Badge variant="secondary" className="mb-5 gap-1.5">
            <span className="size-1.5 rounded-full bg-status-running" aria-hidden="true" />
            {t("home.badge", { asOf: meta.asOf })}
          </Badge>
          <h1 className="hero-title">{t("home.hero")}</h1>
          <p className="mt-6 max-w-xl text-base text-muted-foreground md:text-lg">
            {t("home.lead", {
              models: formatCount(meta.counts.models, locale),
              providers: formatCount(meta.counts.providers, locale),
            })}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <div className="w-full sm:max-w-xs"><SearchTrigger variant="hero" /></div>
            <Link to="/models/" className={buttonVariants({ size: "lg", variant: "secondary", className: "h-11" })}>
              {t("common.browseModels")}
              <ArrowRightIcon aria-hidden="true" />
            </Link>
          </div>
          <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <SearchIcon className="size-3.5" aria-hidden="true" />
            {t("home.shortcut")}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t("home.snapshot")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4">
              <Stat label={t("home.models")} value={formatCount(meta.counts.models, locale)} />
              <Stat label={t("home.providers")} value={formatCount(meta.counts.providers, locale)} />
              <Stat label={t("home.withBaseline")} value={formatCount(meta.counts.withBaseline, locale)} />
              <Stat label={t("home.withTiers")} value={formatCount(meta.counts.withTiers, locale)} />
            </div>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
              <span>{t("home.creatorCatalog", { models: formatCount(meta.counts.liteModels, locale) })}</span>
              <span>{t("home.schema", { schema: meta.catalogSchemaVersion })}</span>
            </div>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="featured-heading" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="section-label">{t("home.featured")}</p>
            <h2 id="featured-heading" className="mt-1 text-2xl font-semibold tracking-tight">
              {t("home.featuredHeading")}
            </h2>
          </div>
          <Link to="/models/" className={buttonVariants({ variant: "outline", size: "sm" })}>
            {t("common.allModels")}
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
        <Card>
          <CardHeader>
            <LayersIcon className="size-5 text-muted-foreground" aria-hidden="true" />
            <CardTitle className="mt-2">{t("home.browseTitle")}</CardTitle>
            <CardDescription>{t("home.browseDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/models/" className={buttonVariants({ variant: "outline" })}>
              {t("common.openBrowse")}
              <ArrowRightIcon aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <LineChartIcon className="size-5 text-muted-foreground" aria-hidden="true" />
            <CardTitle className="mt-2">{t("home.calcTitle")}</CardTitle>
            <CardDescription>{t("home.calcDesc")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/calculator/" className={buttonVariants({ variant: "outline" })}>
              {t("common.openCalculator")}
              <ArrowRightIcon aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
      </section>

      <section className="glass-panel rounded-2xl p-6 md:p-8">
        <p className="section-label">{t("home.openData")}</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{t("home.downloadTitle")}</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">{t("home.downloadDesc")}</p>
          </div>
          <a className={buttonVariants({ variant: "secondary" })} href="https://github.com/jixoai/models-json/releases/latest">
            {t("common.latestRelease")}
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
