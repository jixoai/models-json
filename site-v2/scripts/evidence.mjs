import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EVIDENCE = path.resolve(HERE, "..", "evidence");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:13681";
const DEVICE_SCALE_FACTOR = 2;

const ROUTES = [
  {
    name: "home",
    path: "/",
    ready: () => Boolean(document.querySelector("h1")?.textContent?.includes("Every model")),
  },
  {
    name: "browse",
    path: "/models/",
    ready: () => /Showing|No models match/.test(document.body.innerText),
  },
  {
    name: "detail",
    path: "/models/deepseek/deepseek-flash/",
    ready: () => Boolean(document.querySelector("h1")?.textContent?.includes("DeepSeek V4.1 Flash")),
  },
  {
    name: "calculator",
    path: "/calculator/?model=deepseek%2Fdeepseek-flash",
    ready: () => document.body.innerText.includes("Total per turn"),
  },
];

const VIEWPORTS = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];

const THEMES = ["light", "dark"];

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
  if (!found) {
    throw new Error("No Chrome/Chromium found. Set CHROME_PATH to a Chromium executable.");
  }
  return found;
}

function commit() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: HERE, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

async function waitForReady(page, ready) {
  await page.waitForFunction(ready, null, { timeout: 30000 });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(250);
}

async function main() {
  await mkdir(EVIDENCE, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const screenshots = [];
  const consoleErrors = [];
  const overflows = [];

  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      const context = await browser.newContext({
        viewport,
        colorScheme: theme,
        deviceScaleFactor: DEVICE_SCALE_FACTOR,
        reducedMotion: "reduce",
      });
      await context.addInitScript((value) => {
        localStorage.setItem("models-json.site-v2.theme", value);
      }, theme);
      const page = await context.newPage();
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push({ theme, width: viewport.width, text: message.text() });
      });
      page.on("pageerror", (error) => {
        consoleErrors.push({ theme, width: viewport.width, text: String(error) });
      });

      for (const route of ROUTES) {
        await page.goto(BASE_URL + route.path, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(
          (expected) => (expected === "dark"
            ? document.documentElement.classList.contains("dark")
            : !document.documentElement.classList.contains("dark")),
          theme,
        );
        await waitForReady(page, route.ready);
        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        if (metrics.scrollWidth > metrics.clientWidth + 1) {
          overflows.push({ route: route.name, theme, width: viewport.width, ...metrics });
        }
        const file = path.join(EVIDENCE, route.name + "-" + theme + "-" + viewport.width + ".png");
        await page.screenshot({ path: file, fullPage: true });
        const bytes = await (await import("node:fs/promises")).readFile(file);
        screenshots.push({
          route: route.name,
          path: route.path,
          theme,
          width: viewport.width,
          height: viewport.height,
          file: path.relative(EVIDENCE, file),
          bytes: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
      }
      await context.close();
    }
  }

  await browser.close();
  const manifest = {
    commit: commit(),
    baseUrl: BASE_URL,
    deviceScaleFactor: DEVICE_SCALE_FACTOR,
    generatedAt: new Date().toISOString(),
    browser: chromePath(),
    screenshots,
    consoleErrors,
    overflows,
  };
  await writeFile(path.join(EVIDENCE, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  const cards = screenshots
    .map(
      (shot) =>
        '<figure><img src="' +
        shot.file +
        '" alt="' +
        shot.route +
        " " +
        shot.theme +
        " " +
        shot.width +
        '" loading="lazy"><figcaption>' +
        shot.route +
        " · " +
        shot.theme +
        " · " +
        shot.width +
        " px · " +
        Math.round(shot.bytes / 1024) +
        " KB</figcaption></figure>",
    )
    .join("\n");
  const report = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>site v2 evidence</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;background:#f4f4f5;color:#18181b}h1{font-size:1.5rem}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1.25rem}figure{margin:0;background:#fff;border:1px solid #d4d4d8;border-radius:12px;overflow:hidden}img{display:block;width:100%;height:auto;background:#e4e4e7}figcaption{padding:.6rem .8rem;font-size:.8rem;color:#52525b}</style>
</head><body><h1>models-json site v2 evidence</h1>
<p>Commit ${manifest.commit} · ${screenshots.length} screenshots · console errors: ${consoleErrors.length} · horizontal overflows: ${overflows.length}</p>
<main>${cards}</main></body></html>`;
  await writeFile(path.join(EVIDENCE, "index.html"), report);
  console.log(
    JSON.stringify(
      { screenshots: screenshots.length, consoleErrors: consoleErrors.length, overflows: overflows.length },
      null,
      2,
    ),
  );
  if (consoleErrors.length > 0 || overflows.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
