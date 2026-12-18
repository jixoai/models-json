import { Link } from "react-router";
import { LogoMark } from "@/components/logo";
import { useI18n } from "@/i18n";
import { GITHUB_URL, RELEASE_ASSETS, RELEASE_BASE } from "@/lib/constants";

export function SiteFooter() {
  const { t } = useI18n();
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
          <a className="block text-muted-foreground hover:text-foreground" href={GITHUB_URL}>
            {t("footer.repository")}
          </a>
        </nav>

        <nav aria-label={t("footer.release")} className="space-y-2 text-sm">
          <p className="section-label">{t("footer.release")}</p>
          {RELEASE_ASSETS.slice(0, 4).map((asset) => (
            <a
              key={asset}
              className="block font-mono text-xs text-muted-foreground hover:text-foreground"
              href={RELEASE_BASE + "/" + asset}
            >
              {asset}
            </a>
          ))}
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
