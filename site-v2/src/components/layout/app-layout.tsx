import { Suspense, type ReactNode } from "react";
import { Outlet, ScrollRestoration } from "react-router";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { SearchProvider } from "@/components/search/search-provider";

export function AppLayout({ children }: { children?: ReactNode }) {
  return (
    <SearchProvider>
      <a className="skip-link" href="#main">Skip to content</a>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="page-wrap min-h-[60svh] py-8 outline-none md:py-12">
        <Suspense
          fallback={<div role="status" className="py-16 text-center text-sm text-muted-foreground">Loading page…</div>}
        >
          {children ?? <Outlet />}
        </Suspense>
      </main>
      <SiteFooter />
      <ScrollRestoration />
    </SearchProvider>
  );
}
