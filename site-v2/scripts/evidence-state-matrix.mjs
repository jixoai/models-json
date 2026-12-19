// Full route × state × theme × width evidence matrix for launch acceptance.
//
// Every screenshot is driven by a real state trigger: a held same-origin
// request for loading, an aborted request for error, a real empty query/route,
// and default data for success. Permission is recorded as N/A with a rationale
// (public read-only site without accounts or roles); no fake state is mocked
// into the UI. Writes screenshots, manifest.json and a generated report.html to
// site-v2/evidence/state-matrix/. Run from a clean committed worktree with a
// preview server at BASE_URL.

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
const OUT = path.resolve(SITE_ROOT, "evidence", "state-matrix");
const DIST = path.resolve(SITE_ROOT, "dist");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:13681";
const THEMES = ["light", "dark"];
const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];
const PERMISSION_NA = "Public read-only site: there are no accounts, roles or restricted content.";

const ROUTES = [
  {
    key: "home",
    path: "/",
    successReady: () => Boolean(document.querySelector("h1")?.textContent?.includes("Every model")),
    loadingPattern: "**/site-data/catalog-meta.json",
    errorPattern: "**/site-data/catalog-meta.json",
    errorReady: () => Boolean(document.querySelector('[role="alert"]')),
    empty: { na: "The catalog snapshot is always present once it loads; there is no empty-home state." },
  },
  {
    key: "browse",
    path: "/models/",
    successReady: () =>
      Boolean(document.querySelector("h1")?.textContent?.includes("Models")) &&
      /Showing/.test(document.body.innerText),
    loadingPattern: "**/site-data/search-index.json",
    errorPattern: "**/site-data/search-index.json",
    errorReady: () => Boolean(document.querySelector('[role="alert"]')),
    empty: {
      path: "/models/?q=zzzz-no-match",
      trigger: "Query with no matches",
      ready: () => document.body.innerText.includes("No models match"),
    },
  },
  {
    key: "model",
    path: "/models/deepseek/deepseek-flash/",
    successReady: () =>
      Boolean(document.querySelector("h1")?.textContent?.includes("DeepSeek V4.1 Flash")),
    loadingPattern: "**/site-data/models/*.json",
    errorPattern: "**/site-data/models/*.json",
    errorReady: () => Boolean(document.querySelector('[role="alert"]')),
    empty: {
      path: "/models/deepseek/missing-model/",
      trigger: "Unknown provider/id in the route",
      ready: () => document.body.innerText.includes("Model not found"),
    },
  },
  {
    key: "calculator",
    path: "/calculator/?model=deepseek%2Fdeepseek-flash",
    successReady: () => document.body.innerText.includes("Total per step"),
    loadingPattern: "**/site-data/models/*.json",
    errorPattern: "**/site-data/models/*.json",
    errorReady: () => Boolean(document.querySelector('[role="alert"]')),
    empty: {
      path: "/calculator/?model=custom%3Amissing-custom",
      trigger: "Unknown custom model id in the URL",
      ready: () => document.body.innerText.includes("Custom model not found"),
    },
  },
  {
    key: "icons",
    path: "/icons/?icon=deepseek",
    successReady: () =>
      Boolean(document.querySelector("h1")?.textContent?.includes("Brand icon service")) &&
      document.body.innerText.includes("bytes selected"),
    loadingPattern: "**/icons/manifest.json",
    errorPattern: "**/icons/manifest.json",
    errorReady: () => Boolean(document.querySelector('[role="alert"]')),
    empty: {
      fillFilter: "zzzz-no-icon",
      trigger: "Icon filter query with no matches",
      ready: () => document.body.innerText.includes("No icon matches"),
    },
  },
  {
    key: "not-found",
    path: "/this-route-does-not-exist",
    successReady: () => document.body.innerText.includes("Page not found"),
    statesOverride: { loading: "n/a", empty: "n/a", error: "n/a" },
    naReasons: {
      loading: "404 renders a static empty state without a data request.",
      empty: "The 404 page is itself the empty/not-found state.",
      error: "No data request exists on the 404 route.",
    },
  },
];

const STATES = ["loading", "empty", "error", "permission", "success"];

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

