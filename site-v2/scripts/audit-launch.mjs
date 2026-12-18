// Automated launch audit for the final site: route availability, console/page
// errors, external requests, horizontal overflow, document metadata, image
// dimensions/alt, form control labels, accessible names, debug/fixture text,
// LCP and CLS on every route at 1280/390 in light/dark at the preview server.
// Writes site-v2/evidence/launch-audit.json and exits non-zero on a failure.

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
const OUT = path.resolve(SITE_ROOT, "evidence", "launch-audit.json");
const DIST = path.resolve(SITE_ROOT, "dist");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:13681";

const ROUTES = [
  { key: "home", path: "/", ready: () => Boolean(document.querySelector("h1")) },
  { key: "browse", path: "/models/", ready: () => /Showing/.test(document.body.innerText) },
  {
    key: "model",
    path: "/models/deepseek/deepseek-flash/",
    ready: () => Boolean(document.querySelector("h1")?.textContent?.includes("DeepSeek")),
  },
  {
    key: "calculator",
    path: "/calculator/?model=deepseek%2Fdeepseek-flash",
    ready: () => document.body.innerText.includes("Total per turn"),
  },
  {
    key: "icons",
    path: "/icons/?icon=deepseek",
    ready: () => document.body.innerText.includes("bytes selected"),
  },
  { key: "not-found", path: "/this-route-does-not-exist", ready: () => document.body.innerText.includes("Page not found") },
];
const THEMES = ["light", "dark"];
const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];

