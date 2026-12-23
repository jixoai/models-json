#!/usr/bin/env node
// Build the site v2 artifact that GitHub Pages deploys.
//
// Steps: run the site-v2 Vite build, copy it to _site-v2, add the GitHub Pages
// hosting files (CNAME and .nojekyll), write the same generated site-data
// payloads the live site uses (creator-only catalog), add static route shells
// and model detail shells, then validate the artifact. The v1 site/ pipeline
// stays buildable.

import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { buildCreatorSiteData, buildReleaseInfo, searchNamesText } from "./build-site-v2-data.mjs";
import { buildLlmsFullText, buildLlmsText } from "./build-llms.mjs";
import { SITE_ORIGIN, shardName } from "./build-site.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUT = path.join(ROOT, "_site-v2");
const SITE_V2_DIR = path.join(ROOT, "site-v2");
const CNAME_SOURCE = path.join(ROOT, "site", "CNAME");
const CUSTOM_DOMAIN = "models.jixoai.com";
export const LOCALE_CODES = ["en", "zh-CN", "zh-TW", "ja", "ko", "fr", "de", "ru", "es", "ar", "pt-BR", "it"];

const ROUTES = [
  {
    rel: "index.html",
    title: "JixoAI Models — public AI model catalog snapshot",
    description:
      "Browse AI models from creators, inspect context windows and pricing tiers, and explore token costs in an interactive price curve.",
    canonical: SITE_ORIGIN + "/",
    alternates: true,
  },
  {
    rel: "models/index.html",
    title: "Models — JixoAI Models",
    description:
      "Browse the JixoAI Models catalog by name, provider and model kind. Compare context windows and baseline prices.",
    canonical: SITE_ORIGIN + "/models/",
    alternates: true,
  },
  {
    rel: "calculator/index.html",
    title: "Model price comparator — JixoAI Models",
    description:
      "Compare models under the same assumptions using published prices, context size, cache hit rate and output per step.",
    canonical: SITE_ORIGIN + "/calculator/",
    alternates: true,
  },
  {
    rel: "icons/index.html",
    title: "Brand icon service — JixoAI Models",
    description:
      "Browse creator and vendor brand marks, inspect the static SVG/PNG/WebP/AVIF matrix, and copy, download or ZIP icons in the browser.",
    canonical: SITE_ORIGIN + "/icons/",
    alternates: true,
  },
  {
    rel: "docs/index.html",
    title: "Docs — JixoAI Models",
    description:
      "Catalog artifacts, pricing semantics, data sources, icon service and agent integration for JixoAI Models.",
    canonical: SITE_ORIGIN + "/docs/",
    alternates: true,
  },
  {
    rel: "search/index.html",
    title: "Search models — JixoAI Models",
    description: "Compatibility alias for the models browser.",
    canonical: SITE_ORIGIN + "/models/",
    alternates: true,
  },
  {
    rel: "404.html",
    title: "Page not found — JixoAI Models",
    description: "The requested page is not part of the JixoAI Models site.",
    canonical: SITE_ORIGIN + "/404.html",
    noindex: true,
  },
];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function assertSafeModelSegment(segment) {
  if (!segment || segment === "." || segment === "..") {
    throw new Error("unsafe model path segment: " + JSON.stringify(segment));
  }
  if (!/^[A-Za-z0-9._~:@+-]+$/.test(segment)) {
    throw new Error("unsafe model path segment: " + JSON.stringify(segment));
  }
}

export function encodeModelSegment(segment) {
  let out = "";
  for (let index = 0; index < segment.length; index += 1) {
    const char = segment[index];
    if (/^[A-Za-z0-9._-]$/.test(char)) {
      out += char;
    } else {
      const code = segment.charCodeAt(index);
      out += code <= 0xff
        ? "~" + code.toString(16).toUpperCase().padStart(2, "0")
        : "~x" + code.toString(16).toUpperCase().padStart(4, "0");
    }
  }
  return out;
}

