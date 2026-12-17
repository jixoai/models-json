#!/usr/bin/env node
// Verify the assembled site v2 artifact before GitHub Pages uploads it.
//
// Focuses on deployment-critical facts that the build-time validation does not
// hard-code: GitHub Pages hosting files, the shell count implied by the catalog,
// the issue #8 deep links (URL text must equal the static directory text), route
// canonicals, asset references, and the data budgets.

import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoInlineScript,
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
  { page: "search/index.html", canonical: SITE_ORIGIN + "/models/" },
  { page: "404.html", canonical: SITE_ORIGIN + "/404.html" },
];

// Issue #8 acceptance URLs. Provider/id pairs must encode to the exact URL text.
const DEEP_LINKS = [
  { provider: "amazon-bedrock", id: "amazon.nova-2-lite-v1:0", url: "models/amazon-bedrock/amazon.nova-2-lite-v1~3A0/" },
  { provider: "cloudflare-workers-ai", id: "@cf/aisingapore/gemma-sea-lion-v4-27b-it", url: "models/cloudflare-workers-ai/~40cf/aisingapore/gemma-sea-lion-v4-27b-it/" },
  { provider: "edenai", id: "~claude-opus-latest", url: "models/edenai/~7Eclaude-opus-latest/" },
  { provider: "abacus", id: "MiniMaxAI/MiniMax-M3", url: "models/abacus/MiniMaxAI/MiniMax-M3/" },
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

  for (const route of ROUTES) {
    const html = await readFile(path.join(dir, route.page), "utf8");
    if (!html.includes('id="root"')) throw new Error("missing #root in " + route.page);
    assertCanonical(html, route.canonical, route.page);
    assertNoInlineScript(html, route.page);
  }
  const notFound = await readFile(path.join(dir, "404.html"), "utf8");
  if (!notFound.includes('<meta name="robots" content="noindex" />')) {
    throw new Error("404.html is missing the noindex robots meta");
  }

  const meta = JSON.parse(await readFile(path.join(dir, "site-data/catalog-meta.json"), "utf8"));
  const search = JSON.parse(await readFile(path.join(dir, "site-data/search-index.json"), "utf8"));
  const models = meta.counts.models;
  // Lower-bound sanity floor only: the deployed catalog grows daily, so the
  // exact shell count always derives from this artifact's catalog metadata.
  if (!Number.isInteger(models) || models < 10000) {
    throw new Error("unexpected catalog model count " + models);
  }
  if (!Array.isArray(search.models) || search.count !== search.models.length || search.count !== models) {
    throw new Error("search index count " + search.count + " != catalog " + models);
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
    "SHA256SUMS.txt",
  ];
  let releaseBundle = null;
  for (const entry of await readdir(path.join(dir, "assets"))) {
    if (!entry.endsWith(".js")) continue;
    const text = await readFile(path.join(dir, "assets", entry), "utf8");
    if (text.includes(releaseBase)) {
      releaseBundle = entry;
      for (const asset of releaseAssets) {
        if (!text.includes(asset)) throw new Error("bundle " + entry + " is missing release asset " + asset);
      }
      break;
    }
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
