#!/usr/bin/env node
// Narrow-viewport regressions for the model detail and calculator tables
// (#14, #15, #21).
//
// Expects a running preview server (pnpm --prefix site-v2 preview) and a local
// Chrome/Chromium. Asserts at 320/360/390/1280 that:
// - the baseline pricing table, the tier table on a tiered model, and the
//   calculator Tier boundaries table each use one horizontally scrollable
//   shadcn container;
// - the last column is reachable by scrolling at narrow widths;
// - a horizontal wheel scrolls an overflowing table and leaves a fitting table
//   at scrollLeft 0 on 1280;
// - long unbroken model names wrap inside the heading card.
// Writes screenshots and report.json to site-v2/evidence/mobile-polish/.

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

const BASELINE_PATH = "/models/deepseek/deepseek-flash/";
const TIERED_PATH = "/models/alibaba/qwen3.7-flash/";
const CALCULATOR_PATH = "/calculator/?model=alibaba%2Fqwen3.7-flash";
const LONG_H1_PATH = "/models/google/gemini-3.1-pro-preview-customtools/";

const TABLE_CASES = [
  {
    key: "baseline",
    label: "pricing baseline and time-tier tables",
    path: BASELINE_PATH,
    heading: "DeepSeek",
    cardTitle: "Pricing",
    lastHeader: "Cache write",
    expectedTables: 2,
    wheelIndex: 1,
    screenshotPrefix: "pricing",
  },
  {
    key: "tiered",
    label: "pricing tables on a tiered model",
    path: TIERED_PATH,
    heading: "Qwen3.7 Flash",
    cardTitle: "Pricing",
    lastHeader: "Cache write",
    expectedTables: 2,
    wheelIndex: 1,
    screenshotPrefix: "tier-pricing",
  },
  {
    key: "calculator",
    label: "calculator Tier boundaries table",
    path: CALCULATOR_PATH,
    cardTitle: "Tier boundaries",
    lastHeader: "Total",
    expectedTables: 1,
    wheelIndex: 0,
    screenshotPrefix: "calculator-tier",
  },
];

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

async function waitForCardTable(page, cardTitle, lastHeader) {
  await page.waitForFunction(
    ({ cardTitle: title, lastHeader: header }) => {
      const card = [...document.querySelectorAll('[data-slot="card"]')].find((node) =>
        [...node.querySelectorAll('[data-slot="card-title"]')].some(
          (node) => node.textContent?.trim() === title,
        ),
      );
      const container = card?.querySelector('[data-slot="table-container"]');
      return Boolean(
        container &&
          [...container.querySelectorAll('[data-slot="table-head"]')].some(
            (node) => node.textContent?.trim() === header,
          ),
      );
    },
    { cardTitle, lastHeader },
    { timeout: 30000 },
  );
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(150);
}

async function readCardTables(page, cardTitle, lastHeader) {
  return page.evaluate(
    ({ cardTitle: title, lastHeader: header }) => {
      const card = [...document.querySelectorAll('[data-slot="card"]')].find((node) =>
        [...node.querySelectorAll('[data-slot="card-title"]')].some(
          (node) => node.textContent?.trim() === title,
        ),
      );
      if (!card) return { cardMissing: true, tableCount: 0, tables: [], pageOverflow: 0 };
      const containers = [...card.querySelectorAll('[data-slot="table-container"]')];
      const tables = containers.map((container) => {
        const lastHeaderNode = [...container.querySelectorAll('[data-slot="table-head"]')].find(
          (node) => node.textContent?.trim() === header,
        );
        const containerRect = container.getBoundingClientRect();
        const viewport = container.querySelector('[data-slot="scroll-area-viewport"]');
        const scroller = viewport || container;
        return {
          clientWidth: scroller.clientWidth,
          scrollWidth: scroller.scrollWidth,
          scrollLeft: scroller.scrollLeft,
          lastHeaderRight: lastHeaderNode ? lastHeaderNode.getBoundingClientRect().right : null,
          containerRight: containerRect.right,
          nestedScrollWrapper: Boolean(container.closest(".table-scroll")),
          hasScrollArea: Boolean(container.querySelector('[data-slot="scroll-area"]')),
        };
      });
      return {
        cardMissing: false,
        tableCount: containers.length,
        tables,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    },
    { cardTitle, lastHeader },
  );
}

async function scrollCardTables(page, cardTitle, toEnd) {
  await page.evaluate(
    ({ cardTitle: title, toEnd: end }) => {
      const card = [...document.querySelectorAll('[data-slot="card"]')].find((node) =>
        [...node.querySelectorAll('[data-slot="card-title"]')].some(
          (node) => node.textContent?.trim() === title,
        ),
      );
      for (const container of card?.querySelectorAll('[data-slot="table-container"]') || []) {
        const scroller = container.querySelector('[data-slot="scroll-area-viewport"]') || container;
        scroller.scrollLeft = end ? scroller.scrollWidth : 0;
      }
    },
    { cardTitle, toEnd },
  );
  await page.waitForTimeout(100);
}

async function wheelCardTable(page, cardTitle, tableIndex) {
  const box = await page.evaluate(
    ({ cardTitle: title, tableIndex: index }) => {
      const card = [...document.querySelectorAll('[data-slot="card"]')].find((node) =>
        [...node.querySelectorAll('[data-slot="card-title"]')].some(
          (node) => node.textContent?.trim() === title,
        ),
      );
      const container = [...card.querySelectorAll('[data-slot="table-container"]')][index];
      container.scrollIntoView({ block: "center" });
      const rect = container.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    },
    { cardTitle, tableIndex },
  );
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

function cardByTitle(page, title) {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.locator('[data-slot="card-title"]', { hasText: title }) })
    .first();
}