export function modelShellPath(provider, id) {
  assertSafeModelSegment(provider);
  const idSegments = String(id).split("/");
  if (idSegments.length === 0) throw new Error("model id is empty");
  for (const segment of idSegments) assertSafeModelSegment(segment);
  return (
    "models/" +
    encodeModelSegment(provider) +
    "/" +
    idSegments.map((segment) => encodeModelSegment(segment)).join("/") +
    "/index.html"
  );
}

export function localizedAlternates(canonical) {
  const links = LOCALE_CODES.map((code) => ({
    hreflang: code,
    href: code === "en" ? canonical : canonical + "?lang=" + code,
  }));
  links.push({ hreflang: "x-default", href: canonical });
  return links;
}

export function renderShell(
  template,
  { title, description, canonical, noindex = false, alternates = false, xDefault = null, body = "" },
) {
  let html = template;
  const safeTitle = escapeHtml(title);
  html = html.replace(/<title>[\s\S]*?<\/title>/, () => "<title>" + safeTitle + "</title>");
  html = html.replace(
    /<meta name="description" content="[^"]*" \/>/,
    () => '<meta name="description" content="' + escapeHtml(description) + '" />',
  );
  html = html.replace(
    /<link rel="canonical" href="[^"]*" \/>/,
    () => '<link rel="canonical" href="' + escapeHtml(canonical) + '" />',
  );
  html = html.replace(
    /<meta property="og:title" content="[^"]*" \/>/,
    () => '<meta property="og:title" content="' + safeTitle + '" />',
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*" \/>/,
    () => '<meta property="og:description" content="' + escapeHtml(description) + '" />',
  );
  const headLinks = [];
  if (alternates) {
    for (const link of localizedAlternates(canonical)) {
      headLinks.push(
        '    <link rel="alternate" hreflang="' +
          escapeHtml(link.hreflang) +
          '" href="' +
          escapeHtml(link.href) +
          '" />',
      );
    }
  } else if (xDefault) {
    headLinks.push(
      '    <link rel="alternate" hreflang="x-default" href="' + escapeHtml(xDefault) + '" />',
    );
  }
  if (noindex) headLinks.push('    <meta name="robots" content="noindex" />');
  if (headLinks.length > 0) {
    html = html.replace("</head>", () => headLinks.join("\n") + "\n  </head>");
  }
  if (!html.includes("<title>" + safeTitle + "</title>")) {
    throw new Error("shell title was not replaced: " + title);
  }
  if (body) {
    const marker = '<div id="root"></div>';
    if (!html.includes(marker)) {
      throw new Error("shell template is missing an empty #root mount for " + title);
    }
    html = html.replace(marker, () => '<div id="root">' + body + "</div>");
  }
  return html;
}

export function parseAssetReferences(html) {
  const refs = new Set();
  for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) refs.add(match[1]);
  for (const match of html.matchAll(/<link[^>]+href="(\/assets\/[^"]+)"/g)) refs.add(match[1]);
  return [...refs];
}

export function assertNoInlineScript(html, label) {
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) {
    throw new Error("inline script in " + label);
  }
}

export function assertPrerenderedRoot(html, label) {
  if (html.includes('<div id="root"></div>') || !/<div id="root"><[a-z]/i.test(html)) {
    throw new Error("missing prerendered content in #root for " + label);
  }
}

async function pathExists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function runSiteBuild() {
  const usePnpm = existsSync(path.join(SITE_V2_DIR, "pnpm-lock.yaml"));
  const command = usePnpm ? "pnpm" : "npm";
  const args = usePnpm
    ? ["-C", SITE_V2_DIR, "run", "build"]
    : ["--prefix", SITE_V2_DIR, "run", "build"];
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(command + " build failed with exit code " + result.status);
  }
}

async function copyBuilt(clientDir, outDir) {
  if (!(await pathExists(path.join(clientDir, "index.html")))) {
    throw new Error("site-v2 build output is missing index.html: " + clientDir);
  }
  await cp(clientDir, outDir, { recursive: true });
}

