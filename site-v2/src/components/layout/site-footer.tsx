import { Link } from "react-router";
import { LogoMark } from "@/components/logo";
import { loadMeta } from "@/data/catalog";
import { useInitialSiteData } from "@/data/site-data-context";
import { useI18n } from "@/i18n";
import { GITHUB_URL, RELEASE_ASSETS, RELEASE_BASE } from "@/lib/constants";
import { formatBytes, formatTimestamp } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";

export function SiteFooter() {
  const { t, locale } = useI18n();
  const initial = useInitialSiteData();
  const metaState = useAsyncData(loadMeta, [], initial?.meta);
  const release = metaState.data?.release;
  return (
    <footer className="glass-panel mt-20">
      <div className="page-wrap grid gap-8 py-10 md:grid-cols-[1.2fr_1fr_1fr]">
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <LogoMark size={26} className="shrink-0" />
            <span className="brand-wordmark">JixoAI <span>Models</span></span>
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">{t("footer.description")}</p>
        </div>

        <nav aria-label={t("footer.site")} className="space-y-2 text-sm">
          <p className="section-label">{t("footer.site")}</p>
          <Link className="block text-muted-foreground hover:text-foreground" to="/models/">{t("footer.browse")}</Link>
          <Link className="block text-muted-foreground hover:text-foreground" to="/calculator/">{t("footer.calculator")}</Link>
          <Link className="block text-muted-foreground hover:text-foreground" to="/icons/">{t("nav.icons")}</Link>
          <Link className="block text-muted-foreground hover:text-foreground" to="/docs/">{t("nav.docs")}</Link>
          <a className="block text-muted-foreground hover:text-foreground" href={GITHUB_URL}>
            {t("footer.repository")}
          </a>
        </nav>

        <nav aria-label={t("footer.release")} className="space-y-2 text-sm">
          <p className="section-label">{t("footer.release")}</p>
          {release?.updatedAt ? (
            <p className="text-[0.65rem] text-muted-foreground">
              {t("footer.updated", { date: formatTimestamp(release.updatedAt, locale) })}
            </p>
          ) : null}
          {RELEASE_ASSETS.slice(0, 4).map((asset) => {
            const info = release?.assets.find((entry) => entry.name === asset);
            return (
              <a
                key={asset}
                className="flex items-baseline justify-between gap-3 font-mono text-xs text-muted-foreground hover:text-foreground"
                href={RELEASE_BASE + "/" + asset}
              >
                <span className="min-w-0 truncate">{asset}</span>
                {info ? (
                  <span className="shrink-0 font-sans text-[0.65rem] tabular-nums text-muted-foreground">
                    {formatBytes(info.bytes, locale)}
                  </span>
                ) : null}
              </a>
            );
          })}
          <a className="block text-xs text-muted-foreground hover:text-foreground" href={GITHUB_URL + "/releases/latest"}>
            {t("footer.allReleases")}
          </a>
        </nav>
      </div>
      <div className="page-wrap border-t border-border py-4 text-xs text-muted-foreground">
        {t("footer.schema")}
      </div>
    </footer>
  );
}
