import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Connect, Plugin, ResolvedConfig } from "vite";

const SITE_ROOT = path.dirname(fileURLToPath(import.meta.url));

interface SiteData {
  searchText: string;
  nameText: string;
  metaText: string;
  chunkTexts: string[];
}

let cached: SiteData | null = null;

async function loadSiteData(): Promise<SiteData> {
  if (cached) return cached;
  const { buildCreatorSiteData, buildReleaseInfo, searchNamesText } = await import(
    pathToFileURL(path.resolve(SITE_ROOT, "../scripts/build-site-v2-data.mjs")).href
  );
  const root = path.resolve(SITE_ROOT, "..");
  const creatorCatalogText = await readFile(
    path.resolve(SITE_ROOT, "../dist/creators/catalog.json"),
    "utf8",
  );
  const creatorCatalog = JSON.parse(creatorCatalogText);
  const release = await buildReleaseInfo(root, creatorCatalog.asOf);
  const data = buildCreatorSiteData(creatorCatalog, { release });
  cached = {
    searchText: data.searchText,
    nameText: searchNamesText(data.searchIndex),
    metaText: data.metaText,
    chunkTexts: data.chunkTexts,
  };
  return cached;
}

function middleware(data: SiteData): Connect.NextHandleFunction {
  return (request, response, next) => {
    const url = new URL(request.url || "/", "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname);
    if (!pathname.startsWith("/site-data/")) {
      next();
      return;
    }
    let body: string | undefined;
    if (pathname === "/site-data/search-index.json") body = data.searchText;
    else if (pathname === "/site-data/search-names.json") body = data.nameText;
    else if (pathname === "/site-data/catalog-meta.json") body = data.metaText;
    else {
      const match = /^\/site-data\/models\/([0-9a-f]{2})\.json$/.exec(pathname);
      if (match) body = data.chunkTexts[Number.parseInt(match[1], 16)];
    }
    if (!body) {
      response.statusCode = 404;
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.end('{"error":"not found"}');
      return;
    }
    response.statusCode = 200;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.end(body);
  };
}

export function siteDataPlugin(): Plugin {
  let config: ResolvedConfig | null = null;
  return {
    name: "site-v2-site-data",
    configResolved(resolved) {
      config = resolved;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        loadSiteData().then(
          (data) => middleware(data)(request, response, next),
          (error: unknown) => next(error),
        );
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        loadSiteData().then(
          (data) => middleware(data)(request, response, next),
          (error: unknown) => next(error),
        );
      });
    },
    async closeBundle() {
      if (!config || config.command !== "build" || config.build.ssr) return;
      const data = await loadSiteData();
      const outDir = path.resolve(SITE_ROOT, config.build.outDir);
      await mkdir(path.join(outDir, "site-data", "models"), { recursive: true });
      await writeFile(path.join(outDir, "site-data", "search-index.json"), data.searchText, "utf8");
      await writeFile(path.join(outDir, "site-data", "search-names.json"), data.nameText, "utf8");
      await writeFile(path.join(outDir, "site-data", "catalog-meta.json"), data.metaText, "utf8");
      for (const [shard, text] of data.chunkTexts.entries()) {
        await writeFile(
          path.join(outDir, "site-data", "models", Number(shard).toString(16).padStart(2, "0") + ".json"),
          text,
          "utf8",
        );
      }
    },
  };
}
