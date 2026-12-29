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

async function measureCalculatorAssumptions(page, width, pushCheck) {
  await page.goto(BASE_URL + "/calculator/?model=deepseek%2Fdeepseek-flash", { waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="calculator-assumptions"]')), { timeout: 30000 });
  if (width < 1024) {
    const tab = page.getByRole("tab", { name: "Assumptions" });
    if ((await tab.count()) === 1) await tab.click();
    await page.waitForTimeout(250);
  }
  const mobile = width < 640;
  const snapshot = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="calculator-assumptions"]');
    if (!panel) return { missing: true };
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const controls = [...panel.querySelectorAll("input[id], select[id], button[aria-label]")].map((el) => ({
      id: el.id || el.getAttribute("aria-label"),
      ...rectOf(el),
      visible: el.getClientRects().length > 0,
    }));
    const metricButtons = [...panel.querySelectorAll('[role="group"][aria-label="Metric"] button')].map(rectOf);
    const metricGroup = rectOf(panel.querySelector('[role="group"][aria-label="Metric"]'));
    const labels = [...panel.querySelectorAll("label")].map((el) => ({
      text: el.textContent,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      ...rectOf(el),
    }));
    return {
      missing: false,
      panel: rectOf(panel),
      controls,
      metricButtons,
      metricGroup,
      labels,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

  pushCheck("calculator assumptions panel exists", !snapshot.missing);
  if (snapshot.missing) return snapshot;
  pushCheck("calculator assumptions have no horizontal page overflow", snapshot.overflow <= 0);
  const mainControls = snapshot.controls.filter((control) =>
    ["context-k", "hit-rate", "out-per-turn", "start-context", "run-steps", "currency", "pricing-mode", "time-tier", "fx-rate"].includes(control.id),
  );
  pushCheck(
    "calculator assumptions controls stay inside the panel",
    mainControls.length >= 7 &&
      mainControls.every(
        (control) =>
          !control.visible ||
          (control.left >= snapshot.panel.left - 0.5 && control.right <= snapshot.panel.right + 0.5),
      ),
  );
  if (mobile) {
    pushCheck(
      "calculator assumptions controls are at least 32px tall on mobile",
      mainControls.filter((control) => control.visible).every((control) => control.height >= 32),
    );
    pushCheck(
      "calculator start/steps inputs stay comfortably wide on mobile",
      ["start-context", "run-steps"].every((id) => {
        const control = mainControls.find((entry) => entry.id === id);
        return Boolean(control && control.width >= 100);
      }),
    );
    pushCheck(
      "calculator metric toggle fits on one row on mobile",
      snapshot.metricButtons.length === 2 &&
        Math.abs(snapshot.metricButtons[0].top - snapshot.metricButtons[1].top) <= 1 &&
        snapshot.metricButtons.every((button) => button.height >= 32) &&
        snapshot.metricGroup.height <= 44,
    );
  }
  pushCheck(
    "calculator assumption labels are not clipped",
    snapshot.labels.every((label) => label.scrollWidth <= label.clientWidth + 1),
  );
  return snapshot;
}

async function measureMobileTouchTargets(page, width, pushCheck) {
  await page.goto(BASE_URL + "/models/deepseek/deepseek-flash/", { waitUntil: "networkidle" });
  await waitForHeading(page, "DeepSeek");
  const mobile = width < 1024;
  const data = await page.evaluate(() => {
    const panel = document.querySelector(".price-explorer");
    if (!panel) return { missing: true };
    const metric = [...panel.querySelectorAll('[role="group"][aria-label="Metric"] button')].map((el) => {
      const r = el.getBoundingClientRect();
      return { height: r.height, width: r.width };
    });
    const unit = [...panel.querySelectorAll('[role="group"][aria-label="Output unit"] button')].map((el) => {
      const r = el.getBoundingClientRect();
      return { height: r.height, width: r.width };
    });
    const slider = [...panel.querySelectorAll('input[type="range"]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { height: r.height };
    });
    return { missing: false, metric, unit, slider };
  });
  pushCheck("price explorer exists for touch-target measurement", !data.missing);
  if (data.missing) return data;
  if (mobile) {
    pushCheck(
      "price explorer metric and unit toggles are at least 32px tall on mobile",
      data.metric.every((button) => button.height >= 32) &&
        data.unit.every((button) => button.height >= 32),
    );
    pushCheck(
      "price explorer sliders expose a 36px touch area on mobile",
      data.slider.length > 0 && data.slider.every((slider) => slider.height >= 36),
    );
  }
  return data;
}

async function measureChartControls(page, width, pushCheck) {
  const results = [];
  for (const route of [
    { key: "price-explorer", path: "/models/deepseek/deepseek-flash/" },
    { key: "cost-curve", path: "/calculator/?model=deepseek%2Fdeepseek-flash" },
  ]) {
    await page.goto(BASE_URL + route.path, { waitUntil: "networkidle" });
    if (route.key === "price-explorer") await waitForHeading(page, "DeepSeek");
    await page.waitForSelector("svg.cost-chart", { state: "attached", timeout: 30000 });
    const data = await page.evaluate(() => {
      const chart = document.querySelector("svg.cost-chart");
      if (!chart) return { missing: true };
      const card = chart.closest('[data-slot="card"]');
      const group = chart.parentElement?.parentElement?.querySelector('[role="group"]') ??
        card?.querySelector('[role="group"][aria-label*="Chart"], [role="group"][aria-label*="图表"]');
      const buttons = [...(group?.querySelectorAll("button") ?? [])].map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          label: button.getAttribute("aria-label") || "",
          width: rect.width,
          height: rect.height,
          disabled: button.disabled,
        };
      });
      const rect = chart.getBoundingClientRect();
      const cardRect = card?.getBoundingClientRect();
      return {
        missing: false,
        buttons,
        chartWidth: rect.width,
        chartHeight: rect.height,
        cardLeft: cardRect?.left ?? null,
        cardRight: cardRect?.right ?? null,
        chartLeft: rect.left,
        chartRight: rect.right,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    pushCheck(route.key + " chart exists with zoom controls", !data.missing && data.buttons.length === 3);
    if (data.missing) continue;
    pushCheck(route.key + " chart stays inside the viewport", data.pageOverflow <= 0);
    pushCheck(
      route.key + " chart controls stay inside the card",
      data.cardLeft === null ||
        data.buttons.every((button) => button.width > 0 && button.height > 0) &&
          data.cardLeft !== null &&
          data.chartLeft >= data.cardLeft - 0.5 &&
          data.chartRight <= data.cardRight + 0.5,
    );
    if (width < 1024) {
      pushCheck(
        route.key + " chart controls meet 36px touch targets on mobile",
        data.buttons.every((button) => button.width >= 36 && button.height >= 36),
      );
    }
    results.push({ key: route.key, path: route.path, ...data });
  }
  return results;
}

async function measureComparisonRow(page, width, pushCheck) {
  await page.goto(
    BASE_URL +
      "/calculator/?lang=zh-CN&model=deepseek%2Fdeepseek-flash&ctx=722.862904&hit=99.112232&out=2.442087&start=163.624904&steps=229&cur=CNY&mode=auto&tt=off-peak&cmp=minimax%2FMiniMax-M3",
    { waitUntil: "networkidle" },
  );
  await page.waitForSelector('[aria-label="模型对比"] li [data-testid="comparison-mobile-details"]', {
    state: "attached",
    timeout: 30000,
  });
  const data = await page.evaluate(() => {
    const region = document.querySelector('[aria-label="模型对比"]');
    if (!region) return { missing: true };
    const flatChildren = (root) =>
      [...root.querySelectorAll("*")]
        .filter((el) => el.children.length === 0 && (el.textContent || "").trim())
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            text: (el.textContent || "").trim(),
            width: r.width,
            height: r.height,
            top: r.top,
            left: r.left,
            visible: r.width > 0 && r.height > 0,
          };
        });
    const rows = [...region.querySelectorAll("li")].filter((li) => li.querySelector("picture.model-icon"));
    return {
      missing: false,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      rows: rows.map((li) => {
        const r = li.getBoundingClientRect();
        const leaves = flatChildren(li).filter((leaf) => leaf.visible);
        return {
          height: r.height,
          width: r.width,
          left: r.left,
          right: r.right,
          leaves,
          // A squeezed single-word column wraps into a tall narrow block
          // (the previous regression produced a 21px-wide, 226px-tall paragraph).
          badlyWrapped: leaves.filter((leaf) => leaf.height > 28),
          clipped: leaves.filter(
            (leaf) => leaf.left < r.left - 0.5 || leaf.left + leaf.width > r.right + 0.5,
          ),
          buttons: [...li.querySelectorAll("button")].map((button) => {
            const b = button.getBoundingClientRect();
            return { label: button.getAttribute("aria-label") || "", width: b.width, height: b.height };
          }),
        };
      }),
    };
  });
  pushCheck("comparison region exists with model rows", !data.missing && data.rows.length >= 1);
  if (data.missing) return data;
  pushCheck("comparison rows: no horizontal page overflow", data.pageOverflow <= 0);
  if (width < 1280) {
    pushCheck(
      "comparison rows on mobile are stacked cards under 240px tall",
      data.rows.every((row) => row.height <= 240 && row.height >= 70),
    );
    pushCheck(
      "comparison row metrics/text are not squeezed into narrow vertical columns",
      data.rows.every((row) => row.badlyWrapped.length === 0),
    );
    pushCheck(
      "comparison row content stays inside the row",
      data.rows.every((row) => row.clipped.length === 0),
    );
    pushCheck(
      "comparison row action buttons meet mobile touch height",
      data.rows.every((row) => row.buttons.every((button) => button.height >= 36 && button.width >= 36)),
    );
  } else {
    pushCheck(
      "comparison rows stay compact on desktop",
      data.rows.every((row) => row.height <= 120),
    );
  }
  return data;
}