function git(args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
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
  await mkdir(path.dirname(OUT), { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const cells = [];
  const globalFailures = [];
  try {
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        const context = await browser.newContext({
          viewport,
          colorScheme: theme,
          deviceScaleFactor: 1,
          reducedMotion: "reduce",
        });
        await context.addInitScript((value) => {
          localStorage.setItem("models-json.site-v2.theme", value);
          window.__perf = { lcp: 0, cls: 0 };
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) window.__perf.lcp = Math.max(window.__perf.lcp, entry.startTime);
            }).observe({ type: "largest-contentful-paint", buffered: true });
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (!entry.hadRecentInput) window.__perf.cls += entry.value;
              }
            }).observe({ type: "layout-shift", buffered: true });
          } catch {
            // Observers unavailable in this browser.
          }
        }, theme);
        for (const route of ROUTES) {
          const page = await context.newPage();
          const consoleErrors = [];
          const pageErrors = [];
          const externalRequests = [];
          page.on("console", (message) => {
            if (message.type() === "error") consoleErrors.push(message.text());
          });
          page.on("pageerror", (error) => pageErrors.push(String(error)));
          page.on("request", (request) => {
            const url = request.url();
            if (!url.startsWith(BASE_URL) && !url.startsWith("data:") && !url.startsWith("blob:")) {
              externalRequests.push(url);
            }
          });
          const response = await page.goto(BASE_URL + route.path, { waitUntil: "domcontentloaded" });
          await page.waitForFunction(route.ready, null, { timeout: 30000 });
          await page.evaluate(() => document.fonts?.ready);
          await page.waitForTimeout(500);
          const audit = await page.evaluate(() => {
            const failures = [];
            const text = document.body.innerText;
            const meta = (selector) => document.querySelector(selector);
            if (!meta('meta[name="description"]')?.getAttribute("content")) failures.push("missing meta description");
            if (!meta('link[rel="canonical"]')?.getAttribute("href")) failures.push("missing canonical");
            if (!document.title) failures.push("missing title");
            if (!document.documentElement.lang) failures.push("missing html lang");
            if (!["ltr", "rtl"].includes(document.documentElement.dir)) failures.push("missing html dir");
            if (!document.querySelector("main h1, main h2")) failures.push("missing main heading");
            const metrics = {
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth,
            };
            if (metrics.scrollWidth > metrics.clientWidth + 1) failures.push("horizontal overflow");
            for (const img of document.querySelectorAll("img")) {
              if (!img.getAttribute("width") || !img.getAttribute("height")) failures.push("img missing dimensions: " + (img.getAttribute("src") || img.alt));
              if (!img.hasAttribute("alt")) failures.push("img missing alt attribute: " + (img.getAttribute("src") || ""));
            }
            const accessibleName = (element) =>
              (element.getAttribute("aria-label") || "").trim() ||
              (element.getAttribute("title") || "").trim() ||
              (element.textContent || "").trim() ||
              (element.querySelector("img[alt]")?.getAttribute("alt") || "").trim();
            for (const control of document.querySelectorAll("button, a[href], [role=button]")) {
              if (!accessibleName(control)) failures.push("unnamed interactive element: " + control.outerHTML.slice(0, 80));
            }
            for (const control of document.querySelectorAll("input:not([type=hidden]), select, textarea")) {
              if (control.getAttribute("aria-hidden") === "true" || control.getAttribute("tabindex") === "-1") continue;
              const id = control.getAttribute("id");
              const labelled =
                control.getAttribute("aria-label") ||
                control.getAttribute("aria-labelledby") ||
                (id && document.querySelector('label[for="' + CSS.escape(id) + '"]')) ||
                control.closest("label");
              if (!labelled) failures.push("unlabelled form control: " + control.outerHTML.slice(0, 80));
            }
            for (const pattern of [/lorem ipsum/i, /\bTODO\b/, /\bFIXME\b/, /\bNaN\b/]) {
              if (pattern.test(text)) failures.push("debug/fixture text matched " + pattern);
            }
            let smallTargets = 0;
            if (window.innerWidth <= 390) {
              for (const control of document.querySelectorAll("button, [role=button]")) {
                const rect = control.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44)) smallTargets += 1;
              }
            }
            return {
              failures,
              metrics,
              smallTargets,
              h1Count: document.querySelectorAll("h1").length,
              images: document.querySelectorAll("img").length,
              lang: document.documentElement.lang,
              dir: document.documentElement.dir,
              perf: window.__perf || { lcp: 0, cls: 0 },
            };
          });
          const failures = [...audit.failures];
          if (!response || response.status() !== 200) failures.push("HTTP status " + (response ? response.status() : "none"));
          if (consoleErrors.length) failures.push("console errors: " + consoleErrors.join(" | "));
          if (pageErrors.length) failures.push("page errors: " + pageErrors.join(" | "));
          if (externalRequests.length) failures.push("external requests: " + [...new Set(externalRequests)].join(" | "));
          if (audit.perf.lcp > 2000) failures.push("LCP " + Math.round(audit.perf.lcp) + "ms > 2000ms");
          if (audit.perf.cls >= 0.05) failures.push("CLS " + audit.perf.cls.toFixed(4) + " >= 0.05");
          cells.push({
            route: route.key,
            path: route.path,
            theme,
            width: viewport.width,
            httpStatus: response?.status() ?? null,
            lang: audit.lang,
            dir: audit.dir,
            h1Count: audit.h1Count,
            images: audit.images,
            smallTouchTargets: audit.smallTargets,
            lcpMs: Math.round(audit.perf.lcp),
            cls: Number(audit.perf.cls.toFixed(4)),
            failures,
          });
          if (failures.length > 0) {
            globalFailures.push({ route: route.key, theme, width: viewport.width, failures });
          }
          await page.close();
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  const report = {
    codeHead: git(["rev-parse", "HEAD"]),
    artifactHash: await artifactHash(),
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    method: {
      lcp: "PerformanceObserver largest-contentful-paint (local preview, unthrottled)",
      cls: "PerformanceObserver layout-shift without recent input",
      inp: "not measured synthetically; requires field/synthetic interaction harness",
      touchTargets: "buttons and role=button smaller than 44px at 390px are counted as informational smallTouchTargets",
    },
    summary: {
      cells: cells.length,
      failures: globalFailures.length,
      maxLcpMs: Math.max(...cells.map((cell) => cell.lcpMs), 0),
      maxCls: Math.max(...cells.map((cell) => cell.cls), 0),
      maxSmallTouchTargets: Math.max(...cells.map((cell) => cell.smallTouchTargets), 0),
    },
    cells,
    failures: globalFailures,
  };
  await writeFile(OUT, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report.summary, null, 2));
  if (globalFailures.length > 0) {
    console.error(JSON.stringify(globalFailures, null, 2));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
