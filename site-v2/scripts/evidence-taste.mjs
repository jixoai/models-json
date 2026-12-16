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
const OUT = path.resolve(SITE_ROOT, "evidence", "fix-20261217");
const SHOTS = path.join(OUT, "screenshots");
const DIST = path.resolve(SITE_ROOT, "dist");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:13681";
const BUILD_COMMAND = process.env.EVIDENCE_BUILD_COMMAND || "pnpm --prefix site-v2 build";
const DPR = 2;

const ROUTES = [
  {
    name: "home",
    path: "/",
    ready: () => Boolean(document.querySelector("main h1")?.textContent?.includes("Every model")),
  },
  {
    name: "browse",
    path: "/models/",
    ready: () => /Showing|No models match/.test(document.body.innerText),
  },
  {
    name: "detail",
    path: "/models/deepseek/deepseek-flash/",
    ready: () => Boolean(document.querySelector("main h1")?.textContent?.includes("DeepSeek V4.1 Flash")),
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

const LONG_ID_DETAIL = {
  path: "/models/amazon-bedrock/global.anthropic.claude-haiku-4-5-20251001-v1~3A0/",
  ready: () =>
    Boolean(document.querySelector("main h1")?.textContent?.includes("Claude Haiku 4.5 (Global)")),
};

const LONG_ID_WIDTHS = [390, 360, 320];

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
    throw new Error(
      "Evidence must be generated from a clean worktree; commit the code first.\n" + status,
    );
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
  if (!existsSync(DIST)) throw new Error("site-v2/dist is missing; run " + BUILD_COMMAND);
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
  return { hash: hash.digest("hex"), files: files.length };
}

async function newContext(browser, viewport, theme) {
  const context = await browser.newContext({
    viewport,
    colorScheme: theme,
    deviceScaleFactor: DPR,
    reducedMotion: "reduce",
  });
  await context.addInitScript((value) => {
    localStorage.setItem("models-json.site-v2.theme", value);
  }, theme);
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);
  return context;
}

function phase(name) {
  console.error("[evidence-taste] " + name);
}

async function waitForReady(page, ready) {
  await page.waitForFunction(ready, null, { timeout: 30000 });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(200);
}

async function openSearch(page) {
  await page.locator('header button[aria-label="Search models"]').click();
  await page.locator('[data-slot="dialog-title"]').waitFor();
}

async function captureRoutes(browser, results, errors, overflows) {
  phase("routes");
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      const context = await newContext(browser, viewport, theme);
      const page = await context.newPage();
      page.on("console", (message) => {
        if (message.type() === "error") errors.push({ scope: "routes", theme, width: viewport.width, text: message.text() });
      });
      page.on("pageerror", (error) => {
        errors.push({ scope: "routes", theme, width: viewport.width, text: String(error) });
      });
      for (const route of ROUTES) {
        await page.goto(BASE_URL + route.path, { waitUntil: "domcontentloaded" });
        await waitForReady(page, route.ready);
        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        if (metrics.scrollWidth > metrics.clientWidth + 1) {
          overflows.push({ route: route.name, theme, width: viewport.width, ...metrics });
        }
        const file = route.name + "-" + theme + "-" + viewport.width + ".png";
        await page.screenshot({ path: path.join(SHOTS, file), fullPage: true });
        const bytes = await readFile(path.join(SHOTS, file));
        results.push({
          kind: "route",
          route: route.name,
          path: route.path,
          theme,
          width: viewport.width,
          file: "screenshots/" + file,
          bytes: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
      }
      await context.close();
    }
  }
}