function isNa(route, state) {
  if (state === "permission") return PERMISSION_NA;
  if (route.statesOverride?.[state] === "n/a") return route.naReasons[state];
  if (state === "empty" && route.empty?.na) return route.empty.na;
  return null;
}

async function captureCell(context, theme, viewport, route, state) {
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    // Aborting the same-origin request is the real error-state trigger; the
    // browser's expected net::ERR_FAILED resource log is not an app error.
    if (state === "error" && /Failed to load resource: net::ERR_FAILED/.test(message.text())) return;
    if (message.type() === "error") consoleErrors.push({ theme, width: viewport.width, route: route.key, state, text: message.text() });
  });
  page.on("pageerror", (error) => consoleErrors.push({ theme, width: viewport.width, route: route.key, state, text: String(error) }));
  let trigger = "Default committed data";
  let url = route.path;
  try {
    if (state === "loading") {
      trigger = "Request held pending (" + route.loadingPattern + ")";
      await page.route(route.loadingPattern, () => {
        // Intentionally never continue: the same-origin request stays pending.
      });
    } else if (state === "error") {
      trigger = "Same-origin request aborted (" + route.errorPattern + ")";
      await page.route(route.errorPattern, (requestRoute) => requestRoute.abort("failed"));
    } else if (state === "empty") {
      url = route.empty.path ?? route.path;
      trigger = route.empty.trigger;
    }
    await page.goto(BASE_URL + url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      (expected) =>
        expected === "dark"
          ? document.documentElement.classList.contains("dark")
          : !document.documentElement.classList.contains("dark"),
      theme,
    );
    if (state === "loading") {
      await page.waitForFunction(
        () =>
          Boolean(document.querySelector('[data-slot="skeleton"]')) &&
          [...document.querySelectorAll('[role="status"]')].some((node) => node.textContent && node.textContent.length > 0),
        null,
        { timeout: 30000 },
      );
    } else if (state === "error") {
      await page.waitForFunction(route.errorReady, null, { timeout: 30000 });
    } else if (state === "empty") {
      if (route.empty.fillFilter) {
        await page.waitForFunction(route.successReady, null, { timeout: 30000 });
        await page.fill('[aria-label="Filter icons"]', route.empty.fillFilter);
      }
      await page.waitForFunction(route.empty.ready, null, { timeout: 30000 });
    } else {
      await page.waitForFunction(route.successReady, null, { timeout: 30000 });
    }
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(150);
    await page.evaluate((kind) => {
      const target =
        kind === "error"
          ? document.querySelector('[role="alert"]')
          : kind === "loading"
            ? [...document.querySelectorAll('[role="status"]')].find((node) => node.textContent)
            : kind === "empty"
              ? [...document.querySelectorAll("h2")].find((node) => /No |not found|matches/i.test(node.textContent || "")) || document.querySelector('[role="alert"]')
              : null;
      if (target) target.scrollIntoView({ block: "center" });
      else window.scrollTo(0, 0);
    }, state === "success" ? "success" : state);
    await page.waitForTimeout(100);
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    const file = route.key + "-" + state + "-" + theme + "-" + viewport.width + ".png";
    await page.screenshot({ path: path.join(OUT, file), fullPage: false });
    const bytes = await readFile(path.join(OUT, file));
    return {
      trigger,
      url,
      screenshot: {
        route: route.key,
        state,
        path: url,
        theme,
        width: viewport.width,
        height: viewport.height,
        file,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      },
      overflow: metrics.scrollWidth > metrics.clientWidth + 1 ? { ...metrics, route: route.key, state, theme, width: viewport.width } : null,
      consoleErrors,
    };
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
    await page.close().catch(() => {});
  }
}

