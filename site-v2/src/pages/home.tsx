import { LogoMark } from "@/components/logo";
import { ModelCard } from "@/components/model-card";
import { SearchTrigger } from "@/components/search/search-provider";
import { ErrorPanel, LoadingPanel } from "@/components/state-panel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { loadMeta } from "@/data/catalog";
import { useInitialSiteData } from "@/data/site-data-context";
import { useI18n } from "@/i18n";
import { formatCount } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

export function HomePage() {
  const { t, locale } = useI18n();
  usePageMeta(t("home.metaTitle"), t("home.metaDescription"));
  const initial = useInitialSiteData();
  const state = useAsyncData(loadMeta, [], initial?.meta);

  if (state.status === "loading") {
    return <LoadingPanel label={t("state.loadingCatalog")} rows={3} />;
  }
  if (state.status === "error") {
    return <ErrorPanel title={t("state.loadCatalogError")} error={state.error ?? new Error("Unknown error")} onRetry={state.retry} />;
  }
  const meta = state.data;
  if (!meta) return null;

  return (
    <div className="space-y-16 md:space-y-20">
      <section className="glass-panel rounded-3xl p-6 py-10 sm:p-10 md:p-12" aria-labelledby="home-title">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] lg:items-start">
          <div className="min-w-0">
            <div className="mb-6 flex items-center gap-3">
              <LogoMark size={52} className="shrink-0" />
              <div>
                <p className="brand-wordmark text-base">JixoAI <span>Models</span></p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("home.badge", { asOf: meta.asOf })}</p>
              </div>
            </div>
            <h1 id="home-title" className="hero-title">{t("home.hero")}</h1>
            <p className="mt-6 text-base text-muted-foreground md:text-lg">
              {t("home.lead", {
                models: formatCount(meta.counts.models, locale),
                providers: formatCount(meta.counts.providers, locale),
              })}
            </p>
            <div className="mt-8">
              <SearchTrigger variant="hero" />
            </div>
          </div>

          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{t("home.snapshot")}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4">
                <Stat label={t("home.models")} value={formatCount(meta.counts.models, locale)} />
                <Stat label={t("home.providers")} value={formatCount(meta.counts.providers, locale)} />
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-labelledby="featured-heading" className="space-y-5">
        <h2 id="featured-heading" className="text-2xl font-semibold tracking-tight">
          {t("home.featuredHeading")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {meta.featured.map((model) => (
            <ModelCard key={model.provider + "/" + model.id} model={model} />
          ))}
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