async function captureLongDetail(browser, results, errors, overflows) {
  phase("long-id detail");
  const measurements = [];
  for (const width of LONG_ID_WIDTHS) {
    const viewport = { width, height: width === 390 ? 844 : 800 };
    const context = await newContext(browser, viewport, "light");
    const page = await context.newPage();
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push({ scope: "long-id", width, text: message.text() });
      }
    });
    page.on("pageerror", (error) => {
      errors.push({ scope: "long-id", width, text: String(error) });
    });
    await page.goto(BASE_URL + LONG_ID_DETAIL.path, { waitUntil: "domcontentloaded" });
    await waitForReady(page, LONG_ID_DETAIL.ready);
    const metrics = await page.evaluate(() => {
      const card = document.querySelector("main [data-slot='card']");
      const heading = document.querySelector("main h1");
      const button = [...document.querySelectorAll("main a")].find((anchor) =>
        anchor.textContent?.includes("Calculate cost"),
      );
      const idLine = [...document.querySelectorAll("main p")].find((paragraph) =>
        paragraph.textContent?.includes("global.anthropic.claude-haiku-4-5-20251001"),
      );
      const textRight = (node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = [...range.getClientRects()];
        return rects.length ? Math.max(...rects.map((rect) => rect.right)) : node.getBoundingClientRect().right;
      };
      const cardRect = card.getBoundingClientRect();
      const headingRect = heading.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      const idStyle = getComputedStyle(idLine);
      const headingLineHeight = Number.parseFloat(getComputedStyle(heading).lineHeight);
      const headingTextRight = textRight(heading);
      const buttonTextRight = textRight(button);
      const noClipping =
        headingRect.right <= cardRect.right + 0.5 &&
        headingTextRight <= cardRect.right + 0.5 &&
        heading.scrollWidth <= heading.clientWidth + 1 &&
        buttonRect.right <= cardRect.right + 0.5 &&
        buttonTextRight <= cardRect.right + 0.5 &&
        button.scrollWidth <= button.clientWidth + 1 &&
        document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
      const idEllipsis =
        idStyle.textOverflow === "ellipsis" &&
        idStyle.whiteSpace === "nowrap" &&
        idStyle.overflow === "hidden" &&
        idLine.scrollWidth > idLine.clientWidth + 1;
      return {
        cardRight: cardRect.right,
        cardWidth: cardRect.width,
        headingText: heading.textContent,
        headingTextRight,
        headingRectRight: headingRect.right,
        headingWidth: headingRect.width,
        headingHeight: headingRect.height,
        headingLines: headingRect.height / headingLineHeight,
        headingScrollWidth: heading.scrollWidth,
        headingClientWidth: heading.clientWidth,
        buttonText: button.textContent?.trim() ?? "",
        buttonTextRight,
        buttonRectRight: buttonRect.right,
        buttonScrollWidth: button.scrollWidth,
        buttonClientWidth: button.clientWidth,
        idTextOverflow: idStyle.textOverflow,
        idWhiteSpace: idStyle.whiteSpace,
        idOverflow: idStyle.overflow,
        idScrollWidth: idLine.scrollWidth,
        idClientWidth: idLine.clientWidth,
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
        noClipping,
        idEllipsis,
      };
    });
    metrics.width = width;
    measurements.push(metrics);
    if (metrics.documentScrollWidth > metrics.documentClientWidth + 1) {
      overflows.push({
        route: "detail-long",
        width,
        scrollWidth: metrics.documentScrollWidth,
        clientWidth: metrics.documentClientWidth,
      });
    }
    const file = "detail-long-light-" + width + ".png";
    await page.screenshot({ path: path.join(SHOTS, file), fullPage: true });
    const bytes = await readFile(path.join(SHOTS, file));
    results.push({
      kind: "long-detail",
      route: "detail-long",
      path: LONG_ID_DETAIL.path,
      theme: "light",
      width,
      file: "screenshots/" + file,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
    await context.close();
  }
  return measurements;
}

async function captureSearch(browser, results, errors) {
  phase("search");
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      const context = await newContext(browser, viewport, theme);
      const page = await context.newPage();
      page.on("console", (message) => {
        if (message.type() === "error") errors.push({ scope: "search", theme, width: viewport.width, text: message.text() });
      });
      page.on("pageerror", (error) => {
        errors.push({ scope: "search", theme, width: viewport.width, text: String(error) });
      });
      await page.goto(BASE_URL + "/", { waitUntil: "domcontentloaded" });
      await waitForReady(page, () => Boolean(document.querySelector("main h1")));
      await openSearch(page);
      await page.getByText("Type to search model names.").waitFor({ timeout: 10000 });
      const emptyFile = "search-empty-" + theme + "-" + viewport.width + ".png";
      await page.screenshot({ path: path.join(SHOTS, emptyFile) });
      results.push({
        kind: "search-empty",
        route: "search-empty",
        theme,
        width: viewport.width,
        file: "screenshots/" + emptyFile,
        bytes: (await readFile(path.join(SHOTS, emptyFile))).length,
      });
      await page.locator('[data-slot="command-input"]').fill("minimax");
      await page.waitForTimeout(250);
      const file = "search-" + theme + "-" + viewport.width + ".png";
      await page.screenshot({ path: path.join(SHOTS, file) });
      results.push({
        kind: "search",
        route: "search",
        theme,
        width: viewport.width,
        file: "screenshots/" + file,
        bytes: (await readFile(path.join(SHOTS, file))).length,
      });
      await context.close();
    }
  }
}

