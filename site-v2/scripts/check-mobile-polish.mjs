#!/usr/bin/env node
// Narrow-viewport regressions for the model detail page (#14, #15).
//
// Expects a running preview server (pnpm --prefix site-v2 preview) and a local
// Chrome/Chromium. Asserts that the pricing table scrolls horizontally with the
// last column reachable at 320/360/390, and that long unbroken model names wrap
// inside the heading card. Writes screenshots and report.json to
// site-v2/evidence/mobile-polish/.

import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = path.resolve(HERE, "..");
const OUT = path.join(SITE_ROOT, "evidence", "mobile-polish");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:13681";
const WIDTHS = [320, 360, 390, 1280];
const TABLE_PATH = "/models/deepseek/deepseek-flash/";
const LONG_H1_PATH = "/models/siliconflow-cn/PaddlePaddle/PaddleOCR-VL-1.5/";

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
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

async function waitForHeading(page, text) {
  await page.waitForFunction(
    (needle) => document.querySelector("h1")?.textContent?.includes(needle),
    text,
    { timeout: 30000 },
  );
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(150);
}

async function readTable(page) {
  return page.evaluate(() => {
    const card = [...document.querySelectorAll('[data-slot="card"]')].find((node) =>
      [...node.querySelectorAll('[data-slot="card-title"]')].some(
        (title) => title.textContent?.trim() === "Pricing",
      ),
    );
    const container = card?.querySelector('[data-slot="table-container"]');
    const cacheWrite = [...(card?.querySelectorAll('[data-slot="table-head"]') || [])].find(
      (node) => node.textContent?.trim() === "Cache write",
    );
    if (!container || !cacheWrite) return { missing: true };
    const containerRect = container.getBoundingClientRect();
    const cacheRect = cacheWrite.getBoundingClientRect();
    return {
      missing: false,
      clientWidth: container.clientWidth,
      scrollWidth: container.scrollWidth,
      scrollLeft: container.scrollLeft,
      nestedScrollWrapper: Boolean(card.querySelector(".table-scroll")),
      cacheWriteRight: cacheRect.right,
      containerRight: containerRect.right,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

async function scrollTable(page, toEnd) {
  await page.evaluate((end) => {
    const card = [...document.querySelectorAll('[data-slot="card"]')].find((node) =>
      [...node.querySelectorAll('[data-slot="card-title"]')].some(
        (title) => title.textContent?.trim() === "Pricing",
      ),
    );
    const container = card.querySelector('[data-slot="table-container"]');
    container.scrollLeft = end ? container.scrollWidth : 0;
  }, toEnd);
  await page.waitForTimeout(100);
}

async function wheelTable(page) {
  const box = await page.evaluate(() => {
    const card = [...document.querySelectorAll('[data-slot="card"]')].find((node) =>
      [...node.querySelectorAll('[data-slot="card-title"]')].some(
        (title) => title.textContent?.trim() === "Pricing",
      ),
    );
    const container = card.querySelector('[data-slot="table-container"]');
    container.scrollIntoView({ block: "center" });
    const rect = container.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  await page.mouse.move(box.x, box.y);
  await page.mouse.wheel(200, 0);
  await page.waitForTimeout(250);
}

async function readHeading(page) {
  return page.evaluate(() => {
    const heading = document.querySelector("h1");
    const card = heading?.closest('[data-slot="card"]');
    if (!heading || !card) return { missing: true };
    const range = document.createRange();
    range.selectNodeContents(heading);
    const rects = [...range.getClientRects()];
    const cardRect = card.getBoundingClientRect();
    return {
      missing: false,
      text: heading.textContent,
      className: heading.className,
      scrollWidth: heading.scrollWidth,
      clientWidth: heading.clientWidth,
      textRight: rects.length ? Math.max(...rects.map((rect) => rect.right)) : heading.getBoundingClientRect().right,
      cardRight: cardRect.right,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

function pricingCard(page) {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.locator('[data-slot="card-title"]', { hasText: /^Pricing$/ }) })
    .first();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const report = { baseUrl: BASE_URL, generatedAt: new Date().toISOString(), checks: [], measurements: [] };
  try {
    for (const width of WIDTHS) {
      const context = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 800 },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text());
      });

      await page.goto(BASE_URL + TABLE_PATH, { waitUntil: "networkidle" });
      await waitForHeading(page, "DeepSeek");
      const tableStart = await readTable(page);
      await scrollTable(page, true);
      const tableEnd = await readTable(page);
      const endScreenshot = "pricing-" + width + "-end.png";
      await pricingCard(page).screenshot({ path: path.join(OUT, endScreenshot) });
      await scrollTable(page, false);
      const startScreenshot = "pricing-" + width + "-start.png";
      await pricingCard(page).screenshot({ path: path.join(OUT, startScreenshot) });
      let wheelScrollLeft = null;
      if (width < 1280) {
        await wheelTable(page);
        wheelScrollLeft = (await readTable(page)).scrollLeft;
      }

      await page.goto(BASE_URL + LONG_H1_PATH, { waitUntil: "networkidle" });
      await waitForHeading(page, "PaddleOCR");
      const heading = await readHeading(page);
      const headingScreenshot = "heading-" + width + ".png";
      await page
        .locator('[data-slot="card"]')
        .filter({ hasText: "PaddlePaddle/PaddleOCR-VL-1.5" })
        .first()
        .screenshot({ path: path.join(OUT, headingScreenshot) });

      const tableScrolls = tableStart.scrollWidth > tableStart.clientWidth;
      const checks = [
        {
          name: "no nested non-scrollable pricing wrapper",
          pass: !tableStart.nestedScrollWrapper,
        },
        {
          name: width < 1280 ? "pricing table overflows its container" : "pricing table fits at 1280",
          pass: width < 1280 ? tableScrolls : tableStart.scrollWidth <= tableStart.clientWidth + 1,
        },
        {
          name: "programmatic scroll reaches the last column",
          pass: !tableEnd.missing && tableEnd.cacheWriteRight <= tableEnd.containerRight + 0.5,
        },
        {
          name: width < 1280 ? "horizontal wheel scrolls the table" : "table needs no wheel at 1280",
          pass: width < 1280 ? wheelScrollLeft > 0 : wheelScrollLeft === null,
        },
        {
          name: "heading text stays inside the card",
          pass:
            !heading.missing &&
            heading.scrollWidth <= heading.clientWidth + 1 &&
            heading.textRight <= heading.cardRight + 0.5,
        },
        {
          name: "no page-level horizontal overflow",
          pass: tableStart.pageOverflow <= 0 && heading.pageOverflow <= 0,
        },
        {
          name: "heading uses explicit word breaking",
          pass: !heading.missing && heading.className.includes("break-words"),
        },
      ];
      for (const check of checks) {
        report.checks.push({ width, ...check });
        if (!check.pass) {
          console.error("FAIL " + width + "px: " + check.name);
        }
      }
      report.measurements.push({
        width,
        tableStart,
        tableEnd,
        wheelScrollLeft,
        heading,
        consoleErrors,
        screenshots: { start: startScreenshot, end: endScreenshot, heading: headingScreenshot },
      });
      await context.close();
    }
  } finally {
    await browser.close();
  }

  await writeFile(path.join(OUT, "report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  const failures = report.checks.filter((check) => !check.pass);
  console.log(JSON.stringify({ checks: report.checks.length, failures: failures.length, out: OUT }, null, 2));
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
