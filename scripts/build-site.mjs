#!/usr/bin/env node
// Build the static GitHub Pages site from site/index.html + site/CNAME and the
// committed catalog counts. Output is deterministic for a given dist snapshot.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CUSTOM_DOMAIN = 'models.jixoai.com';

function kindCounts(models) {
  const counts = {};
  for (const model of models) counts[model.kind] = (counts[model.kind] || 0) + 1;
  return counts;
}

export function renderSite({ templateHtml, cname, catalog, lite }) {
  if (typeof templateHtml !== 'string' || templateHtml === '') throw new Error('site template is empty');
  if (typeof cname !== 'string' || cname.trim() !== CUSTOM_DOMAIN) {
    throw new Error('site/CNAME must contain exactly ' + CUSTOM_DOMAIN);
  }
  if (!catalog || !Array.isArray(catalog.models)) throw new Error('full catalog is required');
  if (!lite || !Array.isArray(lite.models)) throw new Error('lite catalog is required');
  const fullKinds = kindCounts(catalog.models);
  const liteKinds = kindCounts(lite.models);
  const replacements = {
    '{{SCHEMA_VERSION}}': String(catalog.schemaVersion),
    '{{AS_OF}}': String(lite.asOf),
    '{{CUTOFF_DATE}}': String(lite.selection.cutoffDate),
    '{{WINDOW_MONTHS}}': String(lite.selection.windowMonths),
    '{{FULL_PROVIDERS}}': String(catalog.providers.length),
    '{{FULL_MODELS}}': String(catalog.models.length),
    '{{LITE_PROVIDERS}}': String(lite.providers.length),
    '{{LITE_MODELS}}': String(lite.models.length),
    '{{MAINSTREAM_PROVIDERS}}': String(lite.selection.mainstreamProviders.length),
    '{{FULL_KINDS}}': Object.entries(fullKinds).map(([kind, count]) => kind + ': ' + count).join(', '),
    '{{LITE_KINDS}}': Object.entries(liteKinds).map(([kind, count]) => kind + ': ' + count).join(', '),
    '{{FULL_BASELINE_MISSING}}': String(catalog.models.filter((model) => model.pricing.baseline === null).length),
    '{{LITE_PERCENT}}': ((lite.models.length / catalog.models.length) * 100).toFixed(1),
  };
  let html = templateHtml;
  for (const [token, value] of Object.entries(replacements)) {
    html = html.replaceAll(token, value);
  }
  const leftover = /\{\{[A-Z0-9_]+\}\}/.exec(html);
  if (leftover) throw new Error('unreplaced template token: ' + leftover[0]);
  return { indexHtml: html, cname: cname.trim() + '\n' };
}

async function main() {
  const argv = process.argv.slice(2);
  let outDir = path.join(ROOT, '_site');
  let catalogPath = path.join(ROOT, 'dist', 'models.json');
  let litePath = path.join(ROOT, 'dist', 'models.lite.json');
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out') {
      index += 1;
      if (!argv[index]) throw new Error('--out requires a directory');
      outDir = path.resolve(argv[index]);
    } else if (arg === '--catalog') {
      index += 1;
      if (!argv[index]) throw new Error('--catalog requires a path');
      catalogPath = path.resolve(argv[index]);
    } else if (arg === '--lite') {
      index += 1;
      if (!argv[index]) throw new Error('--lite requires a path');
      litePath = path.resolve(argv[index]);
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/build-site.mjs [--out <dir>] [--catalog <path>] [--lite <path>]');
      return;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  const [templateHtml, cname, catalog, lite] = await Promise.all([
    readFile(path.join(ROOT, 'site', 'index.html'), 'utf8'),
    readFile(path.join(ROOT, 'site', 'CNAME'), 'utf8'),
    readFile(catalogPath, 'utf8').then((text) => JSON.parse(text)),
    readFile(litePath, 'utf8').then((text) => JSON.parse(text)),
  ]);
  const rendered = renderSite({ templateHtml, cname, catalog, lite });
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'index.html'), rendered.indexHtml, 'utf8');
  await writeFile(path.join(outDir, 'CNAME'), rendered.cname, 'utf8');
  await writeFile(path.join(outDir, '.nojekyll'), '', 'utf8');
  console.log('wrote site to ' + outDir);
}

const invokedDirectly = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('build-site failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