async function captureStates(browser, results, errors) {
  phase("states");
  const viewport = { width: 1280, height: 900 };
  const context = await newContext(browser, viewport, "light");
  const page = await context.newPage();
  const stateErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") stateErrors.push(message.text());
  });
  page.on("pageerror", (error) => stateErrors.push(String(error)));

  let releaseLoading;
  const loadingGate = new Promise((resolve) => {
    releaseLoading = resolve;
  });
  await page.route("**/site-data/search-index.json", async (route) => {
    await loadingGate;
    await route.continue().catch(() => {});
  });
  await page.goto(BASE_URL + "/models/", { waitUntil: "domcontentloaded" });
  await page.getByRole("status").first().waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, "browse-loading-light-1280.png"), fullPage: true });
  results.push({
    kind: "state",
    route: "browse-loading",
    theme: "light",
    width: 1280,
    file: "screenshots/browse-loading-light-1280.png",
    bytes: (await readFile(path.join(SHOTS, "browse-loading-light-1280.png"))).length,
  });
  const loadingSkeletons = await page.locator('[data-slot="skeleton"]').count();
  releaseLoading();
  await page.waitForTimeout(200);
  await page.unroute("**/site-data/search-index.json");

  await page.route("**/site-data/search-index.json", (route) => route.abort());
  await page.goto(BASE_URL + "/models/", { waitUntil: "domcontentloaded" });
  await page.getByRole("alert").waitFor();
  await page.screenshot({ path: path.join(SHOTS, "browse-error-light-1280.png"), fullPage: true });
  results.push({
    kind: "state",
    route: "browse-error",
    theme: "light",
    width: 1280,
    file: "screenshots/browse-error-light-1280.png",
    bytes: (await readFile(path.join(SHOTS, "browse-error-light-1280.png"))).length,
  });
  const errorText = await page.getByRole("alert").innerText();
  await page.unroute("**/site-data/search-index.json");

  await page.goto(BASE_URL + "/models/?q=zzzz-no-match", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "No models match" }).waitFor();
  await page.screenshot({ path: path.join(SHOTS, "browse-empty-light-1280.png"), fullPage: true });
  results.push({
    kind: "state",
    route: "browse-empty",
    theme: "light",
    width: 1280,
    file: "screenshots/browse-empty-light-1280.png",
    bytes: (await readFile(path.join(SHOTS, "browse-empty-light-1280.png"))).length,
  });

  errors.push(
    ...stateErrors
      .filter((text) => !text.includes("ERR_FAILED") && !text.includes("search-index.json"))
      .map((text) => ({ scope: "states", text })),
  );
  await context.close();
  return { loadingSkeletons, errorText };
}

