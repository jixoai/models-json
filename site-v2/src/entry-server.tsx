import { renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { SiteDataProvider } from "@/data/site-data-context";
import type { CatalogMeta, CatalogModelDetail } from "@/data/types";
import { HomePage } from "@/pages/home";
import { ModelPage } from "@/pages/model";
import { createAppRoutes, lazyPages, type AppPages } from "@/routes";

export interface ServerRenderData {
  meta: CatalogMeta;
  model?: CatalogModelDetail | null;
}

// SSR renders only the two prerendered routes, so their pages are eager here;
// the client-only routes stay lazy and do not block server rendering.
const serverPages: AppPages = { ...lazyPages, HomePage, ModelPage };
const serverRoutes = createAppRoutes(serverPages);

export function render(url: string, data: ServerRenderData): string {
  const router = createMemoryRouter(serverRoutes, { initialEntries: [url] });
  return renderToString(
    <SiteDataProvider value={{ meta: data.meta, model: data.model ?? null }}>
      <RouterProvider router={router} />
    </SiteDataProvider>,
  );
}
