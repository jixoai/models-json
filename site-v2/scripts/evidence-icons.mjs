// Targeted screenshots for the brand icon slice: model cards/detail with
// ModelIcon and the /icons/ service (color + monochrome marks, matrix and
// preview) at 1280/390 in light and dark. Run from a clean committed worktree
// with a preview server at BASE_URL (default http://127.0.0.1:13681).

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(HERE, "..", "..");
const OUT = path.resolve(SITE_ROOT, "evidence", "icons");
const DIST = path.resolve(SITE_ROOT, "dist");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:13681";
const DPR = 2;

const ROUTES = [
  {
    key: "icons-color",
    path: "/icons/?icon=deepseek",
    ready: () =>
      Boolean(document.querySelector("h1")?.textContent?.includes("Brand icon service")) &&
      document.body.innerText.includes("bytes selected"),
  },
  {
    key: "icons-mono",
    path: "/icons/?icon=openai",
    ready: () =>
      Boolean(document.querySelector("h1")?.textContent?.includes("Brand icon service")) &&
      document.body.innerText.includes("Preview ink: light"),
  },
  {
    key: "model",
    path: "/models/deepseek/deepseek-flash/",
    ready: () =>
      Boolean(document.querySelector("h1")?.textContent?.includes("DeepSeek V4.1 Flash")) &&
      Boolean(document.querySelector("picture.model-icon img")),
  },
  {
    key: "home",
    path: "/",
    ready: () =>
      Boolean(document.querySelector("h1")?.textContent?.includes("Every model")) &&
      Boolean(document.querySelector("picture.model-icon img")),
  },
];

const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];
const THEMES = ["light", "dark"];

function git(args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
}

function assertCleanWorktree() {
  const status = git([
    "status",
    "--porcelain",
    "--untracked-files=all",
    "--",
    ".",
    ":(exclude)site-v2/evidence",
  ]);
  if (status) {
    throw new Error("Evidence must be generated from a clean worktree; commit the code first.\n" + status);
  }
}

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    path.join(
      process.env.HOME || "",
      "Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    ),
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error("No Chrome/Chromium found. Set CHROME_PATH.");
  return found;
}

async function artifactHash() {
  if (!existsSync(DIST)) throw new Error("site-v2/dist is missing; run pnpm --prefix site-v2 build");
  const hash = createHash("sha256");
  const files = [];
  async function walk(current) {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.isFile()) files.push(target);
    }
  }
  await walk(DIST);
  for (const file of files) {
    hash.update(path.relative(DIST, file));
    hash.update("\0");
    hash.update(await readFile(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}

async function main() {
  assertCleanWorktree();
  if (!existsSync(path.join(DIST, "index.html"))) throw new Error("site-v2/dist is missing");
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const screenshots = [];
  const consoleErrors = [];
  const overflows = [];
  try {
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        const context = await browser.newContext({
          viewport,
          colorScheme: theme,
          deviceScaleFactor: DPR,
          reducedMotion: "reduce",
        });
        await context.addInitScript((value) => localStorage.setItem("models-json.site-v2.theme", value), theme);
        const page = await context.newPage();
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push({ theme, width: viewport.width, text: message.text() });
        });
        page.on("pageerror", (error) => consoleErrors.push({ theme, width: viewport.width, text: String(error) }));
        for (const route of ROUTES) {
          await page.goto(BASE_URL + route.path, { waitUntil: "domcontentloaded" });
          await page.waitForFunction(
            (expected) =>
              expected === "dark"
                ? document.documentElement.classList.contains("dark")
                : !document.documentElement.classList.contains("dark"),
            theme,
          );
          await page.waitForFunction(route.ready, null, { timeout: 30000 });
          await page.evaluate(() => document.fonts?.ready);
          await page.evaluate(async () => {
            await Promise.all(
              Array.from(document.querySelectorAll("img")).map((img) =>
                img.complete ? Promise.resolve() : new Promise((resolve) => {
                  img.addEventListener("load", resolve, { once: true });
                  img.addEventListener("error", resolve, { once: true });
                }),
              ),
            );
          });
          await page.waitForTimeout(200);
          const metrics = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          if (metrics.scrollWidth > metrics.clientWidth + 1) {
            overflows.push({ route: route.key, theme, width: viewport.width, ...metrics });
          }
          const file = path.join(OUT, route.key + "-" + theme + "-" + viewport.width + ".png");
          await page.screenshot({ path: file, fullPage: route.key.startsWith("icons-") ? false : true });
          const bytes = await readFile(file);
          screenshots.push({
            route: route.key,
            path: route.path,
            theme,
            width: viewport.width,
            height: viewport.height,
            file: path.relative(OUT, file),
            bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
          });
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  const expected = ROUTES.length * THEMES.length * VIEWPORTS.length;
  const manifest = {
    codeHead: git(["rev-parse", "HEAD"]),
    baseUrl: BASE_URL,
    artifactHash: await artifactHash(),
    deviceScaleFactor: DPR,
    generatedAt: new Date().toISOString(),
    matrix: {
      routes: ROUTES.map((route) => route.key),
      themes: THEMES,
      widths: VIEWPORTS.map((viewport) => viewport.width),
      expected,
      covered: screenshots.length,
      uncovered: Math.max(0, expected - screenshots.length),
    },
    screenshots,
    consoleErrors,
    overflows,
  };
  await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  const cards = screenshots
    .map(
      (shot) =>
        `<figure><img src="${shot.file}" alt="${shot.route} ${shot.theme} ${shot.width}" loading="lazy"><figcaption>${shot.route} · ${shot.theme} · ${shot.width}px · ${Math.round(shot.bytes / 1024)} KB</figcaption></figure>`,
    )
    .join("\n");
  const report = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>brand icon evidence</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;background:#f4f4f5;color:#18181b}h1{font-size:1.5rem}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1.25rem}figure{margin:0;background:#fff;border:1px solid #d4d4d8;border-radius:12px;overflow:hidden}img{display:block;width:100%;height:auto;background:#e4e4e7}figcaption{padding:.6rem .8rem;font-size:.8rem;color:#52525b}</style>
</head><body><h1>models-json brand icon evidence</h1>
<p>Code head ${manifest.codeHead} · artifact ${manifest.artifactHash.slice(0, 12)} · ${screenshots.length}/${expected} screenshots · console errors: ${consoleErrors.length} · overflows: ${overflows.length}</p>
<main>${cards}</main></body></html>`;
  await writeFile(path.join(OUT, "index.html"), report);
  console.log(JSON.stringify({ codeHead: manifest.codeHead, artifactHash: manifest.artifactHash, screenshots: screenshots.length, consoleErrors: consoleErrors.length, overflows: overflows.length }, null, 2));
  if (consoleErrors.length || overflows.length || manifest.matrix.uncovered > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
