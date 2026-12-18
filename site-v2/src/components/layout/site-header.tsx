import { GitBranchIcon } from "lucide-react";
import { NavLink } from "react-router";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SearchTrigger } from "@/components/search/search-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { GITHUB_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";

function navLinkClass(isActive: boolean): string {
  return cn(
    "flex h-11 items-center rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground",
    isActive && "bg-muted/60 text-foreground",
  );
}

export function SiteHeader() {
  const { t } = useI18n();
  const navItems = [
    { to: "/models/", label: t("nav.models") },
    { to: "/calculator/", label: t("nav.calculator") },
    { to: "/icons/", label: t("nav.icons") },
  ];
  return (
    <header className="site-header">
      <div className="page-wrap flex h-16 items-center gap-3">
        <NavLink
          to="/"
          className="flex min-h-11 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label={t("nav.home")}
        >
          <span className="brand-mark" aria-hidden="true">M</span>
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">models-json</span>
        </NavLink>

        <nav className="ms-3 hidden items-center gap-1 md:flex" aria-label={t("nav.primary")}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => navLinkClass(isActive)}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ms-auto flex items-center gap-1">
          <SearchTrigger />
          <LocaleSwitcher />
          <ThemeToggle />
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={t("nav.github")}
            title={t("nav.github")}
            className={buttonVariants({ variant: "ghost", size: "icon", className: "size-11" })}
          >
            <GitBranchIcon aria-hidden="true" />
          </a>
        </div>
      </div>

      <nav className="page-wrap flex h-11 items-center gap-1 border-t border-border/60 md:hidden" aria-label={t("nav.primaryMobile")}>
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => cn(navLinkClass(isActive), "flex-1 justify-center")}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
