import { Link } from "react-router";
import { GITHUB_URL, RELEASE_ASSETS, RELEASE_BASE } from "@/lib/constants";

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-border bg-card/30">
      <div className="page-wrap grid gap-8 py-10 md:grid-cols-[1.2fr_1fr_1fr]">
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <span className="brand-mark size-6 text-[0.625rem]" aria-hidden="true">M</span>
            models-json
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">
            A daily-built public catalog of AI models: parameters, context tiers and prices.
            Code, schemas and docs are MIT-licensed; upstream data keeps its own provenance.
          </p>
        </div>

        <nav aria-label="Site" className="space-y-2 text-sm">
          <p className="section-label">Site</p>
          <Link className="block text-muted-foreground hover:text-foreground" to="/models/">Browse models</Link>
          <Link className="block text-muted-foreground hover:text-foreground" to="/calculator/">Price calculator</Link>
          <a className="block text-muted-foreground hover:text-foreground" href={GITHUB_URL}>
            Repository
          </a>
        </nav>

        <nav aria-label="Release artifacts" className="space-y-2 text-sm">
          <p className="section-label">Latest release</p>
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
            All releases
          </a>
        </nav>
      </div>
      <div className="page-wrap border-t border-border py-4 text-xs text-muted-foreground">
        Catalog schema v1. No analytics, no third-party requests.
      </div>
    </footer>
  );
}