const GRAIL_ROUTES = [
  { key: "home", path: "/" },
  { key: "browse", path: "/models/" },
  { key: "model", path: "/models/deepseek/deepseek-flash/" },
  { key: "calculator", path: "/calculator/?model=deepseek%2Fdeepseek-flash" },
  { key: "icons", path: "/icons/?icon=deepseek" },
  { key: "docs", path: "/docs/" },
];

async function measureGrailDom(page, width, pushCheck) {
  const results = [];
  for (const route of GRAIL_ROUTES) {
    await page.goto(BASE_URL + route.path, { waitUntil: "networkidle" });
    await page.waitForSelector("h1", { timeout: 30000 });
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(150);
    const snapshot = await page.evaluate(() => {
      const visible = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
      };
      const dialogs = [...document.querySelectorAll('[role="dialog"], [data-slot="dialog-content"]')].filter(visible);
      const nestedDialogs = dialogs.filter((dialog) =>
        Boolean(dialog.querySelector('[role="dialog"], [data-slot="dialog-content"]')),
      ).length;
      const cards = [...document.querySelectorAll('[data-slot="card"]')].filter(visible);
      const nestedCards = cards.filter((card) =>
        Boolean(card.querySelector('[data-slot="card"], .glass-panel')),
      ).length;
      const primaryButtons = [...document.querySelectorAll("button, a")].filter((node) => {
        if (!visible(node)) return false;
        const cls = node.className && typeof node.className === "string" ? node.className : "";
        const style = getComputedStyle(node);
        const bg = style.backgroundColor;
        return (
          /(^|\s)bg-primary(\s|$)/.test(cls) &&
          bg !== "rgba(0, 0, 0, 0)" &&
          bg !== "transparent" &&
          !node.disabled
        );
      }).length;
      const uppercase = [...document.querySelectorAll("body *")].filter((node) => {
        if (!visible(node)) return false;
        if ([...node.children].some((child) => (child.textContent || "").trim())) return false;
        const text = (node.textContent || "").trim();
        return Boolean(text) && getComputedStyle(node).textTransform === "uppercase";
      }).length;
      const charts = [...document.querySelectorAll("svg.cost-chart")].map((chart) => ({
        circles: chart.querySelectorAll("circle").length,
        squares: chart.querySelectorAll("rect").length,
      }));
      const h1 = document.querySelector("h1");
      const h1Rect = h1 ? h1.getBoundingClientRect() : null;
      const inputWithoutLabel = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter((input) => {
        if (!visible(input)) return false;
        if (input.getAttribute("aria-hidden") === "true") return false;
        if (input.getAttribute("aria-label") || input.getAttribute("aria-labelledby")) return false;
        if (input.id && document.querySelector('label[for="' + CSS.escape(input.id) + '"]')) return false;
        return !input.closest("label");
      }).length;
      return {
        nestedDialogs,
        dialogCount: dialogs.length,
        nestedCards,
        primaryButtons,
        uppercase,
        hasMiddleDot: (document.body.innerText || "").includes("\u00b7"),
        charts,
        h1InFirstScreen: Boolean(h1Rect && h1Rect.top < window.innerHeight && h1Rect.bottom > 0),
        inputWithoutLabel,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    const label = "UI grail " + route.key;
    pushCheck(label + " has at most one solid primary button", snapshot.primaryButtons <= 1);
    pushCheck(label + " has no nested dialogs", snapshot.nestedDialogs === 0);
    pushCheck(label + " has no nested cards/panels", snapshot.nestedCards === 0);
    pushCheck(label + " has no uppercase labels", snapshot.uppercase === 0);
    pushCheck(label + " has no middle-dot separators", !snapshot.hasMiddleDot);
    pushCheck(
      label + " chart markers are square",
      snapshot.charts.every((chart) => chart.circles === 0 && chart.squares > 0),
    );
    pushCheck(label + " h1 is visible in the first screen", snapshot.h1InFirstScreen);
    pushCheck(label + " inputs have a label or aria-label", snapshot.inputWithoutLabel === 0);
    pushCheck(label + " has no horizontal overflow", snapshot.pageOverflow <= 0);
    results.push({ key: route.key, path: route.path, ...snapshot });
  }
  return results;
}

async function measureBrowseShowMore(page, width, pushCheck) {
  await page.goto(BASE_URL + "/models/", { waitUntil: "networkidle" });
  await page.waitForSelector("h1", { timeout: 30000 });
  const button = page.locator('button[aria-expanded]').filter({ hasText: /Show more/i }).first();
  if ((await button.count()) === 0) {
    pushCheck("browse long groups offer Show more", false);
    return { missing: true };
  }
  const before = await page.locator("a[href^='/models/'] [data-slot='card']").count();
  const sectionId = await button.evaluate((node) => node.closest("section")?.id || "");
  const section = page.locator('section[id="' + sectionId + '"]');
  const groupBefore = await section.locator("[data-slot='card']").count();
  await button.click();
  await page.waitForTimeout(200);
  const groupAfter = await section.locator("[data-slot='card']").count();
  const lessButton = section.getByRole("button", { name: /Show less/i });
  const expanded = await lessButton.getAttribute("aria-expanded");
  pushCheck(
    "browse Show more expands its group and flips to Show less",
    groupAfter > groupBefore && expanded === "true",
  );
  pushCheck("browse model cards are whole-row links", before >= groupAfter && groupAfter > 0);
  await lessButton.click();
  await page.waitForTimeout(150);
  const groupRestored = await section.locator("[data-slot='card']").count();
  pushCheck("browse Show less collapses the group back", groupRestored === groupBefore);
  return { groupBefore, groupAfter, groupRestored };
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
      const assumptions = await measureCalculatorAssumptions(page, width, pushCheck);
      pushCheck("calculator assumptions: no console errors", consoleErrors.length === 0);

      consoleErrors.length = 0;
      await page.goto(BASE_URL + "/calculator/", { waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="calculator-assumptions"]', { state: "attached", timeout: 30000 });
      const defaultModel = await page.evaluate(() => {
        const button = [...document.querySelectorAll("button")].find((node) =>
          node.getAttribute("aria-label")?.startsWith("Model:"),
        );
        return { label: button?.getAttribute("aria-label") || "", url: location.href };
      });
      pushCheck(
        "bare /calculator/ defaults to DeepSeek Flash",
        defaultModel.label.includes("DeepSeek"),
      );
      pushCheck("calculator default model: no console errors", consoleErrors.length === 0);

      consoleErrors.length = 0;
      const comparison = await measureComparisonRow(page, width, pushCheck);
      pushCheck("comparison rows: no console errors", consoleErrors.length === 0);

      consoleErrors.length = 0;
      const touchTargets = await measureMobileTouchTargets(page, width, pushCheck);
      pushCheck("price explorer touch targets: no console errors", consoleErrors.length === 0);

      consoleErrors.length = 0;
      const chartControls = await measureChartControls(page, width, pushCheck);
      pushCheck("chart controls: no console errors", consoleErrors.length === 0);

      let grail = null;
      let showMore = null;
      if (width === 390 || width === 1280) {
        consoleErrors.length = 0;
        grail = await measureGrailDom(page, width, pushCheck);
        pushCheck("UI grail DOM checks: no console errors", consoleErrors.length === 0);
        consoleErrors.length = 0;
        showMore = await measureBrowseShowMore(page, width, pushCheck);
        pushCheck("browse Show more: no console errors", consoleErrors.length === 0);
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
      report.measurements.push({
        width,
        cases,
        heading,
        assumptions,
        defaultModel,
        comparison,
        touchTargets,
        chartControls,
        grail,
        showMore,
        consoleErrors,
        screenshots: { heading: headingScreenshot },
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
