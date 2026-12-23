import { Link } from "react-router";
import { LogoMark } from "@/components/logo";
import { GITHUB_URL } from "@/lib/constants";
import { useI18n } from "@/i18n";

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
          <p className="text-sm text-muted-foreground">{t("footer.description")}</p>
        </div>

        <nav aria-label={t("footer.site")} className="space-y-2 text-sm">
          <h2 className="text-sm font-medium">{t("footer.site")}</h2>
          <Link className="block text-muted-foreground hover:text-foreground" to="/models/">{t("footer.browse")}</Link>
          <Link className="block text-muted-foreground hover:text-foreground" to="/calculator/">{t("footer.calculator")}</Link>
          <Link className="block text-muted-foreground hover:text-foreground" to="/icons/">{t("nav.icons")}</Link>
          <Link className="block text-muted-foreground hover:text-foreground" to="/docs/">{t("nav.docs")}</Link>
          <a className="block text-muted-foreground hover:text-foreground" href={GITHUB_URL}>
            {t("footer.repository")}
          </a>
        </nav>

        <nav aria-label={t("footer.release")} className="space-y-2 text-sm">
          <h2 className="text-sm font-medium">{t("footer.release")}</h2>
          <a className="block text-muted-foreground hover:text-foreground" href={GITHUB_URL + "/releases/latest"}>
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