async function main() {
  assertCleanWorktree();
  if (!existsSync(path.join(DIST, "index.html"))) throw new Error("site-v2/dist is missing");
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const cells = [];
  const screenshots = [];
  const consoleErrors = [];
  const overflows = [];
  try {
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        const context = await browser.newContext({
          viewport,
          colorScheme: theme,
          deviceScaleFactor: 1,
          reducedMotion: "reduce",
        });
        await context.addInitScript((value) => localStorage.setItem("models-json.site-v2.theme", value), theme);
        for (const route of ROUTES) {
          for (const state of STATES) {
            const na = isNa(route, state);
            if (na) {
              cells.push({ route: route.key, state, theme, width: viewport.width, status: "n/a", reason: na });
              continue;
            }
            const result = await captureCell(context, theme, viewport, route, state);
            cells.push({
              route: route.key,
              state,
              theme,
              width: viewport.width,
              status: "covered",
              trigger: result.trigger,
              url: result.url,
              file: result.screenshot.file,
            });
            screenshots.push(result.screenshot);
            consoleErrors.push(...result.consoleErrors);
            if (result.overflow) overflows.push(result.overflow);
          }
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  const expected = ROUTES.length * STATES.length * THEMES.length * VIEWPORTS.length;
  const naCount = cells.filter((cell) => cell.status === "n/a").length;
  const manifest = {
    codeHead: git(["rev-parse", "HEAD"]),
    baseUrl: BASE_URL,
    artifactHash: await artifactHash(),
    generatedAt: new Date().toISOString(),
    matrix: {
      routes: ROUTES.map((route) => route.key),
      states: STATES,
      themes: THEMES,
      widths: VIEWPORTS.map((viewport) => viewport.width),
      expectedCells: expected,
      covered: screenshots.length,
      na: naCount,
      uncovered: Math.max(0, expected - screenshots.length - naCount),
    },
    nonApplicable: [
      { state: "permission", reason: PERMISSION_NA },
      { route: "home", state: "empty", reason: ROUTES[0].empty.na },
    ],
    cells,
    screenshots,
    consoleErrors,
    overflows,
  };
  await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  const rows = ROUTES.map((route) => {
    const stateCells = STATES.map((state) => {
      const covered = screenshots.filter((shot) => shot.route === route.key && shot.state === state).length;
      if (covered > 0) return `<td>✓ ${covered}</td>`;
      const na = cells.find((cell) => cell.route === route.key && cell.state === state && cell.status === "n/a");
      return na ? `<td title="${na.reason}">N/A</td>` : "<td>—</td>";
    }).join("");
    return `<tr><th scope="row">${route.key}</th>${stateCells}</tr>`;
  }).join("\n");
  const cards = screenshots
    .map(
      (shot) =>
        `<figure><img src="${shot.file}" alt="${shot.route} ${shot.state} ${shot.theme} ${shot.width}" loading="lazy"><figcaption>${shot.route} · ${shot.state} · ${shot.theme} · ${shot.width}px · ${Math.round(shot.bytes / 1024)} KB</figcaption></figure>`,
    )
    .join("\n");
  const report = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>state matrix evidence</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;background:#f4f4f5;color:#18181b}h1{font-size:1.5rem}table{border-collapse:collapse;background:#fff;margin:1rem 0}th,td{border:1px solid #d4d4d8;padding:.4rem .7rem;font-size:.85rem}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:1rem}figure{margin:0;background:#fff;border:1px solid #d4d4d8;border-radius:12px;overflow:hidden}img{display:block;width:100%;height:auto;background:#e4e4e7}figcaption{padding:.5rem .7rem;font-size:.78rem;color:#52525b}</style>
</head><body><h1>models-json state matrix evidence</h1>
<p>Code head ${manifest.codeHead} · artifact ${manifest.artifactHash.slice(0, 12)} · ${screenshots.length} covered + ${naCount} N/A = ${manifest.matrix.covered + manifest.matrix.na}/${expected} cells · UNCOVERED=${manifest.matrix.uncovered} · console errors: ${consoleErrors.length} · overflows: ${overflows.length}</p>
<p>Permission is N/A on every route: ${PERMISSION_NA}</p>
<table><caption>Route × state coverage (all themes/widths)</caption><thead><tr><th>Route</th>${STATES.map((state) => `<th>${state}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
<main>${cards}</main></body></html>`;
  await writeFile(path.join(OUT, "report.html"), report);
  console.log(
    JSON.stringify(
      {
        codeHead: manifest.codeHead,
        artifactHash: manifest.artifactHash,
        expectedCells: expected,
        covered: screenshots.length,
        na: naCount,
        uncovered: manifest.matrix.uncovered,
        consoleErrors: consoleErrors.length,
        overflows: overflows.length,
      },
      null,
      2,
    ),
  );
  if (consoleErrors.length || overflows.length || manifest.matrix.uncovered > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
