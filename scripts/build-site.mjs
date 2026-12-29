#!/usr/bin/env node
// Build the static GitHub Pages site from site/ + dist/.
//
// Output (deterministic for a fixed snapshot):
//   index.html, search/index.html, models/index.html, calculator/index.html,
//   404.html (History API fallback), CNAME, .nojekyll
//   assets/ (site/assets copied verbatim)
//   site-data/catalog-meta.json   small metadata + providers + featured models
//   site-data/search-index.json   one row per model for client-side search
//   site-data/models/NN.json      32 detail shards (provider/id hash)
//
// The full 14 MB dist/models.json is never part of the initial page load.

import { mkdir, readFile, readdir, copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CUSTOM_DOMAIN = 'models.jixoai.com';
export const SITE_ORIGIN = 'https://' + CUSTOM_DOMAIN;
export const SHARD_COUNT = 32;
export const RELEASE_BASE = 'https://github.com/jixoai/models-json/releases/latest/download';
export const RELEASE_ASSETS = [
  'models.json',
  'models.lite.json',
  'models.csv',
  'models.lite.csv',
  'models.csv.columns.json',
  'models-catalog.schema.json',
  'patch.schema.json',
  'agents.json',
  'agents.lite.json',
  'agents.schema.json',
  'models-json-icons-svg.zip',
  'models-json-icons-webp.zip',
  'SHA256SUMS.txt',
];

const FEATURED_PROVIDERS = ['openai', 'anthropic', 'google', 'deepseek', 'xai', 'mistral'];

export const SITE_PAGES = [
  {
    path: 'index.html',
    title: 'models-json — public AI model catalog snapshot',
    canonical: SITE_ORIGIN + '/',
  },
  {
    path: 'search/index.html',
    title: 'Search models — models-json',
    canonical: SITE_ORIGIN + '/search/',
  },
  {
    path: 'models/index.html',
    title: 'Models — models-json',
    canonical: SITE_ORIGIN + '/models/',
  },
  {
    path: 'calculator/index.html',
    title: 'Token price calculator — models-json',
    canonical: SITE_ORIGIN + '/calculator/',
  },
  {
    path: '404.html',
    title: 'Page not found — models-json',
    canonical: SITE_ORIGIN + '/404.html',
  },
];

export function fnv1a32(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function shardFor(provider, id, shardCount = SHARD_COUNT) {
  return fnv1a32(provider + '/' + id) % shardCount;
}

export function shardName(shard) {
  return Number(shard).toString(16).padStart(2, '0');
}

export function kindCounts(models) {
  const counts = {};
  for (const model of models) counts[model.kind] = (counts[model.kind] || 0) + 1;
  return counts;
}

export function baselineSummary(pricing) {
  if (!pricing || pricing.baseline === null || typeof pricing.baseline !== 'object') return null;
  const baseline = pricing.baseline;
  const timeTiers = Array.isArray(pricing.timeTiers) ? pricing.timeTiers : [];
  const peak = timeTiers.find((tier) => tier && tier.id === 'peak') || null;
  const defaultTimeTier =
    timeTiers.find((tier) => tier && tier.default === true) || timeTiers[0] || null;
  return {
    currency: pricing.currency === 'CNY' ? 'CNY' : 'USD',
    input: baseline.input ?? null,
    output: baseline.output ?? null,
    cacheRead: baseline.cacheRead ?? null,
    cacheWrite: baseline.cacheWrite ?? null,
    tierCount: Array.isArray(pricing.tiers) ? pricing.tiers.length : 0,
    ...(timeTiers.length > 0
      ? {
          timeTierCount: timeTiers.length,
          defaultTimeTier:
            defaultTimeTier && typeof defaultTimeTier.id === 'string' ? defaultTimeTier.id : null,
          peak: peak && peak.prices
            ? {
                input: peak.prices.input ?? null,
                output: peak.prices.output ?? null,
                cacheRead: peak.prices.cacheRead ?? null,
                cacheWrite: peak.prices.cacheWrite ?? null,
              }
            : null,
          peakMultiplier: peak && typeof peak.multiplier === 'number' ? peak.multiplier : null,
          pricingStatus: pricing.status ?? null,
        }
      : {}),
  };
}

const SEARCH_CAPABILITY_KEYS = [
  'reasoning',
  'toolCall',
  'structuredOutput',
  'webSearch',
  'systemMessages',
  'midConversationSystemMessages',
  'attachment',
  'temperature',
  'openWeights',
];

function searchModalities(model) {
  const modalities = model.capabilities?.modalities || {};
  return {
    input: Array.isArray(modalities.input) ? modalities.input.slice() : [],
    output: Array.isArray(modalities.output) ? modalities.output.slice() : [],
  };
}

function searchCapabilities(model) {
  const flags = SEARCH_CAPABILITY_KEYS.filter((key) => model.capabilities?.[key] === true);
  if (Array.isArray(model.capabilities?.reasoningEffort?.values) && model.capabilities.reasoningEffort.values.length > 0) {
    flags.push('reasoningEffort');
  }
  return flags;
}

export function buildSearchIndex(catalog, source = 'dist/models.json') {
  const models = catalog.models.map((model) => ({
    provider: model.provider,
    id: model.id,
    displayName: model.displayName,
    kind: model.kind,
    family: model.family,
    contextWindow: model.capabilities?.contextWindow ?? null,
    releaseDate: model.capabilities?.releaseDate ?? null,
    modalities: searchModalities(model),
    capabilities: searchCapabilities(model),
    pricing: baselineSummary(model.pricing),
    ...(Object.prototype.hasOwnProperty.call(model, 'vendor') ? { vendor: model.vendor ?? null } : {}),
    ...(Object.prototype.hasOwnProperty.call(model, 'iconName') ? { iconName: model.iconName ?? null } : {}),
    ...(typeof model.avgCacheHitRatePct === 'number'
      ? { avgCacheHitRatePct: model.avgCacheHitRatePct }
      : {}),
  }));
  return {
    schemaVersion: 1,
    source,
    count: models.length,
    models,
  };
}

export function buildDetailModel(model) {
  return {
    provider: model.provider,
    id: model.id,
    displayName: model.displayName,
    family: model.family,
    kind: model.kind,
    subcategories: model.subcategories,
    capabilities: model.capabilities,
    pricing: model.pricing
      ? {
          currency: model.pricing.currency,
          unit: model.pricing.unit,
          baseline: model.pricing.baseline,
          tiers: model.pricing.tiers,
          ...(Array.isArray(model.pricing.timeTiers) && model.pricing.timeTiers.length > 0
            ? { timeTiers: model.pricing.timeTiers }
            : {}),
          source: model.pricing.source,
          ...(model.pricing.sourceUrl ? { sourceUrl: model.pricing.sourceUrl } : {}),
          ...(model.pricing.status ? { status: model.pricing.status } : {}),
        }
      : model.pricing,
    ...(typeof model.avgCacheHitRatePct === 'number'
      ? { avgCacheHitRatePct: model.avgCacheHitRatePct }
      : {}),
    sources: model.sources,
    ...(Object.prototype.hasOwnProperty.call(model, 'vendor') ? { vendor: model.vendor ?? null } : {}),
    ...(Object.prototype.hasOwnProperty.call(model, 'iconName') ? { iconName: model.iconName ?? null } : {}),
  };
}

export function buildDetailChunks(catalog, shardCount = SHARD_COUNT) {
  const chunks = Array.from({ length: shardCount }, (_, shard) => ({
    schemaVersion: 1,
    shard,
    models: [],
  }));
  for (const model of catalog.models) {
    const shard = shardFor(model.provider, model.id, shardCount);
    chunks[shard].models.push(buildDetailModel(model));
  }
  return chunks;
}

export function selectFeatured(catalog, limit = 6) {
  const eligible = catalog.models
    .map((model, index) => ({ model, index }))
    .filter(({ model }) => model.pricing?.baseline
      && model.pricing.baseline.input !== undefined
      && model.pricing.baseline.output !== undefined);
  // Newest first; ties keep catalog order. Prefer one model per creator so the
  // home row is a fresh cross-creator snapshot rather than six old flagships.
  eligible.sort((a, b) => {
    const left = a.model.capabilities?.releaseDate || a.model.capabilities?.lastUpdated || '';
    const right = b.model.capabilities?.releaseDate || b.model.capabilities?.lastUpdated || '';
    if (left !== right) return right.localeCompare(left);
    return a.index - b.index;
  });
  const picked = [];
  const seen = new Set();
  const seenCreators = new Set();
  for (const { model } of eligible) {
    const creator = model.vendor || model.creator || model.provider;
    if (seenCreators.has(creator)) continue;
    const key = model.provider + '/' + model.id;
    if (seen.has(key)) continue;
    seenCreators.add(creator);
    seen.add(key);
    picked.push(model);
    if (picked.length >= limit) break;
  }
  for (const { model } of eligible) {
    if (picked.length >= limit) break;
    const key = model.provider + '/' + model.id;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(model);
  }
  return picked.slice(0, limit).map((model) => ({
    provider: model.provider,
    id: model.id,
    displayName: model.displayName,
    kind: model.kind,
    family: model.family ?? null,
    contextWindow: model.capabilities?.contextWindow ?? null,
    releaseDate: model.capabilities?.releaseDate ?? null,
    modalities: searchModalities(model),
    capabilities: searchCapabilities(model),
    pricing: baselineSummary(model.pricing),
    ...(Object.prototype.hasOwnProperty.call(model, 'vendor') ? { vendor: model.vendor ?? null } : {}),
    ...(Object.prototype.hasOwnProperty.call(model, 'iconName') ? { iconName: model.iconName ?? null } : {}),
    ...(typeof model.avgCacheHitRatePct === 'number'
      ? { avgCacheHitRatePct: model.avgCacheHitRatePct }
      : {}),
  }));
}

export function payloadSizes(searchText, chunkTexts, metaText = '') {
  const chunkBytes = chunkTexts.map((text) => Buffer.byteLength(text, 'utf8'));
  return {
    searchIndexBytes: Buffer.byteLength(searchText, 'utf8'),
    detailChunkCount: chunkTexts.length,
    detailChunkMinBytes: chunkBytes.length ? Math.min(...chunkBytes) : 0,
    detailChunkMaxBytes: chunkBytes.length ? Math.max(...chunkBytes) : 0,
    detailChunkTotalBytes: chunkBytes.reduce((sum, bytes) => sum + bytes, 0),
    metaBytes: Buffer.byteLength(metaText, 'utf8'),
  };
}

export function defaultCatalogModel(catalog) {
  const models = catalog.models || [];
  const flash = models.find((model) => model.provider === 'deepseek' && model.id === 'deepseek-flash');
  const deepseek = flash || models.find((model) => model.provider === 'deepseek');
  const fallback = deepseek || selectFeatured(catalog, 1)[0];
  return fallback ? { provider: fallback.provider, id: fallback.id } : null;
}

export function buildCatalogMeta(catalog, lite, options = {}) {
  const shardCount = options.shardCount ?? SHARD_COUNT;
  const payloads = options.payloads ?? {};
  const withBaseline = catalog.models.filter((model) => model.pricing?.baseline !== null).length;
  const withTiers = catalog.models.filter((model) => (model.pricing?.tiers || []).length > 0).length;
  return {
    schemaVersion: 1,
    catalogSchemaVersion: catalog.schemaVersion,
    generatedFrom: options.generatedFrom ?? 'dist/models.json',
    asOf: lite.asOf,
    counts: {
      models: catalog.models.length,
      providers: catalog.providers.length,
      withBaseline,
      withoutBaseline: catalog.models.length - withBaseline,
      withTiers,
      liteModels: lite.models.length,
      liteProviders: lite.providers.length,
      kinds: kindCounts(catalog.models),
    },
    selection: lite.selection,
    taxonomy: catalog.taxonomy,
    providers: catalog.providers,
    sources: catalog.sources,
    featured: selectFeatured(catalog),
    defaultModel: defaultCatalogModel(catalog),
    ...(options.release ? { release: options.release } : {}),
    shards: {
      count: shardCount,
      algorithm: 'fnv1a32(provider/id) % count',
      path: '/site-data/models/',
      name: 'two lowercase hex digits',
    },
    payloads,
  };
}

export function buildSiteData(catalog, lite, options = {}) {
  const shardCount = options.shardCount ?? SHARD_COUNT;
  const searchIndex = buildSearchIndex(catalog);
  const searchText = JSON.stringify(searchIndex);
  const chunks = buildDetailChunks(catalog, shardCount);
  const chunkTexts = chunks.map((chunk) => JSON.stringify(chunk));
  const payloads = payloadSizes(searchText, chunkTexts);
  // metaBytes describes the metadata document itself; converge in a few
  // passes so the reported size is the size of the bytes we actually write.
  let meta;
  let metaText = '';
  for (let pass = 0; pass < 4; pass += 1) {
    meta = buildCatalogMeta(catalog, lite, { shardCount, payloads });
    const nextText = JSON.stringify(meta);
    const nextBytes = Buffer.byteLength(nextText, 'utf8');
    const stable = nextText === metaText;
    metaText = nextText;
    payloads.metaBytes = nextBytes;
    if (stable) break;
  }
  return {
    searchIndex,
    searchText,
    chunks,
    chunkTexts,
    meta,
    metaText,
    payloads,
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderSite({ templateHtml, cname, catalog, lite, title, canonical }) {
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
    '{{PAGE_TITLE}}': escapeHtml(title || 'models-json — public AI model catalog snapshot'),
    '{{CANONICAL}}': escapeHtml(canonical || SITE_ORIGIN + '/'),
  };
  let html = templateHtml;
  for (const [token, value] of Object.entries(replacements)) {
    html = html.replaceAll(token, value);
  }
  const leftover = /\{\{[A-Z0-9_]+\}\}/.exec(html);
  if (leftover) throw new Error('unreplaced template token: ' + leftover[0]);
  return { indexHtml: html, cname: cname.trim() + '\n' };
}

async function copyDir(sourceDir, targetDir) {
  await mkdir(targetDir, { recursive: true });
  const entries = await readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const source = path.join(sourceDir, entry.name);
    const target = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      await copyDir(source, target);
    } else if (entry.isFile()) {
      await copyFile(source, target);
    }
  }
}

export async function buildSite({
  outDir,
  catalog,
  lite,
  templateHtml,
  cname,
  assetsDir,
}) {
  if (!outDir) throw new Error('outDir is required');
  const resolvedOut = path.resolve(outDir);
  if (resolvedOut === path.parse(resolvedOut).root) throw new Error('refusing to build into the filesystem root');
  if (resolvedOut === ROOT) throw new Error('refusing to build over the repository root');
  if (!catalog || !lite) throw new Error('catalog and lite catalogs are required');
  const template = templateHtml ?? await readFile(path.join(ROOT, 'site', 'index.html'), 'utf8');
  const cnameText = cname ?? await readFile(path.join(ROOT, 'site', 'CNAME'), 'utf8');
  const assets = assetsDir ?? path.join(ROOT, 'site', 'assets');
  const data = buildSiteData(catalog, lite);

  await mkdir(resolvedOut, { recursive: true });
  const files = [];

  for (const page of SITE_PAGES) {
    const rendered = renderSite({
      templateHtml: template,
      cname: cnameText,
      catalog,
      lite,
      title: page.title,
      canonical: page.canonical,
    });
    const target = path.join(resolvedOut, page.path);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, rendered.indexHtml, 'utf8');
    files.push(page.path);
  }

  await writeFile(path.join(resolvedOut, 'CNAME'), cnameText.trim() + '\n', 'utf8');
  await writeFile(path.join(resolvedOut, '.nojekyll'), '', 'utf8');
  files.push('CNAME', '.nojekyll');

  await mkdir(path.join(resolvedOut, 'site-data', 'models'), { recursive: true });
  await writeFile(path.join(resolvedOut, 'site-data', 'search-index.json'), data.searchText, 'utf8');
  await writeFile(path.join(resolvedOut, 'site-data', 'catalog-meta.json'), data.metaText, 'utf8');
  files.push('site-data/search-index.json', 'site-data/catalog-meta.json');
  for (const [shard, text] of data.chunkTexts.entries()) {
    const name = 'site-data/models/' + shardName(shard) + '.json';
    await writeFile(path.join(resolvedOut, name), text, 'utf8');
    files.push(name);
  }

  await copyDir(assets, path.join(resolvedOut, 'assets'));
  files.push('assets/');

  return { outDir: resolvedOut, files, payloads: data.payloads };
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
  const result = await buildSite({ outDir, catalog, lite, templateHtml, cname });
  console.log('wrote site to ' + result.outDir);
  console.log(
    'payloads: search-index ' + (result.payloads.searchIndexBytes / 1048576).toFixed(2) + ' MB · ' +
    result.payloads.detailChunkCount + ' detail chunks ' +
    (result.payloads.detailChunkMinBytes / 1024).toFixed(0) + '–' +
    (result.payloads.detailChunkMaxBytes / 1024).toFixed(0) + ' KB · ' +
    'meta ' + (result.payloads.metaBytes / 1024).toFixed(0) + ' KB',
  );
}

const invokedDirectly = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('build-site failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