async function measure(browser) {
  phase("measure");
  const out = {};
  const context = await newContext(browser, { width: 1280, height: 900 }, "light");
  const page = await context.newPage();

  phase("measure: cards");
  await page.goto(BASE_URL + "/models/", { waitUntil: "networkidle" });
  out.p0 = await page.evaluate(() => {
    const read = () => {
      const card = document.querySelector(".model-card");
      const header = card.querySelector('[data-slot="card-header"]');
      const badge = card.querySelector('[data-slot="badge"]');
      const cardRect = card.getBoundingClientRect();
      const badgeRect = badge.getBoundingClientRect();
      return {
        cardWidth: cardRect.width,
        headerScrollWidth: header.scrollWidth,
        headerClientWidth: header.clientWidth,
        badgeRight: badgeRect.right,
        cardRight: cardRect.right,
        overflow: header.scrollWidth > header.clientWidth,
      };
    };
    const desktop = read();
    return { desktop };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "networkidle" });
  out.p0.mobile = await page.evaluate(() => {
    const card = document.querySelector(".model-card");
    const header = card.querySelector('[data-slot="card-header"]');
    const badge = card.querySelector('[data-slot="badge"]');
    const cardRect = card.getBoundingClientRect();
    const badgeRect = badge.getBoundingClientRect();
    return {
      cardWidth: cardRect.width,
      headerScrollWidth: header.scrollWidth,
      headerClientWidth: header.clientWidth,
      badgeRight: badgeRect.right,
      cardRight: cardRect.right,
      overflow: header.scrollWidth > header.clientWidth,
    };
  });

  phase("measure: home");
  await page.goto(BASE_URL + "/", { waitUntil: "networkidle" });
  await page.waitForSelector(".model-card");
  out.p0.hero = await page.evaluate(() => {
    const button = document.querySelector('main button[aria-label="Search models"]');
    const rect = button.getBoundingClientRect();
    const label = [...button.querySelectorAll("span")].find((span) =>
      span.textContent?.includes("Search models"),
    );
    return {
      width: rect.width,
      height: rect.height,
      textVisible: Boolean(label) && label.getBoundingClientRect().width > 0,
    };
  });
  out.p1_4 = await page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Primary mobile"]');
    const links = [...nav.querySelectorAll("a")].map((link) => {
      const rect = link.getBoundingClientRect();
      return { text: link.textContent, width: rect.width, height: rect.height };
    });
    const actions = [...document.querySelectorAll("header button, header a[aria-label]")].map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        label: element.getAttribute("aria-label"),
        width: rect.width,
        height: rect.height,
      };
    });
    return { display: getComputedStyle(nav).display, links, actions };
  });
  out.p2_2 = await page.evaluate(() => ({
    snapshotCards: [...document.querySelectorAll(".hero-glow [data-slot='card']")].length,
    snapshotHeadings: [...document.querySelectorAll("[data-slot='card-title']")].filter(
      (element) => element.textContent === "Snapshot",
    ).length,
    oldHeadings: [...document.querySelectorAll("*")].filter(
      (element) => element.textContent === "Catalog at a glance",
    ).length,
  }));
  out.p1_5 = await page.evaluate(() => {
    const pick = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        boxShadow: style.boxShadow.slice(0, 80),
        backdropFilter: style.backdropFilter || style.webkitBackdropFilter,
      };
    };
    let overrides = 0;
    for (const element of document.querySelectorAll("*")) {
      if ([...element.classList].some((name) => name.startsWith("bg-card/"))) overrides += 1;
    }
    return {
      card: pick(".model-card"),
      panel: pick("footer"),
      header: pick(".site-header"),
      overrides,
    };
  });
  out.fonts = await page.evaluate(() => ({
    sans: getComputedStyle(document.body).fontFamily,
    mono: getComputedStyle(document.querySelector(".font-mono")).fontFamily,
  }));
  out.p2_3 = await page.evaluate(() => {
    const texts = [...document.querySelectorAll(".model-card")].map((card) => card.textContent || "");
    return {
      hasOneTier: texts.some((text) => text.includes("1 tier")),
      baselinePrices: texts.filter((text) => text.includes("Baseline prices")).length,
    };
  });

  phase("measure: detail");
  await page.goto(BASE_URL + "/models/deepseek/deepseek-flash/", { waitUntil: "networkidle" });
  out.p1_3 = await page.evaluate(() => {
    const heading = document.querySelector("main h1");
    const card = document.querySelector("main [data-slot='card']");
    const button = [...document.querySelectorAll("a")].find((anchor) =>
      anchor.textContent?.includes("Calculate cost"),
    );
    const headingRect = heading.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    return {
      headingWidth: headingRect.width,
      headingHeight: headingRect.height,
      headingLineHeight: Number.parseFloat(getComputedStyle(heading).lineHeight),
      cardHeight: cardRect.height,
      buttonTop: buttonRect.top,
      buttonHeight: buttonRect.height,
    };
  });

  phase("measure: calculator");
  await page.goto(BASE_URL + "/calculator/?model=deepseek%2Fdeepseek-flash", { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  out.p2_4 = await page.evaluate(() => {
    const labels = [...document.querySelectorAll("p")].filter(
      (element) => element.textContent === "Total per turn",
    );
    const visible = labels.find((element) => element.getBoundingClientRect().height > 0);
    return { top: visible?.getBoundingClientRect().top ?? null };
  });

  phase("measure: search");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(BASE_URL + "/", { waitUntil: "networkidle" });
  await openSearch(page);
  await page.getByText("Type to search model names.").waitFor({ timeout: 10000 });
  out.p1_1 = await page.evaluate(() => {
    const content = document.querySelector('[data-slot="dialog-content"]');
    const style = getComputedStyle(content);
    const rect = content.getBoundingClientRect();
    const close = document.querySelector('button[aria-label="Close search"]');
    const closeRect = close?.getBoundingClientRect();
    const input = document.querySelector('[data-slot="command-input"]');
    return {
      padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      close: closeRect ? { width: closeRect.width, height: closeRect.height } : null,
      activeDescendant: input?.getAttribute("aria-activedescendant") ?? null,
      emptyGuide: document.body.innerText.includes("Type to search model names."),
    };
  });
  const urlBefore = page.url();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  out.p1_2 = { urlBefore, urlAfter: page.url(), unchanged: page.url() === urlBefore };
  await page.locator('[data-slot="command-input"]').fill("minimax");
  await page.waitForTimeout(250);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.pathname.startsWith("/models/"));
  out.p1_2.queryEnterPath = new URL(page.url()).pathname;
  phase("measure: mobile search");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE_URL + "/", { waitUntil: "networkidle" });
  await openSearch(page);
  out.p1_1.mobile = await page.evaluate(() => {
    const content = document.querySelector('[data-slot="dialog-content"]');
    const rect = content.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, viewport: { width: innerWidth, height: innerHeight } };
  });

  await context.close();
  return out;
}

