import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { SearchProvider } from "@/components/search/search-provider";
import { LocaleProvider, useI18n } from "@/i18n";

function useRouteFocus(): void {
  const location = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const frame = requestAnimationFrame(() => {
      const main = document.getElementById("main");
      if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);
}

function AppShell({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  const location = useLocation();
  useRouteFocus();
  const appShellRoute =
    location.pathname === "/calculator" ||
    location.pathname.startsWith("/calculator/") ||
    location.pathname === "/icons" ||
    location.pathname.startsWith("/icons/");
  return (
    <SearchProvider>
      <a className="skip-link" href="#main">{t("common.skip")}</a>
      <SiteHeader />
      <Suspense
        fallback={
          <main id="main" tabIndex={-1} className={appShellRoute ? "app-shell-main outline-none" : "page-wrap min-h-[calc(100svh-3rem)] py-8 outline-none md:py-12"}>
            <div role="status" className="py-16 text-center text-sm text-muted-foreground">{t("common.loadingPage")}</div>
          </main>
        }
      >
        <main
          id="main"
          tabIndex={-1}
          className={
            appShellRoute
              ? "app-shell-main outline-none"
              : "page-wrap min-h-[calc(100svh-3rem)] py-8 outline-none md:py-12"
          }
        >
          {children ?? <Outlet />}
        </main>
        {appShellRoute ? null : <SiteFooter />}
      </Suspense>
      <ScrollRestoration />
    </SearchProvider>
  );
}

export function AppLayout({ children }: { children?: ReactNode }) {
  return (
    <LocaleProvider>
      <AppShell>{children}</AppShell>
    </LocaleProvider>
  );
}