async function loadServerRender() {
  const entry = path.join(SITE_V2_DIR, "dist-ssr", "entry-server.js");
  if (!(await pathExists(entry))) {
    throw new Error(
      "site-v2 SSR entry is missing (" + entry + "); run `pnpm --prefix site-v2 build` first",
    );
  }
  // Hide the runtime-only import from Vite's static analyzer: tests import
  // helpers from this script before the SSR bundle exists.
  const importModule = new Function("specifier", "return import(specifier)");
  const module = await importModule(pathToFileURL(entry).href);
  if (typeof module.render !== "function") {
    throw new Error("site-v2 SSR entry does not export render(): " + entry);
  }
  return module.render;
}

function modelKey(provider, id) {
  return provider + "\u0000" + id;
}

function indexModelDetails(chunks) {
  const details = new Map();
  for (const chunk of chunks) {
    for (const model of chunk.models || []) {
      details.set(modelKey(model.provider, model.id), model);
    }
  }
  return details;
}

export async function writeHostingFiles(outDir) {
  const cname = (await readFile(CNAME_SOURCE, "utf8")).trim();
  if (cname !== CUSTOM_DOMAIN) {
    throw new Error(
      "site/CNAME must contain exactly " + CUSTOM_DOMAIN + ", got " + JSON.stringify(cname),
    );
  }
  await writeFile(path.join(outDir, "CNAME"), cname + "\n", "utf8");
  await writeFile(path.join(outDir, ".nojekyll"), "", "utf8");
  return { cname, hostingFiles: ["CNAME", ".nojekyll"] };
}

async function writeSiteData(outDir, creatorCatalog) {
  const release = await buildReleaseInfo(ROOT, creatorCatalog.asOf);
  const data = buildCreatorSiteData(creatorCatalog, { release });
  const dataDir = path.join(outDir, "site-data");
  await mkdir(path.join(dataDir, "models"), { recursive: true });
  await writeFile(path.join(dataDir, "search-index.json"), data.searchText, "utf8");
  await writeFile(path.join(dataDir, "search-names.json"), searchNamesText(data.searchIndex), "utf8");
  await writeFile(path.join(dataDir, "catalog-meta.json"), data.metaText, "utf8");
  for (const [shard, text] of data.chunkTexts.entries()) {
    await writeFile(path.join(dataDir, "models", shardName(shard) + ".json"), text, "utf8");
  }
  return { data, meta: data.meta, searchNamesText: searchNamesText(data.searchIndex) };
}

function renderPrerenderBody(render, url, data, label) {
  const body = render(url, data);
  if (typeof body !== "string" || !body.trim()) {
    throw new Error("empty prerender body for " + label);
  }
  if (/<script\b/i.test(body)) {
    throw new Error("prerender body must not contain scripts: " + label);
  }
  return body;
}

async function writeShells(outDir, template, searchRows, options) {
  const { render, meta, details } = options;
  let prerendered = 0;
  for (const route of ROUTES) {
    const body =
      route.rel === "index.html"
        ? renderPrerenderBody(render, "/", { meta }, route.rel)
        : "";
    if (body) prerendered += 1;
    const html = renderShell(template, {
      ...route,
      alternates: route.alternates === true,
      xDefault: route.noindex ? null : route.canonical,
      body,
    });
    const target = path.join(outDir, route.rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, html, "utf8");
  }

  if (!options.detailShells) return { detailShells: 0, prerendered };
  let count = 0;
  for (const model of searchRows) {
    const rel = modelShellPath(model.provider, model.id);
    const canonical = SITE_ORIGIN + "/" + rel.replace(/index\.html$/, "");
    const detail = details?.get(modelKey(model.provider, model.id));
    if (!detail) {
      throw new Error("missing detail payload for prerender: " + model.provider + "/" + model.id);
    }
    const body = renderPrerenderBody(
      render,
      "/" + rel.replace(/index\.html$/, ""),
      { meta, model: detail },
      rel,
    );
    prerendered += 1;
    const html = renderShell(template, {
      title: model.displayName + " — JixoAI Models",
      description:
        model.displayName +
        " — " +
        model.provider +
        "/" +
        model.id +
        ". Context window, capabilities and published prices.",
      canonical,
      xDefault: canonical,
      body,
    });
    const target = path.join(outDir, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, html, "utf8");
    count += 1;
  }
  return { detailShells: count, prerendered };
}

