// Browser smoke for the /icons/ download paths: downloads the static SVG and
// WebP packs linked from the page, validates their listings, builds a real ZIP
// from the current selection, and exercises the canvas custom-size re-render
// (PNG + WebP) checking the downloaded magic.
// Writes site-v2/evidence/launch-icons.json.

import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(HERE, "..", "..");
const OUT = path.resolve(SITE_ROOT, "evidence", "launch-icons.json");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:13681";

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

function git(args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
}

async function main() {
  await mkdir(path.dirname(OUT), { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromePath() });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  await page.goto(BASE_URL + "/icons/?icon=deepseek", { waitUntil: "domcontentloaded" });
  const manifest = JSON.parse(
    await readFile(path.join(SITE_ROOT, "public", "icons", "manifest.json"), "utf8"),
  );
  const iconCount = manifest.icons.length;
  const staticPacks = [];
  const links = page.getByRole("link", { name: /Download all/ });
  await links.first().waitFor({ timeout: 30000 });
  for (const expectedSuffix of ["vector.svg", "512.webp"]) {
    const count = await links.count();
    if (count !== 2) throw new Error("expected 2 static pack links, found " + count);
    const link = expectedSuffix === "vector.svg" ? links.nth(0) : links.nth(1);
    const href = await link.getAttribute("href");
    const downloadAttr = await link.getAttribute("download");
    if (!href || !href.startsWith("/icons/packs/") || !downloadAttr) {
      throw new Error("static pack link missing href/download for " + expectedSuffix);
    }
    const packDownloadPromise = page.waitForEvent("download");
    await link.click();
    const packDownload = await packDownloadPromise;
    const packPath = await packDownload.path();
    const listing = execFileSync("unzip", ["-Z1", packPath], { encoding: "utf8" })
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const hasFormat = listing.filter((entry) => entry.endsWith("/" + expectedSuffix)).length === iconCount;
    if (!hasFormat) throw new Error("static pack " + href + " missing " + iconCount + " " + expectedSuffix + " entries");
    if (listing.length !== iconCount + 3) {
      throw new Error("static pack " + href + " has " + listing.length + " entries, expected " + (iconCount + 3));
    }
    staticPacks.push({
      href,
      suggestedFilename: packDownload.suggestedFilename(),
      entries: listing.length,
      bytes: (await readFile(packPath)).length,
    });
  }
  const matrixTab = page.getByRole("tab", { name: "Static matrix" });
  await matrixTab.waitFor({ timeout: 30000 });
  await matrixTab.click();
  await page.waitForFunction(() => document.body.innerText.includes("bytes selected"), null, { timeout: 30000 });
  const zipDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download ZIP/ }).click();
  const zipDownload = await zipDownloadPromise;
  const zipPath = await zipDownload.path();
  const zipName = zipDownload.suggestedFilename();
  const zipListing = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const expectedZipEntries = ["manifest.json", "LICENSE-lobe-icons", "NOTICE", "deepseek-vector.svg", "deepseek-32.webp", "deepseek-64.webp", "deepseek-128.webp"];
  const missingZip = expectedZipEntries.filter((entry) => !zipListing.includes(entry));

  const customResults = [];
  await page.getByRole("tab", { name: "Export studio" }).click();
  await page.waitForTimeout(200);
  for (const format of ["png", "webp"]) {
    await page.getByLabel("Format", { exact: true }).click();
    await page.getByRole("option", { name: format === "png" ? "PNG" : "WebP", exact: true }).click();
    await page.getByLabel("Size (px)", { exact: true }).fill("96");
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download customized icon/ }).click();
    const download = await downloadPromise;
    const bytes = await readFile(await download.path());
    const magic =
      format === "png"
        ? bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
        : bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
    customResults.push({
      format,
      suggestedFilename: download.suggestedFilename(),
      bytes: bytes.length,
      magicOk: magic,
    });
  }

  await context.close();
  await browser.close();
  const failures = [];
  if (missingZip.length > 0) failures.push("ZIP is missing entries: " + missingZip.join(", "));
  for (const result of customResults) {
    if (!result.magicOk) failures.push("custom " + result.format + " magic mismatch (" + result.suggestedFilename + ")");
    if (result.bytes < 100) failures.push("custom " + result.format + " download too small (" + result.bytes + ")");
  }
  if (consoleErrors.length > 0) failures.push("console errors: " + consoleErrors.join(" | "));
  const report = {
    codeHead: git(["rev-parse", "HEAD"]),
    baseUrl: BASE_URL,
    generatedAt: new Date().toISOString(),
    zip: { suggestedFilename: zipName, entries: zipListing.length, listing: zipListing, missing: missingZip },
    staticPacks,
    customRenders: customResults,
    consoleErrors,
    failures,
  };
  await writeFile(OUT, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ zipEntries: zipListing.length, customRenders: customResults, failures }, null, 2));
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exitCode = 1;
});
