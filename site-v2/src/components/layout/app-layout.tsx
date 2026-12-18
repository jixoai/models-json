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
  useRouteFocus();
  return (
    <SearchProvider>
      <a className="skip-link" href="#main">{t("common.skip")}</a>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="page-wrap min-h-[60svh] py-8 outline-none md:py-12">
        <Suspense
          fallback={<div role="status" className="py-16 text-center text-sm text-muted-foreground">{t("common.loadingPage")}</div>}
        >
          {children ?? <Outlet />}
        </Suspense>
      </main>
      <SiteFooter />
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