function xmlEscape(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function buildSitemapXml(modelUrls) {
  const topUrls = [...new Set(ROUTES.filter((route) => !route.noindex).map((route) => route.canonical))];
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];
  for (const url of topUrls) {
    lines.push("  <url>");
    lines.push("    <loc>" + xmlEscape(url) + "</loc>");
    for (const link of localizedAlternates(url)) {
      lines.push(
        '    <xhtml:link rel="alternate" hreflang="' +
          xmlEscape(link.hreflang) +
          '" href="' +
          xmlEscape(link.href) +
          '" />',
      );
    }
    lines.push("  </url>");
  }
  for (const url of modelUrls) {
    lines.push("  <url><loc>" + xmlEscape(url) + "</loc></url>");
  }
  lines.push("</urlset>");
  return lines.join("\n") + "\n";
}

async function validateShell(html, label, outDir) {
  if (!html.includes('id="root"')) throw new Error("missing #root in " + label);
  if (/\{\{[A-Z0-9_]+\}\}/.test(html)) throw new Error("unreplaced template token in " + label);
  assertNoInlineScript(html, label);
  if (!/<meta http-equiv="Content-Security-Policy"/.test(html)) {
    throw new Error("missing CSP meta in " + label);
  }
  const refs = parseAssetReferences(html);
  if (refs.length === 0) throw new Error("no asset references in " + label);
  for (const ref of refs) {
    if (!ref.startsWith("/assets/") && ref !== "/theme-init.js") {
      throw new Error("unexpected asset reference in " + label + ": " + ref);
    }
    if (!(await pathExists(path.join(outDir, ref.slice(1))))) {
      throw new Error("missing asset " + ref + " referenced by " + label);
    }
  }
  const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html);
  if (!canonical || !canonical[1].startsWith(SITE_ORIGIN + "/")) {
    throw new Error("missing or relative canonical in " + label);
  }
}

async function collectHtml(dir) {
  const files = [];
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.isFile() && entry.name.endsWith(".html")) files.push(target);
    }
  }
  await walk(dir);
  return files;
}

export async function checkDataBudgets(outDir, meta) {
  const dataDir = path.join(outDir, "site-data");
  const gzip = (bytes) => gzipSync(bytes, { level: 9 }).length;
  const metaBytes = gzip(await readFile(path.join(dataDir, "catalog-meta.json")));
  const searchBytes = gzip(await readFile(path.join(dataDir, "search-index.json")));
  const nameBytes = gzip(await readFile(path.join(dataDir, "search-names.json")));
  const shardBytes = [];
  for (let shard = 0; shard < meta.shards.count; shard += 1) {
    shardBytes.push(gzip(await readFile(path.join(dataDir, "models", shardName(shard) + ".json"))));
  }
  const maxShardBytes = Math.max(...shardBytes);
  const budgets = {
    home: { payload: "catalog-meta.json", gzipBytes: metaBytes, budgetBytes: 14 * 1024 },
    browse: {
      payload: "catalog-meta.json + search-index.json",
      gzipBytes: metaBytes + searchBytes,
      budgetBytes: 260 * 1024,
    },
    model: {
      payload: "catalog-meta.json + largest shard",
      gzipBytes: metaBytes + maxShardBytes,
      budgetBytes: 34 * 1024,
    },
    calculatorInitial: {
      payload: "catalog-meta.json + largest shard (search index is lazy)",
      gzipBytes: metaBytes + maxShardBytes,
      budgetBytes: 34 * 1024,
    },
    searchOverlay: {
      payload: "search-names.json",
      gzipBytes: nameBytes,
      budgetBytes: 112 * 1024,
    },
  };
  for (const [route, budget] of Object.entries(budgets)) {
    if (budget.gzipBytes > budget.budgetBytes) {
      throw new Error(
        "data budget exceeded for " + route + ": " + budget.gzipBytes + " > " + budget.budgetBytes,
      );
    }
  }
  return { ...budgets, shards: { count: shardBytes.length, maxBytes: maxShardBytes } };
}

