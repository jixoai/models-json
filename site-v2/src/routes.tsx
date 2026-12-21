import { lazy, type ComponentType } from "react";
import type { RouteObject } from "react-router";
import { AppLayout } from "@/components/layout/app-layout";
import { parseRoute } from "@/lib/routes";

type PageComponent = ComponentType;

export interface AppPages {
  HomePage: PageComponent;
  BrowsePage: PageComponent;
  ModelPage: PageComponent;
  ComparatorPage: PageComponent;
  IconsPage: PageComponent;
  DocsPage: PageComponent;
  SearchAliasPage: PageComponent;
  NotFoundPage: PageComponent;
}

const lazyPage = <T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  name: K,
): PageComponent =>
  lazy(() => loader().then((module) => ({ default: module[name] as PageComponent })));

// Home and model detail are prerendered. The client loads their chunks before
// hydrating and swaps them into the route table so the first render matches
// the static HTML synchronously instead of suspending behind a lazy fallback.
export const lazyPages: AppPages = {
  HomePage: lazyPage(() => import("@/pages/home"), "HomePage"),
  BrowsePage: lazyPage(() => import("@/pages/browse"), "BrowsePage"),
  ModelPage: lazyPage(() => import("@/pages/model"), "ModelPage"),
  ComparatorPage: lazyPage(() => import("@/pages/calculator"), "ComparatorPage"),
  IconsPage: lazyPage(() => import("@/pages/icons"), "IconsPage"),
  DocsPage: lazyPage(() => import("@/pages/docs"), "DocsPage"),
  SearchAliasPage: lazyPage(() => import("@/pages/search-alias"), "SearchAliasPage"),
  NotFoundPage: lazyPage(() => import("@/pages/not-found"), "NotFoundPage"),
};

export function createAppRoutes(pages: AppPages = lazyPages): RouteObject[] {
  return [
    {
      path: "/",
      element: <AppLayout />,
      children: [
        { index: true, element: <pages.HomePage /> },
        { path: "models", element: <pages.BrowsePage /> },
        { path: "models/*", element: <pages.ModelPage /> },
        { path: "calculator", element: <pages.ComparatorPage /> },
        { path: "icons", element: <pages.IconsPage /> },
        { path: "docs", element: <pages.DocsPage /> },
        { path: "search", element: <pages.SearchAliasPage /> },
        { path: "*", element: <pages.NotFoundPage /> },
      ],
    },
  ];
}

export async function loadHydrationPages(pathname: string): Promise<AppPages> {
  const route = parseRoute(pathname);
  if (route.name === "home") {
    const module = await import("@/pages/home");
    return { ...lazyPages, HomePage: module.HomePage };
  }
  if (route.name === "detail") {
    const module = await import("@/pages/model");
    return { ...lazyPages, ModelPage: module.ModelPage };
  }
  return lazyPages;
}

export const routes: RouteObject[] = createAppRoutes();
