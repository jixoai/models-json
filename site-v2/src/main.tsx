import { StrictMode, useEffect, type ReactNode } from "react";
import { hydrateRoot, createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { loadMeta, loadModel } from "@/data/catalog";
import { SiteDataProvider, type InitialSiteData } from "@/data/site-data-context";
import { beginHydration, endHydration } from "@/lib/hydration";
import { parseRoute } from "@/lib/routes";
import { registerWebMcpTools } from "@/lib/webmcp";
import { applyTheme, initialTheme } from "@/lib/theme";
import { createAppRoutes, loadHydrationPages, type AppPages } from "@/routes";
import { createAppRouter } from "@/router";
import "./index.css";

function HydrationFinish({ children }: { children: ReactNode }) {
  useEffect(() => {
    endHydration();
  }, []);
  return <>{children}</>;
}

async function loadHydration(): Promise<{ initial: InitialSiteData; pages: AppPages } | null> {
  const route = parseRoute(window.location.pathname);
  if (route.name !== "home" && route.name !== "detail") return null;
  const dataPromise =
    route.name === "home"
      ? loadMeta().then((meta) => ({ meta }))
      : Promise.all([loadMeta(), loadModel(route.provider, route.id)]).then(([meta, model]) =>
          model ? { meta, model } : null,
        );
  try {
    const [initial, pages] = await Promise.all([
      dataPromise,
      loadHydrationPages(window.location.pathname),
    ]);
    if (!initial) return null;
    return { initial, pages };
  } catch {
    return null;
  }
}

async function boot(): Promise<void> {
  applyTheme(initialTheme());
  registerWebMcpTools();
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root element");

  if (root.hasChildNodes()) {
    const hydration = await loadHydration();
    if (hydration) {
      beginHydration();
      const router = createAppRouter(createAppRoutes(hydration.pages));
      hydrateRoot(
        root,
        <StrictMode>
          <HydrationFinish>
            <SiteDataProvider value={hydration.initial}>
              <RouterProvider router={router} />
            </SiteDataProvider>
          </HydrationFinish>
        </StrictMode>,
      );
      return;
    }
  }

  const router = createAppRouter();
  createRoot(root).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

void boot();