async function bundleReport(outDir) {
  const manifestPath = path.join(outDir, ".vite", "manifest.json");
  if (!(await pathExists(manifestPath))) throw new Error("missing Vite manifest");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const assets = new Map();
  for (const entry of Object.values(manifest)) {
    for (const file of [entry.file, ...(entry.css || []), ...(entry.assets || [])]) {
      if (!file || !file.endsWith(".js") && !file.endsWith(".css")) continue;
      const target = path.join(outDir, file);
      if (!(await pathExists(target))) throw new Error("manifest references missing file: " + file);
      const bytes = await readFile(target);
      assets.set(file, {
        file,
        rawBytes: bytes.length,
        gzipBytes: gzipSync(bytes).length,
      });
    }
  }
  const list = [...assets.values()].sort((a, b) => b.gzipBytes - a.gzipBytes);
  const js = list.filter((entry) => entry.file.endsWith(".js"));
  const css = list.filter((entry) => entry.file.endsWith(".css"));
  const largestJs = js[0];
  if (largestJs && largestJs.gzipBytes > 250 * 1024) {
    throw new Error("JS chunk exceeds the 250 KB gzip ceiling: " + largestJs.file);
  }
  const totalCss = css.reduce((sum, entry) => sum + entry.gzipBytes, 0);
  if (totalCss > 40 * 1024) throw new Error("CSS exceeds the 40 KB gzip budget: " + totalCss);
  return {
    js: js.length,
    css: css.length,
    totalJsGzipBytes: js.reduce((sum, entry) => sum + entry.gzipBytes, 0),
    totalCssGzipBytes: totalCss,
    largestJs: largestJs || null,
    assets: list,
  };
}

async function validateSiteData(outDir, meta, searchIndex) {
  if (searchIndex.count !== meta.counts.models) {
    throw new Error("search index count " + searchIndex.count + " != catalog " + meta.counts.models);
  }
  const nameIndex = JSON.parse(
    await readFile(path.join(outDir, "site-data", "search-names.json"), "utf8"),
  );
  if (nameIndex.count !== searchIndex.count || nameIndex.models.length !== searchIndex.count) {
    throw new Error("name index count " + nameIndex.count + " != " + searchIndex.count);
  }
  const seen = new Set();
  let shardModels = 0;
  for (let shard = 0; shard < meta.shards.count; shard += 1) {
    const target = path.join(outDir, "site-data", "models", shardName(shard) + ".json");
    const payload = JSON.parse(await readFile(target, "utf8"));
    if (payload.shard !== shard) throw new Error("shard " + shard + " has wrong shard id");
    for (const model of payload.models) {
      const key = model.provider + "/" + model.id;
      if (seen.has(key)) throw new Error("duplicate model across shards: " + key);
      seen.add(key);
      shardModels += 1;
    }
  }
  if (shardModels !== meta.counts.models) {
    throw new Error("detail shards contain " + shardModels + " models, expected " + meta.counts.models);
  }
}