async function measureTableCase(page, tableCase, width, pushCheck) {
  await page.goto(BASE_URL + tableCase.path, { waitUntil: "networkidle" });
  if (tableCase.heading) await waitForHeading(page, tableCase.heading);
  await waitForCardTable(page, tableCase.cardTitle, tableCase.lastHeader);

  const start = await readCardTables(page, tableCase.cardTitle, tableCase.lastHeader);
  await scrollCardTables(page, tableCase.cardTitle, true);
  const end = await readCardTables(page, tableCase.cardTitle, tableCase.lastHeader);
  const endScreenshot = tableCase.screenshotPrefix + "-" + width + "-end.png";
  await cardByTitle(page, tableCase.cardTitle).screenshot({ path: path.join(OUT, endScreenshot) });
  await scrollCardTables(page, tableCase.cardTitle, false);
  const startScreenshot = tableCase.screenshotPrefix + "-" + width + "-start.png";
  await cardByTitle(page, tableCase.cardTitle).screenshot({ path: path.join(OUT, startScreenshot) });
  await wheelCardTable(page, tableCase.cardTitle, tableCase.wheelIndex);
  const afterWheel = await readCardTables(page, tableCase.cardTitle, tableCase.lastHeader);

  pushCheck(tableCase.label + " has " + tableCase.expectedTables + " table(s)", start.tableCount === tableCase.expectedTables);

  start.tables.forEach((table, index) => {
    const label = tableCase.label + " table " + (index + 1);
    pushCheck(
      label + ": single ScrollArea scroll container",
      !table.nestedScrollWrapper && table.hasScrollArea,
    );
    pushCheck(
      label + (width < 1280 ? ": overflows its container" : ": fits at 1280"),
      width < 1280 ? table.scrollWidth > table.clientWidth : table.scrollWidth <= table.clientWidth + 1,
    );
    const endTable = end.tables[index];
    pushCheck(
      label + ": programmatic scroll reaches " + tableCase.lastHeader,
      Boolean(
        endTable &&
          endTable.lastHeaderRight !== null &&
          endTable.lastHeaderRight <= endTable.containerRight + 0.5 &&
          (width >= 1280 || endTable.scrollLeft > 0),
      ),
    );
  });

  const wheeled = afterWheel.tables[tableCase.wheelIndex];
  pushCheck(
    tableCase.label +
      (width < 1280 ? ": horizontal wheel scrolls the table" : ": wheel leaves a fitting table at scrollLeft 0"),
    Boolean(wheeled && (width < 1280 ? wheeled.scrollLeft > 0 : wheeled.scrollLeft === 0)),
  );

  return {
    path: tableCase.path,
    start,
    end,
    afterWheel,
    screenshots: { start: startScreenshot, end: endScreenshot },
  };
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
      const checks = [];
      const pushCheck = (name, pass) => {
        checks.push({ width, name, pass });
        if (!pass) console.error("FAIL " + width + "px: " + name);
      };

      const cases = {};
      for (const tableCase of TABLE_CASES) {
        consoleErrors.length = 0;
        cases[tableCase.key] = await measureTableCase(page, tableCase, width, pushCheck);
        pushCheck(tableCase.label + ": no console errors", consoleErrors.length === 0);
      }

      consoleErrors.length = 0;
      await page.goto(BASE_URL + LONG_H1_PATH, { waitUntil: "networkidle" });
      await waitForHeading(page, "Gemini 3.1 Pro Preview Custom Tools");
      const heading = await readHeading(page);
      const headingScreenshot = "heading-" + width + ".png";
      await page
        .locator('[data-slot="card"]')
        .filter({ hasText: "google/gemini-3.1-pro-preview-customtools" })
        .first()
        .screenshot({ path: path.join(OUT, headingScreenshot) });

      pushCheck(
        "heading text stays inside the card",
        !heading.missing &&
          heading.scrollWidth <= heading.clientWidth + 1 &&
          heading.textRight <= heading.cardRight + 0.5,
      );
      pushCheck("heading uses explicit word breaking", !heading.missing && heading.className.includes("break-words"));
      pushCheck(
        "no page-level horizontal overflow",
        Object.values(cases).every((measurement) => measurement.start.pageOverflow <= 0) &&
          heading.pageOverflow <= 0,
      );
      pushCheck("heading page: no console errors", consoleErrors.length === 0);

      report.checks.push(...checks);
      report.measurements.push({ width, cases, heading, consoleErrors, screenshots: { heading: headingScreenshot } });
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
