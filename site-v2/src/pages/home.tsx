import { useEffect, useState } from "react";
import { LogoMark } from "@/components/logo";
import { ModelCard } from "@/components/model-card";
import DotGrid from "@/components/reactbits/dot-grid";
import SpotlightCard from "@/components/reactbits/spotlight-card";
import { SearchTrigger } from "@/components/search/search-provider";
import { ErrorPanel, LoadingPanel } from "@/components/state-panel";
import { loadMeta } from "@/data/catalog";
import { useInitialSiteData } from "@/data/site-data-context";
import { useI18n } from "@/i18n";
import { formatCount } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

function useDocumentTheme(): "light" | "dark" {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    if (typeof document === "undefined") return;
    const sync = () =>
      setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export function HomePage() {
  const { t, locale } = useI18n();
  usePageMeta(t("home.metaTitle"), t("home.metaDescription"));
  const initial = useInitialSiteData();
  const state = useAsyncData(loadMeta, [], initial?.meta);
  const theme = useDocumentTheme();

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
      <section className="hero-cover" aria-labelledby="home-title">
        <div className="pointer-events-none absolute inset-0 -z-10 opacity-90">
          <DotGrid
            dotSize={5}
            gap={24}
            baseColor={theme === "dark" ? "#334155" : "#b8c4d4"}
            activeColor={theme === "dark" ? "#5eead4" : "#1d8f7a"}
            proximity={170}
            strength={0.9}
            swell={0.55}
            stretch={0.8}
            glow={0.38}
            opacity={theme === "dark" ? 0.8 : 0.9}
            fade={0.35}
            shape="circle"
            clickShock
          />
        </div>
        <div className="relative z-10 grid gap-10 p-6 py-12 sm:p-10 md:p-14 lg:grid-cols-[1.08fr_0.92fr] lg:items-center">
          <div className="max-w-2xl">
            <div className="mb-6 flex items-center gap-3">
              <LogoMark size={52} className="shrink-0" />
              <div>
                <p className="brand-wordmark text-base">JixoAI <span>Models</span></p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-brand" aria-hidden="true" />
                  {t("home.badge", { asOf: meta.asOf })}
                </p>
              </div>
            </div>
            <h1 id="home-title" className="hero-title">{t("home.hero")}</h1>
            <p className="mt-6 max-w-xl text-base text-muted-foreground md:text-lg">
              {t("home.lead", {
                models: formatCount(meta.counts.models, locale),
                providers: formatCount(meta.counts.providers, locale),
              })}
            </p>
            <div className="mt-8">
              <SearchTrigger variant="hero" />
            </div>
          </div>

          <SpotlightCard
            theme="light"
            spotlightColor="var(--brand)"
            intensity={0.32}
            spotlightSize={320}
            softness={0.8}
            borderGlow={0.55}
            ambient
            className="p-5 sm:p-6"
            style={{
              ["--spotlight-card-surface" as string]: "color-mix(in oklch, var(--card) 82%, transparent)",
              ["--spotlight-card-border" as string]: "var(--glass-edge)",
              ["--spotlight-card-shadow" as string]: "inset 0 1px 0 var(--glass-rim), 0 18px 44px -30px var(--glass-lift)",
            }}
          >
            <div className="mb-5 flex items-baseline justify-between gap-3">
              <h2 className="text-base font-semibold tracking-tight">{t("home.snapshot")}</h2>
              <span className="text-xs text-muted-foreground">{t("home.schema", { schema: meta.catalogSchemaVersion })}</span>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Stat label={t("home.models")} value={formatCount(meta.counts.models, locale)} />
              <Stat label={t("home.providers")} value={formatCount(meta.counts.providers, locale)} />
              <Stat label={t("home.withBaseline")} value={formatCount(meta.counts.withBaseline, locale)} />
              <Stat label={t("home.withTiers")} value={formatCount(meta.counts.withTiers, locale)} />
            </div>
            <p className="mt-5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
              {t("home.creatorCatalog", { models: formatCount(meta.counts.liteModels, locale) })}
            </p>
          </SpotlightCard>
        </div>
      </section>

      <section aria-labelledby="featured-heading" className="space-y-5">
        <div>
          <p className="section-label">{t("home.featured")}</p>
          <h2 id="featured-heading" className="mt-1 text-2xl font-semibold tracking-tight">
            {t("home.featuredHeading")}
          </h2>
        </div>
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