async function validateNoExternalRuntime(outDir) {
  const assetsDir = path.join(outDir, "assets");
  for (const entry of await readdir(assetsDir)) {
    if (!entry.endsWith(".js")) continue;
    const text = await readFile(path.join(assetsDir, entry), "utf8");
    if (/fetch\(\s*["'`]https?:/.test(text)) {
      throw new Error("external fetch in " + entry);
    }
  }
}

export async function buildSiteV2({
  outDir = DEFAULT_OUT,
  skipBuild = false,
  detailShells = true,
  creatorCatalogPath = path.join(ROOT, "dist", "creators", "catalog.json"),
} = {}) {
  const resolvedOut = path.resolve(outDir);
  if (resolvedOut === path.parse(resolvedOut).root) {
    throw new Error("refusing to build into the filesystem root");
  }
  if (resolvedOut === ROOT) throw new Error("refusing to build over the repository root");

  if (!skipBuild) await runSiteBuild();
  const render = await loadServerRender();
  const clientDir = path.join(SITE_V2_DIR, "dist");
  const template = await readFile(path.join(clientDir, "index.html"), "utf8");
  const creatorCatalog = JSON.parse(await readFile(creatorCatalogPath, "utf8"));

  await rm(resolvedOut, { recursive: true, force: true });
  await mkdir(resolvedOut, { recursive: true });
  await copyBuilt(clientDir, resolvedOut);
  const hosting = await writeHostingFiles(resolvedOut);

  const { data, meta } = await writeSiteData(resolvedOut, creatorCatalog);
  for (const [name, source] of [["agents.json", path.join(ROOT, "dist", "agents.json")], ["agents.lite.json", path.join(ROOT, "dist", "agents.lite.json")]]) {
    try {
      await writeFile(path.join(resolvedOut, name), await readFile(source), "utf8");
    } catch {
      // The agents catalog is optional in a reduced checkout.
    }
  }
  await writeFile(path.join(resolvedOut, "llms.txt"), buildLlmsText(creatorCatalog), "utf8");
  await writeFile(path.join(resolvedOut, "llms-full.txt"), buildLlmsFullText(creatorCatalog), "utf8");
  const searchIndex = data.searchIndex;
  const details = indexModelDetails(data.chunks);
  const shells = await writeShells(resolvedOut, template, searchIndex.models, {
    detailShells,
    render,
    meta,
    details,
  });
  const detailShellCount = shells.detailShells;
  const modelUrls = searchIndex.models.map(
    (model) => SITE_ORIGIN + "/" + modelShellPath(model.provider, model.id).replace(/index\.html$/, ""),
  );
  await writeFile(path.join(resolvedOut, "sitemap.xml"), buildSitemapXml(modelUrls), "utf8");

  const htmlFiles = await collectHtml(resolvedOut);
  for (const file of htmlFiles) {
    const label = path.relative(resolvedOut, file);
    const html = await readFile(file, "utf8");
    await validateShell(html, label, resolvedOut);
    if (label === "index.html" || (label.startsWith("models/") && label !== "models/index.html")) {
      assertPrerenderedRoot(html, label);
    }
  }
  if (detailShells && detailShellCount !== searchIndex.models.length) {
    throw new Error("detail shell count " + detailShellCount + " != " + searchIndex.models.length);
  }

  await validateSiteData(resolvedOut, meta, searchIndex);
  await validateNoExternalRuntime(resolvedOut);
  const bundles = await bundleReport(resolvedOut);
  const dataBudgets = await checkDataBudgets(resolvedOut, meta);

  return {
    outDir: resolvedOut,
    htmlShells: htmlFiles.length,
    detailShells: detailShellCount,
    prerendered: shells.prerendered,
    models: searchIndex.count,
    payloads: data.payloads,
    bundles,
    dataBudgets,
    ...hosting,
  };
}

async function main() {
  const argv = process.argv.slice(2);
  let outDir = DEFAULT_OUT;
  let skipBuild = false;
  let detailShells = true;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--out") {
      index += 1;
      if (!argv[index]) throw new Error("--out requires a directory");
      outDir = path.resolve(argv[index]);
    } else if (arg === "--skip-build") {
      skipBuild = true;
    } else if (arg === "--no-detail-shells") {
      detailShells = false;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/build-site-v2.mjs [--out <dir>] [--skip-build] [--no-detail-shells]",
      );
      return;
    } else {
      throw new Error("unknown argument: " + arg);
    }
  }
  const result = await buildSiteV2({ outDir, skipBuild, detailShells });
  console.log(
    JSON.stringify(
      {
        outDir: path.relative(ROOT, result.outDir),
        htmlShells: result.htmlShells,
        detailShells: result.detailShells,
        prerendered: result.prerendered,
        models: result.models,
        cname: result.cname,
        hostingFiles: result.hostingFiles,
        payloads: result.payloads,
        bundles: {
          js: result.bundles.js,
          css: result.bundles.css,
          totalJsGzipBytes: result.bundles.totalJsGzipBytes,
          totalCssGzipBytes: result.bundles.totalCssGzipBytes,
          largestJs: result.bundles.largestJs,
        },
        dataBudgets: result.dataBudgets,
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.stack || error.message || String(error));
    process.exitCode = 1;
  });
}
