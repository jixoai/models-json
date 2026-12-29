#!/usr/bin/env node
// Verify the assembled site v2 artifact before GitHub Pages uploads it.
//
// Focuses on deployment-critical facts that the build-time validation does not
// hard-code: GitHub Pages hosting files, the shell count implied by the catalog,
// the issue #8 deep links (URL text must equal the static directory text), route
// canonicals, asset references, and the data budgets.

import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoInlineScript,
  assertPrerenderedRoot,
  checkDataBudgets,
  modelShellPath,
  parseAssetReferences,
} from "./build-site-v2.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CUSTOM_DOMAIN = "models.jixoai.com";
const SITE_ORIGIN = "https://" + CUSTOM_DOMAIN;

const ROUTES = [
  { page: "index.html", canonical: SITE_ORIGIN + "/" },
  { page: "models/index.html", canonical: SITE_ORIGIN + "/models/" },
  { page: "calculator/index.html", canonical: SITE_ORIGIN + "/calculator/" },
  { page: "icons/index.html", canonical: SITE_ORIGIN + "/icons/" },
  { page: "docs/index.html", canonical: SITE_ORIGIN + "/docs/" },
  { page: "search/index.html", canonical: SITE_ORIGIN + "/models/" },
  { page: "404.html", canonical: SITE_ORIGIN + "/404.html" },
];

// Creator-only deep links. The site now serves only official creator rows, so
// these replace the pre-#23 reseller rows. The URL text must equal the static
// directory text (the codec itself is unit-tested with `~3A`/`~40` ids).
const DEEP_LINKS = [
  { provider: "deepseek", id: "deepseek-flash", url: "models/deepseek/deepseek-flash/" },
  { provider: "alibaba", id: "qwen3.8-max", url: "models/alibaba/qwen3.8-max/" },
  { provider: "tencent-tokenhub", id: "hy4", url: "models/tencent-tokenhub/hy4/" },
  { provider: "volcengine", id: "doubao-seed-2-2-turbo-261215", url: "models/volcengine/doubao-seed-2-2-turbo-261215/" },
];

async function pathExists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function countHtml(dir) {
  let count = 0;
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.isFile() && entry.name.endsWith(".html")) count += 1;
    }
  }
  await walk(dir);
  return count;
}

