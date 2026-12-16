import { GitBranchIcon } from "lucide-react";
import { NavLink } from "react-router";
import { SearchTrigger } from "@/components/search/search-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { GITHUB_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";

const navItems = [
  { to: "/models/", label: "Models" },
  { to: "/calculator/", label: "Calculator" },
];

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="page-wrap flex h-16 items-center gap-3">
        <NavLink to="/" className="flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label="models-json home">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span className="text-sm font-semibold tracking-tight">models-json</span>
        </NavLink>

        <nav className="ms-3 hidden items-center gap-1 md:flex" aria-label="Primary">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  "rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground",
                  isActive && "bg-muted/60 text-foreground",
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ms-auto flex items-center gap-1.5">
          <SearchTrigger className="hidden w-56 sm:flex" />
          <SearchTrigger compact className="size-8 sm:hidden" />
          <ThemeToggle />
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="models-json on GitHub"
            title="models-json on GitHub"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <GitBranchIcon aria-hidden="true" />
          </a>
        </div>
      </div>
    </header>
  );
}