function verifyBuildTests() {
  const relative = "scripts/build-site-v2.test.mjs";
  const command = "node --test " + relative;
  try {
    const output = execFileSync(process.execPath, ["--test", relative], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const match = output.match(/tests\s+(\d+)[\s\S]*?pass\s+(\d+)[\s\S]*?fail\s+(\d+)/);
    if (!match) throw new Error("Could not parse build test output.");
    return {
      command,
      tests: Number(match[1]),
      pass: Number(match[2]),
      fail: Number(match[3]),
    };
  } catch (error) {
    return {
      command,
      tests: null,
      pass: null,
      fail: null,
      error: String(error.stdout || error.stderr || error.message).slice(-4000),
    };
  }
}

async function main() {
  assertCleanWorktree();
  const verification = verifyBuildTests();
  if (verification.tests === null || verification.fail !== 0 || verification.pass !== verification.tests) {
    throw new Error("build-site-v2 tests failed:\n" + JSON.stringify(verification, null, 2));
  }
  await mkdir(SHOTS, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const screenshots = [];
  const errors = [];
  const overflows = [];

  await captureRoutes(browser, screenshots, errors, overflows);
  const longId = await captureLongDetail(browser, screenshots, errors, overflows);
  await captureSearch(browser, screenshots, errors);
  const state = await captureStates(browser, screenshots, errors);
  const measured = await measure(browser);
  phase("render");
  await browser.close();

  const checks = [
    {
      id: "P0-1",
      title: "ModelCard header overflow",
      before: "Desktop header 471px scrollWidth in a 384px card; LLM badge right 519 > card right 432 (clipped).",
      after:
        "Desktop header " + measured.p0.desktop.headerScrollWidth + "px / " + measured.p0.desktop.headerClientWidth +
        "px; badge right " + measured.p0.desktop.badgeRight.toFixed(1) +
        " <= card right " + measured.p0.desktop.cardRight.toFixed(1) +
        "; mobile overflow " + measured.p0.mobile.overflow + ".",
      pass:
        !measured.p0.desktop.overflow &&
        measured.p0.desktop.badgeRight <= measured.p0.desktop.cardRight + 0.5 &&
        !measured.p0.mobile.overflow &&
        measured.p0.mobile.badgeRight <= measured.p0.mobile.cardRight + 0.5,
    },
    {
      id: "P0-2",
      title: "Mobile Hero search trigger",
      before: "358x40 glass box with the label and shortcut hidden.",
      after:
        measured.p0.hero.width.toFixed(0) + "x" + measured.p0.hero.height.toFixed(0) +
        " with visible label: " + measured.p0.hero.textVisible + ".",
      pass: measured.p0.hero.textVisible && measured.p0.hero.height >= 44 && measured.p0.hero.width >= 300,
    },
    {
      id: "P1-1",
      title: "Search dialog padding, close button, mobile sheet",
      before: "Padding 0px; no visible close button; 390 rect (0,230,390,614).",
      after:
        "Desktop padding " + measured.p1_1.padding.join("/") +
        "; close " + (measured.p1_1.close ? measured.p1_1.close.width + "x" + measured.p1_1.close.height : "missing") +
        "; 390 rect (" + measured.p1_1.mobile.x + "," + measured.p1_1.mobile.y + "," +
        measured.p1_1.mobile.width + "," + measured.p1_1.mobile.height + ").",
      pass:
        measured.p1_1.padding.every((value) => Number.parseFloat(value) >= 16) &&
        Boolean(measured.p1_1.close) &&
        measured.p1_1.close.width >= 44 &&
        measured.p1_1.close.height >= 44 &&
        measured.p1_1.mobile.x === 0 &&
        measured.p1_1.mobile.y === 0 &&
        measured.p1_1.mobile.width === measured.p1_1.mobile.viewport.width &&
        measured.p1_1.mobile.height === measured.p1_1.mobile.viewport.height,
    },
    {
      id: "P1-2",
      title: "Empty query does not select or navigate",
      before: "Empty query showed 50 matches, active descendant set, Enter opened an unrelated model.",
      after:
        "Empty active descendant " + String(measured.p1_1.activeDescendant) +
        "; Enter URL unchanged " + measured.p1_2.unchanged +
        "; query Enter path " + measured.p1_2.queryEnterPath + ".",
      pass:
        measured.p1_1.activeDescendant === null &&
        measured.p1_2.unchanged &&
        measured.p1_2.queryEnterPath.startsWith("/models/"),
    },
    {
      id: "P1-3",
      title: "390 detail header",
      before: "H1 108x96 (3 lines); first card 444px; button beside the title.",
      after:
        "H1 " + measured.p1_3.headingWidth.toFixed(0) + "x" + measured.p1_3.headingHeight.toFixed(0) +
        " (" + Math.round(measured.p1_3.headingHeight / measured.p1_3.headingLineHeight) + " line); card " +
        measured.p1_3.cardHeight.toFixed(0) + "px; button " + measured.p1_3.buttonTop.toFixed(0) +
        "px top / " + measured.p1_3.buttonHeight.toFixed(0) + "px high.",
      pass:
        measured.p1_3.headingWidth >= 250 &&
        measured.p1_3.headingHeight / measured.p1_3.headingLineHeight <= 2 &&
        measured.p1_3.cardHeight <= 340 &&
        measured.p1_3.buttonHeight >= 44,
    },
    {
      id: "P1-3b",
      title: "Long-id detail header at 390/360/320",
      before:
        "Review: 520/10,387 long-id H1s and 71 Calculate buttons clipped at 390; 938/234 at 360; 1,925/978 at 320. The amazon-bedrock sample showed “Calculate cos” and a cut-off H1.",
      after:
        longId
          .map(
            (entry) =>
              entry.width + ": H1 text right " + entry.headingTextRight.toFixed(1) +
              " <= card right " + entry.cardRight.toFixed(1) +
              ", button text right " + entry.buttonTextRight.toFixed(1) +
              " <= " + entry.cardRight.toFixed(1) +
              ", ID ellipsis " + entry.idEllipsis +
              ", " + Math.round(entry.headingLines) + " line(s)",
          )
          .join("; ") + ".",
      pass:
        longId.length === LONG_ID_WIDTHS.length &&
        longId.every((entry) => entry.noClipping && entry.idEllipsis) &&
        longId.some((entry) => entry.width === 390 && entry.headingLines < 1.5),
    },
    {
      id: "P1-4",
      title: "Mobile navigation and touch targets",
      before: "Primary nav display none; header actions 32x32.",
      after:
        "Nav " + measured.p1_4.display + "; links " +
        measured.p1_4.links.map((link) => link.text + " " + link.width.toFixed(0) + "x" + link.height.toFixed(0)).join(", ") +
        "; actions " + measured.p1_4.actions.map((action) => action.width.toFixed(0) + "x" + action.height.toFixed(0)).join(", ") + ".",
      pass:
        measured.p1_4.display !== "none" &&
        measured.p1_4.links.length >= 2 &&
        measured.p1_4.links.every((link) => link.height >= 44) &&
        measured.p1_4.actions.every((action) => action.width >= 44 && action.height >= 44),
    },
    {
      id: "P1-5",
      title: "solid-glass surface tokens",
      before: "21 bg-card/xx overrides and a header background mixed from --background.",
      after:
        "Overrides " + measured.p1_5.overrides +
        "; card bg " + measured.p1_5.card.background +
        "; panel bg " + measured.p1_5.panel.background +
        "; header bg " + measured.p1_5.header.background +
        "; blur " + measured.p1_5.card.backdropFilter + ".",
      pass:
        measured.p1_5.overrides === 0 &&
        measured.p1_5.card.backdropFilter.includes("blur") &&
        measured.p1_5.panel.backdropFilter.includes("blur") &&
        measured.p1_5.header.backdropFilter.includes("blur") &&
        measured.p1_5.card.background !== measured.p1_5.panel.background,
    },
    {
      id: "P2-1",
      title: "Font tokens match loaded fonts",
      before: "Tokens named Geist Variable / Geist Mono Variable; no font assets existed.",
      after: "Sans: " + measured.fonts.sans + "; mono: " + measured.fonts.mono + ".",
      pass: !measured.fonts.sans.includes("Geist") && !measured.fonts.mono.includes("Geist"),
    },
    {
      id: "P2-2",
      title: "Home snapshot hierarchy",
      before: "Three cards: duplicated Snapshot totals / Catalog at a glance plus Lite and Schema cards.",
      after:
        "Snapshot cards " + measured.p2_2.snapshotCards +
        "; Snapshot headings " + measured.p2_2.snapshotHeadings +
        "; old heading " + measured.p2_2.oldHeadings + ".",
      pass: measured.p2_2.snapshotCards === 1 && measured.p2_2.snapshotHeadings === 1 && measured.p2_2.oldHeadings === 0,
    },
    {
      id: "P2-3",
      title: "ModelCard tier unit and footer duplication",
      before: "Price tiers showed a bare 1; footer repeated Baseline prices.",
      after:
        "1 tier present " + measured.p2_3.hasOneTier +
        "; Baseline prices footers " + measured.p2_3.baselinePrices + ".",
      pass: measured.p2_3.hasOneTier && measured.p2_3.baselinePrices === 0,
    },
    {
      id: "P2-4",
      title: "Calculator mobile result position",
      before: "Total per turn top 1186px at 390x844.",
      after: "Total per turn top " + (measured.p2_4.top === null ? "missing" : measured.p2_4.top.toFixed(1) + "px") + ".",
      pass: measured.p2_4.top !== null && measured.p2_4.top < 844,
    },
    {
      id: "P2-5",
      title: "Loading/error shape and error copy",
      before: "Loading was a generic stack; error exposed Request failed (500): /site-data/search-index.json.",
      after:
        "Loading skeletons " + state.loadingSkeletons +
        "; error text contains internal path " + state.errorText.includes("/site-data/") + ".",
      pass: state.loadingSkeletons >= 6 && !state.errorText.includes("/site-data/") && state.errorText.includes("could not be loaded"),
    },
  ];

  const matrix = {
    routes: ROUTES.map((route) => route.name),
    themes: THEMES,
    widths: VIEWPORTS.map((viewport) => viewport.width),
    expected: ROUTES.length * THEMES.length * VIEWPORTS.length,
    covered: screenshots.filter((shot) => shot.kind === "route").length,
  };
  matrix.uncovered = Math.max(0, matrix.expected - matrix.covered);

  const artifact = await artifactHash();
  const manifest = {
    codeHead: git(["rev-parse", "HEAD"]),
    baseUrl: BASE_URL,
    buildCommand: BUILD_COMMAND,
    artifactHash: artifact.hash,
    artifactHashAlgorithm:
      "SHA-256 over sorted relative paths and file bytes, each framed with NUL separators",
    artifactFiles: artifact.files,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    verification,
    deviceScaleFactor: DPR,
    generatedAt: new Date().toISOString(),
    browser: chromePath(),
    matrix,
    longDetailMeasurements: longId,
    searchScreenshots: screenshots.filter((shot) => shot.kind.startsWith("search")).length,
    stateScreenshots: screenshots.filter((shot) => shot.kind === "state").length,
    longDetailScreenshots: screenshots.filter((shot) => shot.kind === "long-detail").length,
    checks,
    consoleErrors: errors,
    overflows,
  };
  await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(path.join(OUT, "report.html"), renderReport(manifest, screenshots));
  console.log(
    JSON.stringify(
      {
        codeHead: manifest.codeHead,
        nodeVersion: manifest.nodeVersion,
        artifactHash: manifest.artifactHash,
        buildTests: verification.pass + "/" + verification.tests,
        routeScreenshots: matrix.covered,
        longDetailScreenshots: manifest.longDetailScreenshots,
        uncovered: matrix.uncovered,
        checks: checks.map((check) => ({ id: check.id, pass: check.pass })),
        consoleErrors: errors.length,
        overflows: overflows.length,
      },
      null,
      2,
    ),
  );
  if (checks.some((check) => !check.pass) || errors.length || overflows.length || matrix.uncovered > 0) {
    process.exitCode = 1;
  }
}

function renderReport(manifest, screenshots) {
  const before = "../review-20261217/screenshots/";
  const after = "screenshots/";
  const imagePairs = {
    "P0-1": { before: ["annotated-02-model-card-clipping.png"], after: ["browse-light-1280.png", "browse-light-390.png"] },
    "P0-2": { before: ["annotated-01-mobile-hero-search.png"], after: ["home-light-390.png"] },
    "P1-1": { before: ["annotated-03-search-dialog.png", "annotated-04-search-mobile.png"], after: ["search-light-1280.png", "search-light-390.png"] },
    "P1-2": { before: ["annotated-09-search-empty-enter.png"], after: ["search-empty-light-1280.png"] },
    "P1-3": { before: ["annotated-05-mobile-detail-header.png"], after: ["detail-light-390.png"] },
    "P1-3b": {
      before: [],
      after: [
        "detail-long-light-390.png",
        "detail-long-light-360.png",
        "detail-long-light-320.png",
      ],
    },
    "P1-4": { before: ["annotated-06-mobile-nav-targets.png"], after: ["home-light-390.png"] },
    "P1-5": { before: ["annotated-07-solid-glass-override.png"], after: ["home-light-1280.png"] },
    "P2-1": { before: ["home-light-1280.png"], after: ["home-light-1280.png"] },
    "P2-2": { before: ["annotated-08-home-hierarchy.png"], after: ["home-light-1280.png"] },
    "P2-3": { before: ["browse-light-1280.png"], after: ["browse-light-1280.png"] },
    "P2-4": { before: ["calculator-light-390.png"], after: ["calculator-light-390.png"] },
    "P2-5": { before: ["browse-loading-light-1280.png", "browse-error-light-1280.png"], after: ["browse-loading-light-1280.png", "browse-error-light-1280.png"] },
  };
  const checkRows = manifest.checks
    .map(
      (check) =>
        "<tr><td>" + check.id + "</td><td>" + escapeHtml(check.title) + "</td><td class=\"" +
        (check.pass ? "pass" : "fail") + "\">" + (check.pass ? "PASS" : "FAIL") +
        "</td><td>" + escapeHtml(check.before) + "</td><td>" + escapeHtml(check.after) + "</td></tr>",
    )
    .join("\n");
  const sections = manifest.checks
    .map((check) => {
      const pairs = imagePairs[check.id] || { before: [], after: [] };
      const images = [
        ...pairs.before.map((file) => ({ file, label: "before", dir: before })),
        ...pairs.after.map((file) => ({ file, label: "after", dir: after })),
      ]
        .map(
          ({ file, label, dir }) =>
            '<figure><figcaption>' + label + '</figcaption><img src="' + dir + file +
            '" alt="' + check.id + " " + label + '"></figure>',
        )
        .join("");
      return (
        '<section class="finding ' + (check.pass ? "pass" : "fail") + '">' +
        "<h2>" + check.id + " · " + escapeHtml(check.title) + "</h2>" +
        '<p class="status">' + (check.pass ? "PASS" : "FAIL") + "</p>" +
        '<p><strong>Before:</strong> ' + escapeHtml(check.before) + "</p>" +
        '<p><strong>After:</strong> ' + escapeHtml(check.after) + "</p>" +
        '<div class="pairs">' + images + "</div></section>"
      );
    })
    .join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>site v2 taste fixes evidence</title>
<style>
body{font:15px/1.55 system-ui,sans-serif;margin:0;background:#f4f4f5;color:#18181b}main{max-width:1180px;margin:auto;padding:2rem}h1{font-size:1.6rem}table{border-collapse:collapse;width:100%;background:#fff;font-size:.82rem}th,td{border:1px solid #d4d4d8;padding:.5rem;text-align:left;vertical-align:top}th{background:#fafafa}.pass{color:#166534;font-weight:700}.fail{color:#b91c1c;font-weight:700}.finding{background:#fff;border:1px solid #d4d4d8;border-radius:12px;margin:1.5rem 0;padding:1rem 1.25rem}.finding.fail{border-color:#b91c1c}.pairs{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:.8rem}.pairs figure{margin:0}.pairs img{display:block;width:100%;height:auto;border:1px solid #d4d4d8;border-radius:8px;background:#e4e4e7}.pairs figcaption{font-size:.72rem;color:#52525b;text-transform:uppercase;letter-spacing:.08em}.status{margin:.2rem 0 1rem}code{background:#f4f4f5;padding:.1rem .3rem;border-radius:4px}.meta{color:#52525b}
</style></head><body><main>
<h1>models-json site v2 — taste review fixes</h1>
<p class="meta">Code head <code>${manifest.codeHead}</code> · Node <code>${manifest.nodeVersion}</code> (${manifest.platform}/${manifest.arch}) · artifact <code>${manifest.artifactHash.slice(0, 16)}</code> (${manifest.artifactFiles} files) · build tests ${manifest.verification.pass}/${manifest.verification.tests} · ${manifest.matrix.covered}/${manifest.matrix.expected} route screenshots · UNCOVERED=${manifest.matrix.uncovered} · search ${manifest.searchScreenshots} · states ${manifest.stateScreenshots} · long-id ${manifest.longDetailScreenshots} · console errors ${manifest.consoleErrors.length} · overflows ${manifest.overflows.length}</p>
<table><thead><tr><th>ID</th><th>Finding</th><th>Status</th><th>Before</th><th>After</th></tr></thead><tbody>${checkRows}</tbody></table>
${sections}
</main></body></html>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