function assertCanonical(html, expected, label) {
  const match = /<link rel="canonical" href="([^"]+)"/.exec(html);
  if (!match || match[1] !== expected) {
    throw new Error(label + " canonical " + (match ? match[1] : "missing") + " != " + expected);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  let dir = path.join(ROOT, "_site-v2");
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--dir") {
      index += 1;
      if (!argv[index]) throw new Error("--dir requires a directory");
      dir = path.resolve(argv[index]);
    } else if (argv[index] === "--help" || argv[index] === "-h") {
      console.log("Usage: node scripts/verify-site-v2-artifact.mjs [--dir <_site-v2>]");
      return;
    } else {
      throw new Error("unknown argument: " + argv[index]);
    }
  }

  const cname = (await readFile(path.join(dir, "CNAME"), "utf8")).trim();
  if (cname !== CUSTOM_DOMAIN) throw new Error("CNAME " + JSON.stringify(cname) + " != " + CUSTOM_DOMAIN);
  if (!(await pathExists(path.join(dir, ".nojekyll")))) throw new Error("missing .nojekyll");
  for (const file of ["llms.txt", "llms-full.txt"]) {
    const text = await readFile(path.join(dir, file), "utf8");
    if (!text.startsWith("# ")) throw new Error(file + " must start with an H1 heading");
    if (!text.includes("Base URL:")) throw new Error(file + " is missing the Base URL line");
  }

  for (const route of ROUTES) {
    const html = await readFile(path.join(dir, route.page), "utf8");
    if (!html.includes('id="root"')) throw new Error("missing #root in " + route.page);
    assertCanonical(html, route.canonical, route.page);
    assertNoInlineScript(html, route.page);
  }
  const homeHtml = await readFile(path.join(dir, "index.html"), "utf8");
  assertPrerenderedRoot(homeHtml, "index.html");
  if (!homeHtml.includes('class="site-header"')) {
    throw new Error("index.html is missing the prerendered app header");
  }
  const notFound = await readFile(path.join(dir, "404.html"), "utf8");
  if (!notFound.includes('<meta name="robots" content="noindex" />')) {
    throw new Error("404.html is missing the noindex robots meta");
  }

  const meta = JSON.parse(await readFile(path.join(dir, "site-data/catalog-meta.json"), "utf8"));
  const search = JSON.parse(await readFile(path.join(dir, "site-data/search-index.json"), "utf8"));
  const models = meta.counts.models;
  const creatorCatalog = JSON.parse(
    await readFile(path.join(ROOT, "dist", "creators", "catalog.json"), "utf8"),
  );
  const expectedModels = creatorCatalog.audit.models;
  if (!Number.isInteger(models) || models !== expectedModels) {
    throw new Error("catalog model count " + models + " != creator catalog " + expectedModels);
  }
  if (meta.generatedFrom !== "dist/creators/catalog.json") {
    throw new Error("catalog metadata was not generated from the creator-only catalog");
  }
  if (!Array.isArray(search.models) || search.count !== search.models.length || search.count !== models) {
    throw new Error("search index count " + search.count + " != catalog " + models);
  }
  const deepseekSearch = search.models.find(
    (model) => model.provider === "deepseek" && model.id === "deepseek-flash",
  );
  if (!deepseekSearch || deepseekSearch.pricing?.timeTierCount !== 2) {
    throw new Error("search index is missing the DeepSeek off-peak/peak time tiers");
  }
  if (
    deepseekSearch.pricing?.currency !== "CNY" ||
    deepseekSearch.pricing?.peak?.input !== 2 ||
    deepseekSearch.pricing?.peak?.output !== 8
  ) {
    throw new Error("search index is missing the native-CNY DeepSeek peak prices");
  }
  const searchKeys = new Set();
  for (const model of search.models) {
    const key = model.provider + "/" + model.id;
    if (searchKeys.has(key)) throw new Error("duplicate search row " + key);
    searchKeys.add(key);
  }
  const deepseekRows = search.models.filter((model) => model.provider === "deepseek");
  if (deepseekRows.some((model) => model.id === "deepseek-v4.1-flash-1214")) {
    throw new Error("OpenRouter duplicate of the official DeepSeek Flash row is still in the search index");
  }

  const shardDir = path.join(dir, "site-data", "models");
  let deepseekDetail = null;
  for (const name of await readdir(shardDir)) {
    if (!name.endsWith(".json")) continue;
    const chunk = JSON.parse(await readFile(path.join(shardDir, name), "utf8"));
    const found = (chunk.models || []).find(
      (model) => model.provider === "deepseek" && model.id === "deepseek-flash",
    );
    if (found) {
      deepseekDetail = found;
      break;
    }
  }
  const peakTier = deepseekDetail?.pricing?.timeTiers?.find((tier) => tier.id === "peak");
  if (
    !peakTier ||
    deepseekDetail.pricing?.currency !== "CNY" ||
    peakTier.prices?.input !== 2 ||
    peakTier.prices?.output !== 8 ||
    peakTier.multiplier !== 2 ||
    peakTier.window?.timezone !== "UTC"
  ) {
    throw new Error("DeepSeek detail shard is missing the official peak time tier");
  }
  if (deepseekDetail.pricing?.status !== "official-time-tiers") {
    throw new Error("DeepSeek detail shard is missing the official time-tier status");
  }

  const iconManifest = JSON.parse(await readFile(path.join(dir, "icons", "manifest.json"), "utf8"));
  if (!Array.isArray(iconManifest.icons) || iconManifest.icons.length < 16) {
    throw new Error("icon manifest has fewer than 16 creator marks");
  }
  for (const name of ["LICENSE-lobe-icons", "NOTICE"]) {
    if (!(await pathExists(path.join(dir, "icons", name)))) {
      throw new Error("missing icon attribution file icons/" + name);
    }
  }
  for (const icon of iconManifest.icons) {
    if (!icon.manifest || !(await pathExists(path.join(dir, icon.manifest.replace(/^\//, ""))))) {
      throw new Error("missing per-icon manifest for " + icon.iconName);
    }
    for (const suffix of ["vector.svg", "32.webp", "128.webp", "128.png", "512.avif", "512-q60.avif"]) {
      if (!(await pathExists(path.join(dir, "icons", icon.iconName, suffix)))) {
        throw new Error("missing icon asset /icons/" + icon.iconName + "/" + suffix);
      }
    }
  }
  const packManifestPath = path.join(dir, "icons", "packs", "manifest.json");
  if (!(await pathExists(packManifestPath))) throw new Error("missing static icon pack manifest icons/packs/manifest.json");
  const packManifest = JSON.parse(await readFile(packManifestPath, "utf8"));
  const expectedPackIds = ["svg", "webp"];
  if (!Array.isArray(packManifest.packs) || packManifest.packs.length !== expectedPackIds.length) {
    throw new Error("static icon pack manifest must list SVG and WebP packs");
  }
  for (const packId of expectedPackIds) {
    const pack = packManifest.packs.find((entry) => entry.id === packId);
    if (!pack) throw new Error("missing static icon pack " + packId);
    if (pack.background !== "transparent" || pack.iconCount !== iconManifest.icons.length) {
      throw new Error("static icon pack " + packId + " metadata mismatch");
    }
    if (packId === "svg" && (pack.format !== "svg" || pack.file !== "/icons/packs/models-json-icons-svg.zip")) {
      throw new Error("static SVG pack format or URL mismatch");
    }
    if (
      packId === "webp" &&
      (pack.format !== "webp" || pack.size !== 512 || pack.file !== "/icons/packs/models-json-icons-webp.zip")
    ) {
      throw new Error("static WebP pack format, size or URL mismatch");
    }
    const packPath = path.join(dir, pack.file.replace(/^\//, ""));
    if (!(await pathExists(packPath))) throw new Error("missing static icon pack file " + pack.file);
    const packBytes = await readFile(packPath);
    if (packBytes.length !== pack.bytes) throw new Error("static icon pack " + packId + " byte count mismatch");
    if (createHash("sha256").update(packBytes).digest("hex") !== pack.sha256) {
      throw new Error("static icon pack " + packId + " sha256 mismatch");
    }
    if (packBytes.length > 2 * 1024 * 1024) {
      throw new Error("static icon pack " + packId + " exceeds the 2 MB budget");
    }
    if (!iconManifest.packs?.some((entry) => entry.id === packId && entry.file === pack.file)) {
      throw new Error("icons/manifest.json does not link the " + packId + " pack");
    }
  }

  const htmlCount = await countHtml(dir);
  // models/ also holds the browse shell (models/index.html); the rest are detail shells.
  const detailCount = (await countHtml(path.join(dir, "models"))) - 1;
  if (detailCount !== models) {
    throw new Error("detail shells " + detailCount + " != catalog " + models);
  }
  if (htmlCount !== models + ROUTES.length) {
    throw new Error("HTML shells " + htmlCount + " != " + (models + ROUTES.length));
  }

  for (const link of DEEP_LINKS) {
    const expected = modelShellPath(link.provider, link.id).replace(/index\.html$/, "");
    if (expected !== link.url) {
      throw new Error("codec drift: " + expected + " != " + link.url);
    }
    const file = path.join(dir, link.url, "index.html");
    if (!(await pathExists(file))) throw new Error("missing deep-link shell " + link.url);
    const html = await readFile(file, "utf8");
    if (!html.includes('id="root"')) throw new Error("missing #root in " + link.url);
    assertPrerenderedRoot(html, link.url);
    if (!html.includes('class="site-header"')) {
      throw new Error("missing prerendered app header in " + link.url);
    }
    assertCanonical(html, SITE_ORIGIN + "/" + link.url, link.url);
    if (!/<meta http-equiv="Content-Security-Policy"/.test(html)) {
      throw new Error("missing CSP meta in " + link.url);
    }
    assertNoInlineScript(html, link.url);
    const refs = parseAssetReferences(html);
    if (refs.length === 0) throw new Error("no asset references in " + link.url);
    for (const ref of refs) {
      if (!(await pathExists(path.join(dir, ref.slice(1))))) {
        throw new Error("missing asset " + ref + " referenced by " + link.url);
      }
    }
  }

  const sitemap = await readFile(path.join(dir, "sitemap.xml"), "utf8");
  if (!sitemap.includes("<loc>https://models.jixoai.com/models/</loc>")) {
    throw new Error("sitemap.xml is missing the models route");
  }
  if (!sitemap.includes('hreflang="ar"')) {
    throw new Error("sitemap.xml is missing locale alternates");
  }
  const modelsHtml = await readFile(path.join(dir, "models/index.html"), "utf8");
  for (const code of ["en", "zh-CN", "zh-TW", "ja", "ko", "fr", "de", "ru", "es", "ar", "pt-BR", "it", "x-default"]) {
    if (!modelsHtml.includes('hreflang="' + code + '"')) {
      throw new Error("models/index.html is missing hreflang=" + code);
    }
  }
  const detailHtml = await readFile(path.join(dir, DEEP_LINKS[0].url, "index.html"), "utf8");
  if (!detailHtml.includes('hreflang="x-default"')) {
    throw new Error("detail shell is missing x-default");
  }
  if ((detailHtml.match(/rel="alternate"/g) || []).length > 1) {
    throw new Error("detail shell must declare only x-default (no 12 alternates)");
  }

  await checkDataBudgets(dir, meta);

  const releaseBase = "https://github.com/jixoai/models-json/releases/latest/download";
  const releaseAssets = [
    "models.json",
    "models.lite.json",
    "models.csv",
    "models.lite.csv",
    "models.csv.columns.json",
    "models-catalog.schema.json",
    "patch.schema.json",
    "agents.json",
    "agents.lite.json",
    "agents.schema.json",
    "models-json-icons-svg.zip",
    "models-json-icons-webp.zip",
    "SHA256SUMS.txt",
  ];
  let releaseBundle = null;
  let sawReleaseBase = false;
  for (const entry of (await readdir(path.join(dir, "assets"))).sort()) {
    if (!entry.endsWith(".js")) continue;
    const text = await readFile(path.join(dir, "assets", entry), "utf8");
    if (!text.includes(releaseBase)) continue;
    sawReleaseBase = true;
    const missing = releaseAssets.filter((asset) => !text.includes(asset));
    if (missing.length > 0) continue;
    releaseBundle = entry;
    break;
  }
  if (!releaseBundle && sawReleaseBase) {
    throw new Error("no client bundle carries every release asset reference");
  }
  if (!releaseBundle) throw new Error("no client bundle references " + releaseBase);

  console.log(
    JSON.stringify(
      {
        dir: path.relative(ROOT, dir) || ".",
        cname,
        hostingFiles: ["CNAME", ".nojekyll"],
        models,
        htmlShells: htmlCount,
        detailShells: detailCount,
        prerendered: { home: true, models: detailCount },
        routes: ROUTES.map((route) => route.page),
        deepLinks: DEEP_LINKS.map((link) => link.url),
        releaseBundle,
        dataBudgets: "ok",
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
