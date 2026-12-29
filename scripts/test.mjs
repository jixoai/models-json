// Unit tests for the dependency-free build/test machinery.
// Run with: node --test scripts/test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  perMillionFromPerTokenString,
  priceLineFromOpenRouter,
  priceLineFromFields,
  MODELS_DEV_PRICE_FIELDS,
} from './lib/price.mjs';
import { applyMergePatch, applyPatchToCatalog } from './lib/merge-patch.mjs';
import { validate } from './lib/json-schema-lite.mjs';
import {
  DEFAULT_CONFIG_PATH,
  buildLiteCatalog,
  diffLiteSelection,
  findMissingMainstreamProviders,
  isWithinWindow,
  isValidIsoDate,
  modelFreshnessDate,
  parseMainstreamConfig,
  subtractMonthsIsoDate,
} from './lib/lite.mjs';
import {
  COLUMNS,
  COLUMN_NAMES,
  buildColumnsSidecar,
  encodeCsv,
  flattenModelRow,
  parseCsv,
  serializeColumnsSidecar,
  serializeCsvForCatalog,
  validateCsvText,
} from './lib/csv.mjs';
import { buildCatalog, renderArtifacts } from './build.mjs';
import { baseReleaseTag, nextReleaseTag, parseTagList } from './release-tag.mjs';
import { buildChecksumText, formatChecksumLine, sha256Bytes } from './checksums.mjs';
import { buildZip, crc32, readZipEntries } from './lib/zip.mjs';
import { buildReleaseNotes } from './release-notes.mjs';
import {
  buildDetailChunks,
  buildSearchIndex,
  buildSite,
  buildSiteData,
  renderSite,
  RELEASE_ASSETS,
  RELEASE_BASE,
  shardFor,
  shardName,
  SITE_PAGES,
} from './build-site.mjs';
import {
  buildCreatorArtifact,
  buildCreatorCatalog,
  validateCreatorArtifact,
  validateCreatorCatalog,
  validateOfficialFacts,
} from './build-creators.mjs';
import {
  buildCreatorSiteCatalog,
  buildCreatorSiteData,
  buildSearchNames,
} from './build-site-v2-data.mjs';
import {
  calcModelCost,
  calcSessionCost,
  calcTurnCost,
  clampMultiplier,
  convertCurrency,
  DISPLAY_CURRENCIES,
  effectivePrices,
  FX_RATES,
  fxPairFor,
  normalizeFxRate,
  normalizeImport,
  normalizeModelConfig,
  overrideRate,
  RATES_DATE,
  rateBetween,
  resolveTierLines,
  sampleSessionCurve,
  tierBoundaryRows,
  toDisplayCurrency,
} from '../site/assets/lib/pricing.mjs';
import {
  canonicalForRoute,
  modelPath,
  modelStaticPath,
  parseRoute,
  searchPath,
  calculatorPath,
} from '../site/assets/lib/routes.mjs';
import { searchModels } from '../site/assets/lib/search.mjs';
import { customModelToExport } from '../site/assets/lib/store.mjs';
import { formatContext } from '../site/assets/lib/format.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function latestFixtureFile(directory, prefix, suffix = '.json') {
  const names = (await readdir(directory))
    .filter((name) => name.startsWith(prefix) && name.endsWith(suffix))
    .map((name) => {
      const date = name.slice(prefix.length, name.length - suffix.length);
      return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { name, date } : null;
    })
    .filter(Boolean)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (names.length === 0) throw new Error('fixture not found for ' + prefix + ' in ' + directory);
  return path.join(directory, names[0].name);
}
const DIST = path.join(ROOT, 'dist');
const SCHEMA = JSON.parse(await readFile(path.join(ROOT, 'schema', 'v1', 'models-catalog.schema.json'), 'utf8'));
const PATCH_SCHEMA = JSON.parse(await readFile(path.join(ROOT, 'schema', 'v1', 'patch.schema.json'), 'utf8'));
const FULL = JSON.parse(await readFile(path.join(DIST, 'models.json'), 'utf8'));
const LITE = JSON.parse(await readFile(path.join(DIST, 'models.lite.json'), 'utf8'));
const CONFIG_RAW = JSON.parse(await readFile(path.join(ROOT, DEFAULT_CONFIG_PATH), 'utf8'));
const CONFIG = parseMainstreamConfig(CONFIG_RAW);
const FULL_CSV = await readFile(path.join(DIST, 'models.csv'), 'utf8');
const LITE_CSV = await readFile(path.join(DIST, 'models.lite.csv'), 'utf8');
const COLUMNS_SIDECAR = JSON.parse(await readFile(path.join(DIST, 'models.csv.columns.json'), 'utf8'));
const SITE_TEMPLATE = await readFile(path.join(ROOT, 'site', 'index.html'), 'utf8');
const SITE_CNAME = await readFile(path.join(ROOT, 'site', 'CNAME'), 'utf8');
const PREBUILT_CATALOG = await readFile(path.join(DIST, 'models.json'), 'utf8');

function assertClose(actual, expected, epsilon = 1e-9, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    message || String(actual) + ' is not within ' + epsilon + ' of ' + expected,
  );
}

function assertSearchIndexCoverage(catalog, index) {
  assert.equal(index.count, catalog.models.length);
  assert.equal(index.models.length, catalog.models.length);
}

test('per-token decimal strings convert exactly to per-1M USD', () => {
  assert.equal(perMillionFromPerTokenString('0.0000008'), 0.8);
  assert.equal(perMillionFromPerTokenString('0.0000025'), 2.5);
  assert.equal(perMillionFromPerTokenString('0.0000000833333333333333'), 0.0833333333333333);
  assert.equal(perMillionFromPerTokenString('0'), 0);
  assert.equal(perMillionFromPerTokenString('0.0000000001'), 0.0001);
  assert.equal(perMillionFromPerTokenString('1.25'), 1250000);
});

test('sentinel and malformed prices are not emitted as prices', () => {
  assert.equal(perMillionFromPerTokenString('-1'), null);
  assert.equal(perMillionFromPerTokenString('1e-7'), null);
  assert.equal(perMillionFromPerTokenString('abc'), null);
  assert.equal(perMillionFromPerTokenString(undefined), null);
});

test('price line mapping skips negative and non-numeric upstream values', () => {
  assert.deepEqual(
    priceLineFromFields({ input: 1.75, output: -2, cache_read: 0 }, MODELS_DEV_PRICE_FIELDS),
    { input: 1.75, cacheRead: 0 },
  );
  assert.equal(priceLineFromFields({}, MODELS_DEV_PRICE_FIELDS), null);
  assert.deepEqual(
    priceLineFromOpenRouter({ prompt: '0.000001', completion: '0.000002', image: '0.1' }),
    { input: 1, output: 2 },
  );
});

test('merge patch merges objects, replaces arrays, and deletes on null', () => {
  const target = {
    pricing: { baseline: { input: 1, output: 2 }, tiers: [{ minContextTokens: 1 }] },
    capabilities: { contextWindow: 10, reasoning: true },
  };
  const merged = applyMergePatch(target, {
    pricing: { baseline: { input: 3 }, tiers: [{ minContextTokens: 2 }] },
    capabilities: { reasoning: null },
  });
  assert.deepEqual(merged, {
    pricing: { baseline: { input: 3, output: 2 }, tiers: [{ minContextTokens: 2 }] },
    capabilities: { contextWindow: 10 },
  });
});

test('catalog patching refuses missing targets and structural edits', async () => {
  const catalog = JSON.parse(await readFile(path.join(ROOT, 'dist', 'models.json'), 'utf8'));
  const model = catalog.models.find((entry) => entry.pricing.baseline && entry.pricing.baseline.input > 0);
  assert.ok(model, 'expected at least one model with a positive input baseline');
  const patch = {
    patchVersion: '1',
    overrides: [{ provider: model.provider, id: model.id, set: { pricing: { baseline: { input: 0 } } } }],
  };
  const result = applyPatchToCatalog(catalog, patch);
  assert.equal(result.applied.length, 1);
  const patched = result.catalog.models.find(
    (entry) => entry.provider === model.provider && entry.id === model.id,
  );
  assert.equal(patched.pricing.baseline.input, 0);
  assert.ok(catalog.models.find(
    (entry) => entry.provider === model.provider && entry.id === model.id,
  ).pricing.baseline.input > 0);

  assert.throws(
    () => applyPatchToCatalog(catalog, {
      patchVersion: '1',
      overrides: [{ provider: 'no-such-provider', id: 'no-such-model', set: {} }],
    }),
    /not found/,
  );
  assert.throws(
    () => applyPatchToCatalog(catalog, {
      patchVersion: '1',
      overrides: [{ provider: model.provider, id: model.id, set: { id: 'renamed' } }],
    }),
    /must not change/,
  );
});

test('schema validator accepts the committed catalog and rejects drift', () => {
  assert.deepEqual(validate(SCHEMA, FULL), []);

  const broken = structuredClone(FULL);
  broken.models[0].kind = 'not-a-kind';
  broken.models[0].pricing.baseline = { input: -1 };
  const errors = validate(SCHEMA, broken);
  assert.ok(errors.some((error) => error.path === '/models/0/kind'));
  assert.ok(errors.some((error) => error.path === '/models/0/pricing/baseline'));
});

test('schema validator accepts the committed lite catalog and rejects lite drift', () => {
  assert.deepEqual(validate(SCHEMA, LITE), []);
  assert.ok(!Object.prototype.hasOwnProperty.call(FULL, 'asOf'));
  assert.ok(!Object.prototype.hasOwnProperty.call(FULL, 'selection'));
  assert.ok(isValidIsoDate(LITE.asOf));
  if (LITE.selection.policy === 'mainstream-or-recent') {
    assert.equal(LITE.selection.cutoffDate, subtractMonthsIsoDate(LITE.asOf, LITE.selection.windowMonths));
  } else {
    assert.equal(LITE.selection.policy, 'top-per-provider');
    assert.equal(LITE.selection.windowMonths, null);
    assert.equal(LITE.selection.cutoffDate, null);
    assert.equal(LITE.selection.topPerProvider, 3);
  }

  const broken = structuredClone(LITE);
  broken.selection.policy = 'something-else';
  const errors = validate(SCHEMA, broken);
  assert.ok(errors.some((error) => error.path === '/selection/policy'));

  const incompleteTop = structuredClone(LITE);
  delete incompleteTop.selection.ranking;
  assert.ok(
    validate(SCHEMA, incompleteTop).some((error) => error.path === '/selection'),
    'schema-only consumers must reject a top-per-provider selection without ranking',
  );

  const legacyWithNullWindow = structuredClone(LITE);
  legacyWithNullWindow.selection.policy = 'mainstream-or-recent';
  legacyWithNullWindow.selection.windowMonths = null;
  legacyWithNullWindow.selection.cutoffDate = null;
  assert.ok(
    validate(SCHEMA, legacyWithNullWindow).some((error) => error.path === '/selection'),
    'schema-only consumers must reject mainstream-or-recent with a null window',
  );
});

test('patch schema accepts the example patch', async () => {
  const patch = JSON.parse(await readFile(path.join(ROOT, 'patches', 'example.patch.json'), 'utf8'));
  assert.deepEqual(validate(PATCH_SCHEMA, patch), []);
});

test('mainstream config ids all exist in the snapshot; a typo fails loudly', () => {
  assert.equal(CONFIG.policy.name, 'top-per-provider');
  assert.equal(CONFIG.policy.topPerProvider, 3);
  assert.equal(CONFIG.policy.windowMonths, null);
  assert.equal(CONFIG.ids.length, CONFIG.providers.length);
  assert.deepEqual(CONFIG.ids, CONFIG.ids.slice().sort());
  assert.deepEqual(findMissingMainstreamProviders(CONFIG, FULL), []);
  const providerIds = new Set(FULL.providers.map((provider) => provider.id));
  for (const id of CONFIG.ids) assert.ok(providerIds.has(id), 'mainstream id missing from providers: ' + id);

  // ownerRequestMapping product aliases must point at real ids too.
  for (const [product, mapped] of Object.entries(CONFIG_RAW.ownerRequestMapping || {})) {
    if (product === 'note' || !Array.isArray(mapped)) continue;
    for (const id of mapped) {
      assert.ok(providerIds.has(id), 'ownerRequestMapping ' + product + ' points at missing provider id ' + id);
    }
  }

  const typoRaw = structuredClone(CONFIG_RAW);
  typoRaw.providers.push({ id: 'openai-typo', vendor: 'Typo', group: 'test', note: 'intentional typo' });
  const typoConfig = parseMainstreamConfig(typoRaw);
  assert.deepEqual(findMissingMainstreamProviders(typoConfig, FULL), ['openai-typo']);
  assert.throws(
    () => buildLiteCatalog(FULL, { asOf: '2026-12-16', config: typoConfig }),
    /missing from catalog: openai-typo/,
  );

  const duplicateRaw = structuredClone(CONFIG_RAW);
  duplicateRaw.providers.push({ ...duplicateRaw.providers[0] });
  assert.throws(() => parseMainstreamConfig(duplicateRaw), /duplicate mainstream provider id/);

  const badTop = structuredClone(CONFIG_RAW);
  badTop.policy.topPerProvider = 0;
  assert.throws(() => parseMainstreamConfig(badTop), /topPerProvider must be a positive integer/);
  const unknownPolicy = structuredClone(CONFIG_RAW);
  unknownPolicy.policy.name = 'everything';
  assert.throws(() => parseMainstreamConfig(unknownPolicy), /unsupported mainstream config policy/);
});

test('lite catalog is a strict subset of full and matches deterministic selection', () => {
  assert.ok(LITE.models.length > 0, 'lite catalog must not be empty');
  assert.ok(LITE.models.length < FULL.models.length, 'lite must be a strict subset of full');
  assert.ok(LITE.providers.length <= FULL.providers.length);
  assert.deepEqual(LITE.selection.mainstreamProviders, CONFIG.ids);
  assert.equal(LITE.selection.windowMonths, null);
  assert.equal(LITE.selection.cutoffDate, null);
  assert.equal(LITE.selection.mainstreamConfig, DEFAULT_CONFIG_PATH);
  assert.equal(LITE.selection.policy, 'top-per-provider');
  assert.equal(LITE.selection.topPerProvider, 3);
  assert.equal(LITE.selection.ranking, 'effectiveDate desc, model id asc');
  assert.ok(LITE.selection.counts, 'top-per-provider must record selection counts');
  assert.equal(LITE.selection.counts.candidates, FULL.models.length);
  assert.equal(LITE.selection.counts.included, LITE.models.length);
  assert.ok(LITE.selection.counts.excludedNoDate > 0);
  assert.equal(LITE.selection.counts.excludedFuture, 0);
  assert.ok(LITE.selection.counts.excludedBeyondTop > 0);
  const ratio = LITE.models.length / FULL.models.length;
  assert.ok(
    LITE.models.length <= FULL.providers.length * CONFIG.policy.topPerProvider,
    'lite cannot exceed topPerProvider per provider; got ' + LITE.models.length + '/' + FULL.providers.length,
  );
  assert.equal(LITE.models.length, LITE.selection.counts.included);
  assert.equal(LITE.selection.counts.candidates, FULL.models.length);
  assert.equal(
    LITE.selection.counts.included +
      LITE.selection.counts.excludedNoDate +
      LITE.selection.counts.excludedFuture +
      LITE.selection.counts.excludedBeyondTop,
    LITE.selection.counts.candidates,
    'selection counts must account for every candidate row',
  );
  assert.ok(ratio > 0, 'lite must not be empty');

  const fullModelIndex = new Map();
  for (const model of FULL.models) fullModelIndex.set(model.provider + '/' + model.id, model);
  const seen = new Set();
  const perProvider = new Map();
  for (const model of LITE.models) {
    const key = model.provider + '/' + model.id;
    assert.ok(!seen.has(key), 'duplicate lite model ' + key);
    seen.add(key);
    assert.ok(fullModelIndex.has(key), 'lite model missing from full: ' + key);
    assert.deepEqual(model, fullModelIndex.get(key), 'lite model differs from full: ' + key);
    perProvider.set(model.provider, (perProvider.get(model.provider) || 0) + 1);
  }
  for (const [provider, count] of perProvider) {
    assert.ok(count <= CONFIG.policy.topPerProvider, provider + ' has ' + count + ' lite models');
  }
  const fullProviderIndex = new Map(FULL.providers.map((provider) => [provider.id, provider]));
  for (const provider of LITE.providers) {
    assert.ok(fullProviderIndex.has(provider.id), 'lite provider missing from full: ' + provider.id);
    assert.deepEqual(provider, fullProviderIndex.get(provider.id));
  }
  assert.deepEqual(LITE.sources, FULL.sources);
  assert.deepEqual(LITE.taxonomy, FULL.taxonomy);
  assert.deepEqual(diffLiteSelection(FULL, LITE, CONFIG), []);

  // Every included row must be the newest N by effective date for its provider.
  const buckets = new Map();
  for (const model of FULL.models) {
    const date = modelFreshnessDate(model);
    if (date === null || date > LITE.asOf) continue;
    const bucket = buckets.get(model.provider) || [];
    bucket.push({ key: model.provider + '/' + model.id, date, id: model.id });
    buckets.set(model.provider, bucket);
  }
  const expectedKeys = new Set();
  for (const bucket of buckets.values()) {
    bucket.sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? 1 : -1));
    for (const row of bucket.slice(0, CONFIG.policy.topPerProvider)) expectedKeys.add(row.key);
  }
  assert.deepEqual(
    LITE.models.map((model) => model.provider + '/' + model.id),
    FULL.models
      .map((model) => model.provider + '/' + model.id)
      .filter((key) => expectedKeys.has(key)),
  );
  const expectedSet = new Set(expectedKeys);
  assert.ok(
    FULL.models.some((model) => !expectedSet.has(model.provider + '/' + model.id)),
    'expected older models outside the top-per-provider selection',
  );
});

test('validator binds lite selection.mainstreamConfig to the loaded config path', async () => {
  const forged = structuredClone(LITE);
  forged.selection.mainstreamConfig = 'bogus/path.json';
  const differences = diffLiteSelection(FULL, forged, CONFIG, DEFAULT_CONFIG_PATH);
  assert.ok(
    differences.some((message) =>
      message.includes('selection.mainstreamConfig differs from the loaded config path ' + DEFAULT_CONFIG_PATH)),
    'diffLiteSelection must reject a forged mainstreamConfig path',
  );

  const workDir = await mkdtemp(path.join(tmpdir(), 'models-json-forged-lite-'));
  try {
    const forgedPath = path.join(workDir, 'models.lite.json');
    await writeFile(forgedPath, JSON.stringify(forged) + '\n', 'utf8');
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const run = promisify(execFile);
    let failure = null;
    try {
      await run(process.execPath, ['scripts/validate.mjs', '--lite', forgedPath], { cwd: ROOT });
    } catch (error) {
      failure = error;
    }
    assert.ok(failure, 'validate.mjs must fail for a forged mainstreamConfig path');
    assert.notEqual(failure.code, 0);
    assert.match(String(failure.stderr), /selection\.mainstreamConfig differs from the loaded config path/);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test('lite date helpers handle boundaries, leap years, and fallbacks', () => {
  assert.equal(isValidIsoDate('2026-12-16'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2023-02-29'), false);
  assert.equal(isValidIsoDate('2026-07'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate(''), false);
  assert.equal(isValidIsoDate(null), false);
  assert.equal(subtractMonthsIsoDate('2026-12-16', 12), '2025-12-16');
  assert.equal(subtractMonthsIsoDate('2024-02-29', 12), '2023-02-28');
  assert.equal(subtractMonthsIsoDate('2025-03-31', 1), '2025-02-28');
  assert.equal(subtractMonthsIsoDate('2026-01-01', 12), '2025-01-01');
  assert.throws(() => subtractMonthsIsoDate('2026-12-16', -1), /non-negative/);

  assert.equal(isWithinWindow('2025-12-16', '2026-12-16', 12), true, 'cutoff date is inclusive');
  assert.equal(isWithinWindow('2025-12-15', '2026-12-16', 12), false, 'day before cutoff is excluded');
  assert.equal(isWithinWindow('2026-12-16', '2026-12-16', 12), true, 'asOf date is inclusive');
  assert.equal(isWithinWindow('2026-12-17', '2026-12-16', 12), false, 'future date is excluded');
  assert.equal(isWithinWindow('2026-07', '2026-12-16', 12), false, 'partial date is not a date');

  assert.equal(
    modelFreshnessDate({ capabilities: { releaseDate: '2026-06-01', lastUpdated: '2020-01-01' } }),
    '2026-06-01',
  );
  assert.equal(
    modelFreshnessDate({ capabilities: { releaseDate: null, lastUpdated: '2026-06-01' } }),
    '2026-06-01',
    'lastUpdated is the fallback when releaseDate is missing',
  );
  assert.equal(
    modelFreshnessDate({ capabilities: { releaseDate: '2026-07', lastUpdated: '2026-06-01' } }),
    '2026-06-01',
    'lastUpdated is the fallback when releaseDate is not a complete date',
  );
  assert.equal(
    modelFreshnessDate({ capabilities: { releaseDate: '2026-07', lastUpdated: '2020-01-01' } }),
    '2020-01-01',
    'a partial releaseDate falls back to lastUpdated (here an old date excluded by the window)',
  );
  assert.equal(modelFreshnessDate({ capabilities: { releaseDate: '2026-07', lastUpdated: null } }), null);
  assert.equal(modelFreshnessDate({ capabilities: {} }), null);
});

test('lite selection applies mainstream OR recent window with fallback and ordered subset', () => {
  const miniConfig = parseMainstreamConfig({
    configVersion: '1',
    policy: { name: 'mainstream-or-recent', windowMonths: 12 },
    providers: [{ id: 'main', vendor: 'Main', group: 'test', note: 'test' }],
  });
  const makeModel = (provider, id, releaseDate, lastUpdated) => ({
    provider,
    id,
    displayName: id,
    family: null,
    kind: 'llm',
    subcategories: ['chat'],
    capabilities: {
      modalities: { input: ['text'], output: ['text'] },
      contextWindow: 1000,
      maxOutput: 100,
      releaseDate,
      lastUpdated,
    },
    pricing: { currency: 'USD', unit: 'per_1m_tokens', baseline: null, tiers: [], source: null },
    sources: ['models.dev'],
  });
  const catalog = {
    schemaVersion: '1',
    sources: [{ id: 'models.dev', url: 'u', status: 'available', sha256: 'a'.repeat(64), bytes: 1 }],
    taxonomy: { kinds: [], deferredPolicy: 'x' },
    providers: [
      { id: 'main', name: 'Main' },
      { id: 'other', name: 'Other' },
      { id: 'unused', name: 'Unused' },
    ],
    models: [
      makeModel('main', 'main-no-date', null, null),
      makeModel('main', 'main-old', '2020-01-01', '2020-01-01'),
      makeModel('other', 'other-cutoff', '2025-12-16', '2025-12-16'),
      makeModel('other', 'other-before-cutoff', '2025-12-15', '2025-12-15'),
      makeModel('other', 'other-recent', '2026-12-16', '2025-12-15'),
      makeModel('other', 'other-future', '2026-12-17', '2026-12-17'),
      makeModel('other', 'other-fallback', null, '2026-06-01'),
      makeModel('other', 'other-partial', '2026-07', '2026-07'),
    ],
  };
  const lite = buildLiteCatalog(catalog, { asOf: '2026-12-16', config: miniConfig });
  assert.equal(lite.asOf, '2026-12-16');
  assert.equal(lite.selection.cutoffDate, '2025-12-16');
  assert.deepEqual(lite.selection.mainstreamProviders, ['main']);
  assert.deepEqual(
    lite.models.map((model) => model.id),
    ['main-no-date', 'main-old', 'other-cutoff', 'other-recent', 'other-fallback'],
  );
  assert.deepEqual(lite.providers.map((provider) => provider.id), ['main', 'other']);
  assert.equal(diffLiteSelection(catalog, lite, miniConfig).length, 0);
  assert.throws(() => buildLiteCatalog(catalog, { asOf: '2026-02-30', config: miniConfig }), /asOf/);
});

test('top-per-provider lite ranks newest dated rows and counts every exclusion', () => {
  const topConfig = parseMainstreamConfig({
    configVersion: '1',
    policy: { name: 'top-per-provider', topPerProvider: 2 },
    providers: [{ id: 'main', vendor: 'Main', group: 'test', note: 'test' }],
  });
  const make = (provider, id, releaseDate, lastUpdated = null) => ({
    provider,
    id,
    displayName: id,
    family: null,
    kind: 'llm',
    subcategories: ['chat'],
    capabilities: { modalities: { input: ['text'], output: ['text'] }, releaseDate, lastUpdated },
    pricing: { currency: 'USD', unit: 'per_1m_tokens', baseline: null, tiers: [], source: null },
    sources: ['models.dev'],
  });
  const catalog = {
    schemaVersion: '1',
    sources: [{ id: 'models.dev', url: 'u', status: 'available', sha256: 'a'.repeat(64), bytes: 1 }],
    taxonomy: { kinds: [], deferredPolicy: 'x' },
    providers: [
      { id: 'main', name: 'Main' },
      { id: 'other', name: 'Other' },
    ],
    models: [
      make('main', 'm-new', '2026-12-01'),
      make('main', 'm-old', '2024-01-01'),
      make('main', 'm-mid', '2026-06-01'),
      make('main', 'm-undated', null, null),
      make('other', 'o-new', '2026-11-01'),
      make('other', 'o-future', '2026-12-20'),
      make('other', 'o-fallback', null, '2026-05-01'),
    ],
  };
  const lite = buildLiteCatalog(catalog, { asOf: '2026-12-17', config: topConfig });
  assert.deepEqual(
    lite.models.map((model) => model.id),
    ['m-new', 'm-mid', 'o-new', 'o-fallback'],
  );
  assert.deepEqual(lite.selection.counts, {
    candidates: 7,
    included: 4,
    excludedNoDate: 1,
    excludedFuture: 1,
    excludedBeyondTop: 1,
  });
  assert.equal(lite.selection.policy, 'top-per-provider');
  assert.equal(lite.selection.topPerProvider, 2);
  assert.equal(lite.selection.windowMonths, null);
  assert.equal(lite.selection.cutoffDate, null);
});

test('CSV column contract and committed CSV files round-trip', () => {
  assert.equal(COLUMN_NAMES.length, COLUMNS.length);
  assert.equal(new Set(COLUMN_NAMES).size, COLUMN_NAMES.length, 'column names must be unique');
  assert.deepEqual(COLUMNS_SIDECAR, buildColumnsSidecar());
  assert.equal(serializeColumnsSidecar(), JSON.stringify(buildColumnsSidecar(), null, 2) + '\n');

  for (const [label, csvText, catalog] of [
    ['models.csv', FULL_CSV, FULL],
    ['models.lite.csv', LITE_CSV, LITE],
  ]) {
    const parsed = parseCsv(csvText);
    assert.deepEqual(parsed[0], COLUMN_NAMES, label + ' header must match the documented order');
    assert.equal(parsed.length - 1, catalog.models.length, label + ' row count must equal model count');
    assert.equal(encodeCsv(parsed), csvText, label + ' must be canonical RFC 4180 (CRLF, minimal quoting)');
    assert.ok(csvText.includes('\r\n'), label + ' must use CRLF record separators');
    const validation = validateCsvText(csvText, catalog);
    assert.deepEqual(validation.errors, [], label + ' validation errors');
    assert.equal(validation.rowCount, catalog.models.length);
    for (let index = 0; index < catalog.models.length; index += 1) {
      assert.deepEqual(parsed[index + 1], flattenModelRow(catalog.models[index]), label + ' row ' + (index + 2));
    }
  }
  assert.ok(LITE_CSV.split('\r\n').length < FULL_CSV.split('\r\n').length, 'lite CSV should be smaller than full CSV');

  // Mutating a cell must fail validation.
  const brokenModel = structuredClone(FULL);
  brokenModel.models[0].displayName = 'tampered';
  const broken = validateCsvText(FULL_CSV, brokenModel);
  assert.ok(broken.errors.length > 0);
});

test('CSV encoder/parser are RFC 4180 correct for quotes, commas, newlines', () => {
  const model = structuredClone(FULL.models[0]);
  model.displayName = 'Comma, "Quoted" and\nnewline';
  model.id = 'id,with,"chars"\r\nend';
  model.capabilities.supportedParameters = ['a,b', 'quote "x"', 'line\nbreak'];
  const csvText = serializeCsvForCatalog({ models: [model] });
  const rows = parseCsv(csvText);
  assert.equal(rows.length, 2);
  assert.equal(rows[1][COLUMN_NAMES.indexOf('displayName')], model.displayName);
  assert.equal(rows[1][COLUMN_NAMES.indexOf('id')], model.id);
  assert.deepEqual(JSON.parse(rows[1][COLUMN_NAMES.indexOf('capabilities.supportedParameters')]), [
    'a,b',
    'quote "x"',
    'line\nbreak',
  ]);
  assert.equal(encodeCsv(rows), csvText, 'encode(parse(text)) round-trips byte-for-byte');
  assert.equal(validateCsvText(csvText, { models: [model] }).errors.length, 0);

  const simple = encodeCsv([['a', 'b,c', 'd"e', 'f\ng']]);
  assert.equal(simple, 'a,"b,c","d""e","f\ng"\r\n');
  assert.deepEqual(parseCsv(simple), [['a', 'b,c', 'd"e', 'f\ng']]);

  assert.throws(() => parseCsv('"unterminated'), /unterminated/);
  assert.throws(() => parseCsv('ab"cd'), /unescaped quote/);
  assert.throws(() => parseCsv('"ab"cd'), /after closing quote/);
  assert.throws(() => parseCsv('a,"b""'), /unterminated/);
});

test('build is deterministic for a fixed asOf and full JSON is asOf-independent', async () => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'models-json-test-'));
  try {
    const modelsDevFile = path.join(workDir, 'models.dev.json');
    const openRouterFile = path.join(workDir, 'openrouter.json');
    const modelsDev = {
      openai: {
        name: 'OpenAI',
        api: 'https://example.test/openai',
        doc: 'https://example.test/docs',
        npm: '@ai-sdk/openai',
        env: ['OPENAI_API_KEY'],
        models: {
          'old-model': {
            name: 'Old Model',
            family: 'old',
            type: 'chat',
            modalities: { input: ['text'], output: ['text'] },
            limit: { context: 1000, output: 100 },
            cost: { input: 1, output: 2 },
            reasoning: false,
            tool_call: true,
            structured_output: false,
            attachment: false,
            temperature: true,
            open_weights: false,
            knowledge: '2024-01',
            release_date: '2020-01-01',
            last_updated: '2020-01-01',
          },
        },
      },
      other: {
        name: 'Other Vendor',
        models: {
          'recent-model': {
            name: 'Recent Model',
            type: 'chat',
            modalities: { input: ['text'], output: ['text'] },
            limit: { context: 2000, output: 200 },
            cost: { input: 0.5, output: 1.5 },
            release_date: '2026-06-01',
            last_updated: '2026-06-01',
          },
          'old-other-model': {
            name: 'Old Other Model',
            type: 'chat',
            modalities: { input: ['text'], output: ['text'] },
            limit: { context: 2000, output: 200 },
            cost: { input: 0.5, output: 1.5 },
            release_date: '2024-01-01',
            last_updated: '2024-01-01',
          },
        },
      },
      openrouter: { name: 'OpenRouter', models: {} },
    };
    await writeFile(modelsDevFile, JSON.stringify(modelsDev), 'utf8');
    await writeFile(openRouterFile, '[]', 'utf8');

    const syntheticConfig = parseMainstreamConfig({
      configVersion: '1',
      policy: { name: 'mainstream-or-recent', windowMonths: 12 },
      providers: [{ id: 'openai', vendor: 'OpenAI', group: 'frontier-lab', note: 'synthetic test' }],
    });
    const { catalog } = await buildCatalog({ modelsDevFile, openRouterFile });
    const first = renderArtifacts(catalog, { asOf: '2026-12-16', mainstreamConfig: syntheticConfig, configPath: DEFAULT_CONFIG_PATH });
    const second = renderArtifacts(catalog, { asOf: '2026-12-16', mainstreamConfig: syntheticConfig, configPath: DEFAULT_CONFIG_PATH });
    for (const key of Object.keys(first.artifacts)) {
      assert.equal(second.artifacts[key], first.artifacts[key], 'artifact ' + key + ' must be deterministic');
    }
    assert.equal(first.artifacts.full, JSON.stringify(catalog, null, 2) + '\n');
    assert.ok(!first.artifacts.full.includes('"asOf"'), 'full JSON must not include lite asOf metadata');

    const lite = JSON.parse(first.artifacts.lite);
    assert.equal(lite.asOf, '2026-12-16');
    assert.equal(lite.selection.cutoffDate, '2025-12-16');
    assert.deepEqual(
      lite.models.map((model) => model.provider + '/' + model.id),
      ['openai/old-model', 'other/recent-model'],
    );
    assert.deepEqual(validate(SCHEMA, catalog), []);
    assert.deepEqual(validate(SCHEMA, lite), []);
    assert.equal(validateCsvText(first.artifacts.csv, catalog).errors.length, 0);
    assert.equal(validateCsvText(first.artifacts.liteCsv, lite).errors.length, 0);

    const nextDay = renderArtifacts(catalog, { asOf: '2026-12-17', mainstreamConfig: syntheticConfig, configPath: DEFAULT_CONFIG_PATH });
    assert.equal(nextDay.artifacts.full, first.artifacts.full, 'full JSON must not change with asOf');
    assert.notEqual(nextDay.artifacts.lite, first.artifacts.lite, 'lite JSON is anchored to asOf');
    assert.throws(
      () => renderArtifacts(catalog, { asOf: '2026-02-30', mainstreamConfig: syntheticConfig }),
      /asOf/,
    );
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test('committed full JSON matches canonical serialization and model field order', () => {
  const reparsed = JSON.parse(PREBUILT_CATALOG);
  assert.equal(JSON.stringify(reparsed, null, 2) + '\n', PREBUILT_CATALOG);
  assert.equal(FULL.schemaVersion, '1');
  for (const key of ['provider', 'id', 'displayName', 'family', 'kind', 'subcategories', 'capabilities', 'pricing', 'sources']) {
    assert.ok(Object.prototype.hasOwnProperty.call(FULL.models[0], key), 'model field present: ' + key);
  }
});

test('CalVer release tag scheme uses asOf date and increments same-day suffix', () => {
  assert.equal(baseReleaseTag('2026-12-16'), 'v2026.12.16');
  assert.equal(nextReleaseTag('2026-12-16', []), 'v2026.12.16');
  assert.equal(nextReleaseTag('2026-12-16', ['v2026.12.15', 'v2026.12.16']), 'v2026.12.16.1');
  assert.equal(nextReleaseTag('2026-12-16', ['v2026.12.16', 'v2026.12.16.1']), 'v2026.12.16.2');
  assert.equal(nextReleaseTag('2026-12-16', ['v2026.12.16.1', 'v2026.12.16.3']), 'v2026.12.16.4');
  assert.equal(nextReleaseTag('2026-12-16', ['v2026.12.160', 'v2026.12.16.0']), 'v2026.12.16');
  assert.equal(nextReleaseTag('2026-12-16', ['v2026.12.16.01']), 'v2026.12.16');
  assert.throws(() => baseReleaseTag('2026-02-30'), /YYYY-MM-DD/);
  assert.deepEqual(parseTagList('v1 v2, v3\nv4'), ['v1', 'v2', 'v3', 'v4']);
  assert.deepEqual(parseTagList(''), []);
});

test('release-tag CLI accepts an empty --tags list (first release, no tags yet)', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const { stdout } = await run(
    process.execPath,
    ['scripts/release-tag.mjs', '--date', '2026-12-16', '--tags', ''],
    { cwd: ROOT },
  );
  assert.equal(stdout.trim(), 'v2026.12.16');
});

test('deterministic ZIP helper stores, deflates, verifies CRCs and rejects traversal', () => {
  assert.equal(crc32(Buffer.from('hello')), 907060870);
  const entries = [
    { name: 'a/vector.svg', data: '<svg></svg>', compress: true },
    { name: 'b/512.webp', data: Buffer.from([0x52, 0x49, 0x46, 0x46]) },
  ];
  const first = buildZip(entries, { date: '2026-12-29' });
  const second = buildZip(entries, { date: '2026-12-29' });
  assert.deepEqual(first, second);
  const parsed = readZipEntries(first);
  assert.deepEqual(parsed.map((entry) => entry.name), ['a/vector.svg', 'b/512.webp']);
  assert.equal(parsed[0].method, 8);
  assert.equal(parsed[0].data.toString('utf8'), '<svg></svg>');
  assert.equal(parsed[1].method, 0);
  assert.throws(() => buildZip([{ name: '../escape', data: 'x' }]), /unsafe entry name/);
  assert.throws(() => buildZip([{ name: '/abs', data: 'x' }]), /unsafe entry name/);
});

test('committed static icon packs cover every creator and agent mark with transparent SVG and 512 WebP', async () => {
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'site-v2', 'public', 'icons', 'manifest.json'), 'utf8'));
  const packManifest = JSON.parse(
    await readFile(path.join(ROOT, 'site-v2', 'public', 'icons', 'packs', 'manifest.json'), 'utf8'),
  );
  const names = manifest.icons.map((icon) => icon.iconName);
  assert.ok(names.length >= 41);
  assert.deepEqual(packManifest.packs.map((pack) => pack.id), ['svg', 'webp']);
  for (const pack of packManifest.packs) {
    const bytes = await readFile(path.join(ROOT, 'site-v2', 'public', pack.file.replace(/^\//, '')));
    assert.equal(bytes.length, pack.bytes);
    assert.equal(await sha256Bytes(bytes), pack.sha256);
    assert.ok(bytes.length < 2 * 1024 * 1024, pack.id + ' pack exceeds 2 MB');
    const entries = readZipEntries(bytes);
    assert.equal(entries.length, names.length + 3);
    const suffix = pack.id === 'svg' ? '/vector.svg' : '/512.webp';
    for (const name of names) {
      const entry = entries.find((candidate) => candidate.name === name + suffix);
      assert.ok(entry, pack.id + ' pack missing ' + name + suffix);
    }
    for (const name of ['LICENSE-lobe-icons', 'NOTICE', 'manifest.json']) {
      assert.ok(entries.some((entry) => entry.name === name), pack.id + ' pack missing ' + name);
    }
    const internal = JSON.parse(entries.find((entry) => entry.name === 'manifest.json').data.toString('utf8'));
    assert.equal(internal.pack, 'icons-' + pack.id);
    assert.equal(internal.background, 'transparent');
    assert.equal(internal.format, pack.format);
    if (pack.id === 'webp') assert.equal(internal.size, 512);
  }
});

test('checksums are deterministic sha256sum-format lines', async () => {
  assert.equal(await sha256Bytes(Buffer.from('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    formatChecksumLine('a.txt', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  a.txt',
  );
  const workDir = await mkdtemp(path.join(tmpdir(), 'models-json-sums-'));
  try {
    const b = path.join(workDir, 'b.txt');
    const a = path.join(workDir, 'a.txt');
    await writeFile(b, 'abc', 'utf8');
    await writeFile(a, 'abc', 'utf8');
    const text = await buildChecksumText([b, a]);
    assert.equal(
      text,
      formatChecksumLine('a.txt', await sha256Bytes(Buffer.from('abc'))) + '\n' +
      formatChecksumLine('b.txt', await sha256Bytes(Buffer.from('abc'))) + '\n',
    );
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test('release notes include counts, source revisions, and asset digests', () => {
  const notes = buildReleaseNotes({
    catalog: FULL,
    lite: LITE,
    agents: {
      counts: { total: 48, missingLogo: 21, coverage: '27/48' },
      logoCoverage: { missing: [{ id: 'auggie' }] },
      changesSincePrevious: { added: [], removed: [] },
    },
    agentsLite: { counts: { total: 16, coverage: '14/16' } },
    tag: 'v2026.12.16',
    assets: [
      { name: 'models.json', bytes: 123, sha256: 'a'.repeat(64) },
      { name: 'models.lite.json', bytes: 45, sha256: 'b'.repeat(64) },
      { name: 'models-json-icons-svg.zip', bytes: 78, sha256: 'c'.repeat(64) },
      { name: 'models-json-icons-webp.zip', bytes: 90, sha256: 'd'.repeat(64) },
    ],
  });
  assert.ok(notes.startsWith('# models-json v2026.12.16\n'));
  assert.ok(notes.includes('| Full (`models.json`) | ' + FULL.providers.length + ' | ' + FULL.models.length + ' |'));
  assert.ok(notes.includes('| Lite (`models.lite.json`) | ' + LITE.providers.length + ' | ' + LITE.models.length + ' |'));
  assert.ok(notes.includes('Lite selection: policy `top-per-provider`, asOf `' + LITE.asOf + '`'));
  for (const source of FULL.sources) {
    assert.ok(notes.includes(source.id));
    if (source.sha256) assert.ok(notes.includes(source.sha256));
  }
  assert.ok(notes.includes('`' + 'a'.repeat(64) + '`'));
  assert.ok(notes.includes('models.lite.json'));
  assert.ok(notes.includes('models-json-icons-svg.zip'));
  assert.ok(notes.includes('models-json-icons-webp.zip'));
  assert.ok(notes.includes('logo coverage **27/48**'));
  assert.ok(notes.includes('agents.lite.json'));
});

const TIER_RAW = FULL.models.find((model) => model.provider === 'alibaba' && model.id === 'qwen3.7-flash');
const INHERIT_RAW = normalizeModelConfig({
  id: 'inherit-tier',
  provider: 'custom',
  input: 6,
  output: 22.5,
  cacheRead: 0.3,
  cacheWrite: 3.75,
  tiers: [{ minContextTokens: 32_000, input: 8 }],
}, { custom: true }).model;
const NO_CACHE_RAW = FULL.models.find((model) => model.provider === 'alibaba' && model.id === 'qwen-mt-flash');
const UNPRICED_RAW = FULL.models.find((model) => model.pricing?.baseline === null);
const TIER_MODEL = normalizeModelConfig(TIER_RAW, { custom: false }).model;
const INHERIT_MODEL = INHERIT_RAW;
const NO_CACHE_MODEL = normalizeModelConfig(NO_CACHE_RAW, { custom: false }).model;
const UNPRICED_MODEL = normalizeModelConfig(UNPRICED_RAW, { custom: false }).model;

test('attachment formula: mixed input, input/output cost, and per-1M equivalent', () => {
  const deepseek = calcTurnCost({
    hit: 0.02,
    miss: 1,
    out: 4,
    contextK: 1000,
    hitRatePct: 98,
    outPerTurnK: 4,
  });
  assertClose(deepseek.mixedInputPricePer1M, 0.0396);
  assertClose(deepseek.inputCost, 0.0396);
  assertClose(deepseek.outputCost, 0.016);
  assertClose(deepseek.totalCost, 0.0556);
  assertClose(deepseek.per1mEquivalent, 0.0556);

  const peak = calcTurnCost({
    hit: 0.04,
    miss: 2,
    out: 8,
    contextK: 1000,
    hitRatePct: 98,
    outPerTurnK: 4,
  });
  assertClose(peak.mixedInputPricePer1M, 0.0792);
  assertClose(peak.outputCost, 0.032);
  assertClose(peak.totalCost, 0.1112);

  // calcMetrics' per-1M branch: contextK > 0, otherwise the mixed price.
  assertClose(calcTurnCost({ hit: 0.02, miss: 1, out: 4, contextK: 0, hitRatePct: 98, outPerTurnK: 4 }).per1mEquivalent, 0.0396);
  // Hit rate is clamped to 0..100.
  assertClose(calcTurnCost({ hit: 0, miss: 1, out: 0, contextK: 10, hitRatePct: -5, outPerTurnK: 0 }).mixedInputPricePer1M, 1);
  assertClose(calcTurnCost({ hit: 0, miss: 1, out: 0, contextK: 10, hitRatePct: 150, outPerTurnK: 0 }).mixedInputPricePer1M, 0);
});

test('attachment long-context multiplier uses a strict > threshold and scales both hit and miss', () => {
  const normalized = normalizeModelConfig({
    id: 'gpt-luna',
    provider: 'paper',
    displayName: 'GPT Luna',
    currency: 'USD',
    hitPrice: 0.01,
    missPrice: 0.1,
    outPrice: 0.5,
    maxContext: 1000,
    useLongCtx: true,
    longThreshold: 272,
    longInMul: 2,
    longOutMul: 1.5,
  }, { custom: true });
  assert.deepEqual(normalized.errors, []);
  const model = normalized.model;
  assert.equal(model.cacheRead, 0.01);
  assert.equal(model.maxContextTokens, 1_000_000);
  assert.equal(model.multiplier.thresholdTokens, 272_000);

  const below = calcModelCost(model, {
    contextK: 272,
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'USD',
  });
  assert.equal(below.prices.appliedTier, null);
  assertClose(below.metrics.totalCost, 0.0052096);

  const above = calcModelCost(model, {
    contextK: 272.001,
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'USD',
  });
  assert.equal(above.prices.appliedTier.kind, 'multiplier');
  assertClose(above.money.hit, 0.02);
  assertClose(above.money.miss, 0.2);
  assertClose(above.money.out, 0.75);
  assertClose(above.metrics.inputCost, 0.272001 * 0.0236);
  assertClose(above.metrics.totalCost, 0.272001 * 0.0236 + 0.003);

  const max = calcModelCost(model, {
    contextK: 1000,
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'USD',
  });
  assertClose(max.metrics.totalCost, 0.0266);

  const cny = calcModelCost(model, {
    contextK: 1000,
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'CNY',
    fxRate: 7.2,
  });
  assertClose(cny.money.miss, 0.2 * 7.2);
  assertClose(cny.metrics.totalCost, 0.0266 * 7.2);
});

test('fractional long-context thresholds preserve the attachment strict-> boundary', () => {
  const normalized = normalizeModelConfig({
    id: 'fractional-threshold',
    provider: 'paper',
    currency: 'USD',
    hitPrice: 0.5,
    missPrice: 1,
    outPrice: 2,
    maxContext: 1000,
    useLongCtx: true,
    longThreshold: 272.0004,
    longInMul: 2,
    longOutMul: 1.5,
  }, { custom: true });
  assert.deepEqual(normalized.errors, []);
  const model = normalized.model;
  assertClose(model.multiplier.thresholdTokens, 272_000.4);

  // 272.0002 K is still below the fractional threshold: no multiplier.
  const below = effectivePrices(model, 272.0002, 'multiplier');
  assert.equal(below.appliedTier, null);
  assertClose(below.miss, 1);
  assertClose(below.hit, 0.5);
  assertClose(below.out, 2);

  const above = effectivePrices(model, 272.0005, 'multiplier');
  assert.equal(above.appliedTier.kind, 'multiplier');
  assertClose(above.miss, 2);
  assertClose(above.hit, 1);
  assertClose(above.out, 3);

  const exported = customModelToExport(model);
  const roundTrip = normalizeModelConfig(exported, { custom: true }).model;
  assertClose(roundTrip.multiplier.thresholdTokens, 272_000.4);
});

test('custom multipliers clamp to >= 1 and fx clamps to >= 0.0001 like the attachment', () => {
  for (const value of [0.5, 0, -2, 0.0001, 'nope']) {
    assert.equal(clampMultiplier(value), 1, 'clampMultiplier(' + value + ')');
  }
  assert.equal(clampMultiplier(1), 1);
  assert.equal(clampMultiplier(2.5), 2.5);

  const normalized = normalizeModelConfig({
    id: 'clamped',
    provider: 'paper',
    input: 1,
    output: 2,
    cacheRead: 0.5,
    longThreshold: 128.5,
    useLongCtx: true,
    longInMul: 0.25,
    longOutMul: 0.0001,
  }, { custom: true }).model;
  assert.equal(normalized.multiplier.inputMultiplier, 1);
  assert.equal(normalized.multiplier.outputMultiplier, 1);
  assertClose(normalized.multiplier.thresholdTokens, 128_500);

  assert.equal(normalizeFxRate(0.00001), 0.0001);
  assert.equal(normalizeFxRate(0.0001), 0.0001);
  assert.equal(normalizeFxRate(0), 7.2);
  assert.equal(normalizeFxRate(-1), 0.0001);
  assert.equal(normalizeFxRate('nope'), 7.2);
  assert.equal(toDisplayCurrency(1, 'USD', 'CNY', 0.00001), 0.0001);
  assert.equal(toDisplayCurrency(1, 'USD', 'CNY', 0), 7.2);
  assert.equal(toDisplayCurrency(1, 'USD', 'CNY', -1), 0.0001);

  const cost = calcModelCost(normalized, {
    contextK: 200,
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'CNY',
    fxRate: 0.00001,
  });
  assert.equal(cost.fxRate, 0.0001);
});

test('context display treats zero/unknown as Unknown', () => {
  assert.equal(formatContext(0), 'Unknown');
  assert.equal(formatContext(null), 'Unknown');
  assert.equal(formatContext(undefined), 'Unknown');
  assert.equal(formatContext(128_000), '128K tokens');
});

test('USD/CNY display conversion matches the attachment', () => {
  assert.equal(toDisplayCurrency(1, 'USD', 'CNY', 7.2), 7.2);
  assert.equal(toDisplayCurrency(7.2, 'CNY', 'USD', 7.2), 1);
  assert.equal(toDisplayCurrency(1, 'USD', 'USD', 7.2), 1);
  assert.equal(toDisplayCurrency(1, 'USD', 'CNY', 0), 7.2, 'invalid fx falls back to 7.2');
  assert.equal(toDisplayCurrency(1, 'USD', 'CNY', 0.00001), 0.0001, 'tiny fx clamps to the attachment floor');
  assert.equal(toDisplayCurrency(1, 'USD', 'CNY', -1), 0.0001, 'negative fx clamps to the attachment floor');
  assert.equal(toDisplayCurrency(1, 'EUR', 'USD', 7.2), 1, 'unknown currencies pass through');
});

test('catalog context tiers apply at >= minContextTokens and blank fields fall back to baseline', () => {
  const base = effectivePrices(TIER_MODEL, 31.999, 'tiers');
  assert.equal(base.miss, 0.03);
  assert.equal(base.hit, 0.006);
  assert.equal(base.out, 0.13);

  const first = effectivePrices(TIER_MODEL, 32, 'tiers');
  assert.equal(first.miss, 0.1);
  assert.equal(first.hit, 0.02);
  assert.equal(first.out, 0.4);
  assert.equal(first.appliedTier.minContextTokens, 32_000);

  const second = effectivePrices(TIER_MODEL, 128, 'tiers');
  assert.equal(second.miss, 0.1);
  assert.equal(second.hit, 0.02);
  assert.equal(second.out, 0.4);

  const third = effectivePrices(TIER_MODEL, 256, 'tiers');
  assert.equal(third.miss, 0.2);
  assert.equal(third.hit, 0.04);
  assert.equal(third.out, 0.8);
  assert.equal(effectivePrices(TIER_MODEL, 1000, 'auto').miss, 0.2);

  const inherited = resolveTierLines(INHERIT_MODEL);
  assert.equal(inherited.length, 1);
  assert.equal(inherited[0].line.input, 8);
  assert.equal(inherited[0].line.output, 22.5);
  assert.equal(inherited[0].line.cacheRead, 0.3, 'cacheRead inherits from baseline');
  assert.equal(inherited[0].line.cacheWrite, 3.75, 'cacheWrite inherits from baseline');
  assert.equal(inherited[0].explicit.cacheRead, null);

  // Multi-tier custom config: a blank field in tier 2 must use the baseline,
  // not the value set by tier 1.
  const multiTier = normalizeModelConfig({
    id: 'multi-tier-baseline',
    provider: 'custom',
    input: 1,
    output: 2,
    cacheRead: 0.1,
    cacheWrite: 0.2,
    tiers: [
      { minContextTokens: 32_000, input: 2 },
      { minContextTokens: 128_000, output: 4 },
    ],
  }, { custom: true }).model;
  const multiLines = resolveTierLines(multiTier);
  assert.equal(multiLines[0].line.input, 2);
  assert.equal(multiLines[0].line.output, 2);
  assert.equal(multiLines[0].line.cacheRead, 0.1);
  assert.equal(multiLines[1].line.input, 1, 'tier 2 blank input falls back to baseline, not tier 1');
  assert.equal(multiLines[1].line.output, 4);
  assert.equal(multiLines[1].line.cacheRead, 0.1);
  assert.equal(multiLines[1].line.cacheWrite, 0.2);
  assert.equal(effectivePrices(multiTier, 128, 'tiers').miss, 1);
  assert.equal(effectivePrices(multiTier, 128, 'tiers').out, 4);

  const rows = tierBoundaryRows(TIER_MODEL, {
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'USD',
    mode: 'tiers',
  });
  const firstRow = rows.find((row) => row.contextK === 32);
  assert.ok(firstRow);
  assert.equal(firstRow.prices.miss, 0.1);
  assertClose(firstRow.metrics.totalCost, 0.0022912);
});

test('missing and unpriced models degrade with explicit warnings', () => {
  const noCache = effectivePrices(NO_CACHE_MODEL, 10, 'auto');
  assert.equal(noCache.hit, 0.16, 'missing cacheRead falls back to uncached input');
  assert.equal(noCache.miss, 0.16);
  assert.equal(noCache.out, 0.49);
  assert.ok(noCache.warnings.includes('cache-missing'));

  const unpriced = calcModelCost(UNPRICED_MODEL, {
    contextK: 10,
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'USD',
  });
  assert.equal(UNPRICED_MODEL.input, null);
  assert.equal(unpriced.metrics.totalCost, 0);
  assert.ok(unpriced.warnings.includes('input-missing'));
  assert.ok(unpriced.warnings.includes('output-missing'));
  assert.ok(unpriced.warnings.includes('cache-missing'));

  const empty = normalizeImport({ nope: true });
  assert.equal(empty.models.length, 0);
  assert.ok(empty.errors.length > 0);
});

test('catalog, single-model, custom-set and attachment configs import and round-trip', () => {
  const single = normalizeImport(TIER_RAW);
  assert.equal(single.models.length, 1);
  assert.equal(single.models[0].key, 'alibaba/qwen3.7-flash');
  assert.equal(single.models[0].tiers.length, 2);

  const catalog = normalizeImport({ models: [TIER_RAW, NO_CACHE_RAW] });
  assert.equal(catalog.models.length, 2);
  assert.equal(catalog.models[0].input, 0.03);

  const exported = customModelToExport(TIER_MODEL);
  const roundTrip = normalizeModelConfig(exported, { custom: true });
  assert.equal(roundTrip.model.input, TIER_MODEL.input);
  assert.equal(roundTrip.model.output, TIER_MODEL.output);
  assert.equal(roundTrip.model.tiers.length, 2);
  assert.equal(roundTrip.model.tiers[1].minContextTokens, 256_000);
  assert.equal(roundTrip.model.sourceLabel, TIER_MODEL.sourceLabel);

  const attachment = normalizeImport({
    id: 'paper-curve',
    name: 'Paper curve',
    currency: 'CNY',
    hitPrice: 0.02,
    missPrice: 1,
    outPrice: 4,
    maxContext: 1000,
    useLongCtx: true,
    longThreshold: 272,
    longInMul: 2,
    longOutMul: 1.5,
  });
  assert.equal(attachment.models.length, 1);
  assert.equal(attachment.models[0].currency, 'CNY');
  assert.equal(attachment.models[0].input, 1);
  assert.equal(attachment.models[0].cacheRead, 0.02);
  assert.equal(attachment.models[0].multiplier.thresholdTokens, 272_000);
});

test('search index carries one compact row per model and search filters/ranks', () => {
  const index = buildSearchIndex(FULL);
  assertSearchIndexCoverage(FULL, index);
  assert.equal(index.source, 'dist/models.json');

  const gpt = index.models.find((model) => model.provider === 'openai' && model.id === 'gpt-4.1');
  assert.ok(gpt);
  assert.deepEqual(gpt.pricing, {
    currency: 'USD',
    input: 2,
    output: 8,
    cacheRead: 0.5,
    cacheWrite: null,
    tierCount: 0,
  });
  assert.equal(gpt.contextWindow, 1_047_576);

  const claude = searchModels(index.models, { q: 'claude', limit: 5 });
  assert.ok(claude.total > 0);
  assert.equal(claude.results.length, 5);
  for (const model of claude.results) {
    const haystack = [model.displayName, model.id, model.provider, model.family].join(' ').toLowerCase();
    assert.ok(haystack.includes('claude'), model.provider + '/' + model.id);
  }

  const openaiCount = FULL.models.filter((model) => model.provider === 'openai').length;
  assert.equal(searchModels(index.models, { provider: 'openai', limit: 0 }).total, openaiCount);
  const llmCount = FULL.models.filter((model) => model.kind === 'llm').length;
  assert.equal(searchModels(index.models, { kind: 'llm', limit: 0 }).total, llmCount);

  const both = searchModels(index.models, { q: 'claude opus', limit: 10 });
  assert.ok(both.total > 0);
  for (const model of both.results) {
    const haystack = [model.displayName, model.id, model.provider, model.family].join(' ').toLowerCase();
    assert.ok(haystack.includes('claude') && haystack.includes('opus'));
  }

  const fixture = [
    { provider: 'p', id: 'x', displayName: 'Claude', kind: 'llm', family: null, contextWindow: 1, releaseDate: null, pricing: null },
    { provider: 'p', id: 'claude-sonnet', displayName: 'Claude Sonnet', kind: 'llm', family: null, contextWindow: 1, releaseDate: null, pricing: null },
    { provider: 'p', id: 'other', displayName: 'Other', kind: 'llm', family: 'claude', contextWindow: 1, releaseDate: null, pricing: null },
  ];
  assert.equal(searchModels(fixture, { q: 'claude' }).results[0].displayName, 'Claude');
  assert.equal(searchModels(fixture, { q: 'claude sonnet' }).total, 1);
  assert.equal(searchModels(fixture, { q: 'claude', kind: 'image' }).total, 0);
});

test('search index and site data counts follow a catalog grown by +N models', () => {
  // Regression for issue #17: the daily rebuild changes the catalog size, so
  // every count assertion must derive from the catalog instead of a snapshot
  // constant. This uses the committed catalog plus 16 in-memory models and
  // never touches the network.
  const addedModels = 16;
  const prototype = FULL.models[0];
  const grown = {
    ...FULL,
    models: [
      ...FULL.models,
      ...Array.from({ length: addedModels }, (_, index) => ({
        ...prototype,
        id: 'zz-synthetic-regression-' + index,
        displayName: 'Synthetic regression model ' + index,
      })),
    ],
  };

  const index = buildSearchIndex(grown);
  assertSearchIndexCoverage(grown, index);
  assert.equal(index.models.length, FULL.models.length + addedModels);

  const grownData = buildSiteData(grown, LITE);
  assert.equal(grownData.meta.counts.models, grown.models.length);
  assert.equal(grownData.searchIndex.count, grown.models.length);
  let shardModels = 0;
  for (const chunkText of grownData.chunkTexts.values()) {
    shardModels += JSON.parse(chunkText).models.length;
  }
  assert.equal(shardModels, grown.models.length);
});

test('route parsing round-trips model ids with slashes and keeps query state', () => {
  const slashPath = modelPath('abacus', 'MiniMaxAI/MiniMax-M3');
  assert.equal(slashPath, '/#/models/abacus/MiniMaxAI/MiniMax-M3', 'canonical model links are hash routes (200 document)');
  assert.equal(modelStaticPath('abacus', 'MiniMaxAI/MiniMax-M3'), '/models/abacus/MiniMaxAI/MiniMax-M3');

  const slashRoute = parseRoute('/', '', '#/models/abacus/MiniMaxAI/MiniMax-M3');
  assert.equal(slashRoute.name, 'detail');
  assert.equal(slashRoute.provider, 'abacus');
  assert.equal(slashRoute.id, 'MiniMaxAI/MiniMax-M3');
  assert.equal(canonicalForRoute(slashRoute), 'https://models.jixoai.com/#/models/abacus/MiniMaxAI/MiniMax-M3');

  const encodedRoute = parseRoute('/', '', '#/models/abacus/MiniMaxAI%2FMiniMax-M3');
  assert.equal(encodedRoute.provider, 'abacus');
  assert.equal(encodedRoute.id, 'MiniMaxAI/MiniMax-M3');

  // Legacy path-style links are still parsed for the 404 fallback and are
  // upgraded to the hash form by the browser app.
  const legacy = parseRoute('/models/abacus/MiniMaxAI/MiniMax-M3');
  assert.equal(legacy.name, 'detail');
  assert.equal(legacy.provider, 'abacus');
  assert.equal(legacy.id, 'MiniMaxAI/MiniMax-M3');
  assert.equal(parseRoute('/models/abacus/MiniMaxAI%2FMiniMax-M3').id, 'MiniMaxAI/MiniMax-M3');

  assert.equal(parseRoute('/').name, 'home');
  assert.equal(parseRoute('/search/').name, 'search');
  assert.equal(parseRoute('/search').name, 'search');
  assert.equal(parseRoute('/models/').name, 'search');
  assert.equal(parseRoute('/calculator/').name, 'calculator');
  assert.equal(parseRoute('/calculator').name, 'calculator');
  assert.equal(parseRoute('/models/onlyprovider').name, 'search');
  assert.equal(parseRoute('/not-a-route').name, 'not-found');
  assert.equal(parseRoute('/', '', '#/').name, 'home');
  assert.equal(parseRoute('/', '', '#section').name, 'home', 'plain anchors fall back to the pathname');

  const hashSearch = parseRoute('/', '', '#/search?q=claude&provider=openai&kind=llm');
  assert.equal(hashSearch.name, 'search');
  assert.equal(hashSearch.params.get('q'), 'claude');
  assert.equal(hashSearch.params.get('provider'), 'openai');
  assert.equal(hashSearch.params.get('kind'), 'llm');
  const hashCalculator = parseRoute('/', '', '#/calculator?model=a%2Fb&ctx=200');
  assert.equal(hashCalculator.name, 'calculator');
  assert.equal(hashCalculator.params.get('model'), 'a/b');
  assert.equal(hashCalculator.params.get('ctx'), '200');

  const search = parseRoute('/search/', '?q=claude&provider=openai&kind=llm');
  assert.equal(search.params.get('q'), 'claude');
  assert.equal(search.params.get('provider'), 'openai');
  assert.equal(search.params.get('kind'), 'llm');
  assert.equal(searchPath({ q: 'claude opus', provider: 'openai' }), '/search/?q=claude+opus&provider=openai');
  const calc = calculatorPath({ model: 'a/b', ctx: 200, cur: 'USD' });
  assert.equal(calc, '/calculator/?model=a%2Fb&ctx=200&cur=USD');
  const calcRoute = parseRoute('/calculator/', calc.slice(calc.indexOf('?')));
  assert.equal(calcRoute.params.get('model'), 'a/b');
  assert.equal(calcRoute.params.get('ctx'), '200');
});

test('site data has full coverage, bounded payloads and no raw pricing in detail shards', () => {
  const data = buildSiteData(FULL, LITE);
  assert.equal(data.meta.counts.models, FULL.models.length);
  assert.equal(data.meta.counts.providers, FULL.providers.length);
  assert.equal(data.meta.counts.withBaseline, FULL.models.filter((model) => model.pricing.baseline !== null).length);
  assert.equal(data.meta.counts.withTiers, FULL.models.filter((model) => model.pricing.tiers.length > 0).length);
  assert.equal(data.meta.featured.length, 6);
  assert.deepEqual(data.meta.defaultModel, { provider: 'deepseek', id: 'deepseek-flash' });
  assert.ok(data.meta.featured.every((model) => model.pricing && model.pricing.input !== null));

  assert.equal(data.chunks.length, 32);
  const covered = new Set();
  for (const chunk of data.chunks) {
    for (const model of chunk.models) {
      const key = model.provider + '/' + model.id;
      assert.ok(!covered.has(key), 'duplicate detail model ' + key);
      covered.add(key);
      assert.ok(model.pricing, 'detail model pricing present for ' + key);
      assert.ok(!Object.prototype.hasOwnProperty.call(model.pricing, 'raw'), 'raw pricing stripped for ' + key);
    }
  }
  assert.equal(covered.size, FULL.models.length);
  assert.ok(data.payloads.searchIndexBytes < 4 * 1024 * 1024);
  assert.ok(data.payloads.detailChunkMaxBytes < 512 * 1024);
  assert.equal(data.payloads.detailChunkCount, 32);
  assert.equal(data.payloads.searchIndexBytes, Buffer.byteLength(data.searchText, 'utf8'));
  assert.ok(data.meta.payloads.metaBytes > 0);
  assert.equal(data.meta.payloads.metaBytes, Buffer.byteLength(data.metaText, 'utf8'));
  assert.equal(data.meta.payloads.searchIndexBytes, data.payloads.searchIndexBytes);

  assert.equal(shardFor('a', 'b'), shardFor('a', 'b'));
  assert.equal(shardName(0), '00');
  assert.equal(shardName(31), '1f');
  const chunks = buildDetailChunks(FULL, 32);
  assert.equal(chunks.reduce((sum, chunk) => sum + chunk.models.length, 0), FULL.models.length);
});

test('site build produces pages, CNAME, fallback and absolute release links without inline scripts', () => {
  const site = renderSite({
    templateHtml: SITE_TEMPLATE,
    cname: SITE_CNAME,
    catalog: FULL,
    lite: LITE,
  });
  assert.equal(site.cname, 'models.jixoai.com\n');
  assert.ok(site.indexHtml.includes('<link rel="canonical" href="https://models.jixoai.com/">'));
  for (const asset of RELEASE_ASSETS) {
    assert.ok(site.indexHtml.includes(RELEASE_BASE + '/' + asset), 'absolute release link for ' + asset);
  }
  assert.ok(!/(?:href|src)="\/releases\//.test(site.indexHtml), 'no root-relative /releases links');
  assert.ok(!/(?:href|src)="\/releases\//.test(SITE_TEMPLATE), 'site template has no root-relative /releases links');
  assert.ok(site.indexHtml.includes('models-catalog.schema.json'));
  assert.ok(site.indexHtml.includes('https://github.com/jixoai/models-json/releases/latest'));
  assert.ok(!/\{\{[A-Z0-9_]+\}\}/.test(site.indexHtml), 'no unreplaced template tokens');
  assert.ok(site.indexHtml.includes('/assets/app.js'));
  assert.ok(site.indexHtml.includes('/assets/styles.css'));
  assert.ok(site.indexHtml.includes(String(FULL.models.length)));
  assert.ok(site.indexHtml.includes(String(LITE.models.length)));
  assert.ok(site.indexHtml.includes(LITE.asOf));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(site.indexHtml), 'no inline script');

  const custom = renderSite({
    templateHtml: SITE_TEMPLATE,
    cname: SITE_CNAME,
    catalog: FULL,
    lite: LITE,
    title: 'Custom title',
    canonical: 'https://models.jixoai.com/search/',
  });
  assert.ok(custom.indexHtml.includes('<title>Custom title</title>'));
  assert.ok(custom.indexHtml.includes('href="https://models.jixoai.com/search/"'));

  assert.throws(
    () => renderSite({ templateHtml: SITE_TEMPLATE, cname: 'wrong.example.com', catalog: FULL, lite: LITE }),
    /models\.jixoai\.com/,
  );
  assert.throws(
    () => renderSite({ templateHtml: SITE_TEMPLATE + '{{UNKNOWN_TOKEN}}', cname: SITE_CNAME, catalog: FULL, lite: LITE }),
    /unreplaced template token/,
  );
});

test('buildSite writes every page, shard and data file', async () => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'models-json-site-'));
  try {
    const result = await buildSite({
      outDir,
      catalog: FULL,
      lite: LITE,
      templateHtml: SITE_TEMPLATE,
      cname: SITE_CNAME,
      assetsDir: path.join(ROOT, 'site', 'assets'),
    });
    for (const page of SITE_PAGES) {
      const html = await readFile(path.join(outDir, page.path), 'utf8');
      assert.ok(html.includes('<main id="app"'), page.path + ' has the app root');
      assert.ok(html.includes('/assets/app.js'), page.path + ' loads the app');
      assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), page.path + ' has no inline script');
    }
    assert.equal(await readFile(path.join(outDir, 'CNAME'), 'utf8'), 'models.jixoai.com\n');
    assert.equal(await readFile(path.join(outDir, '.nojekyll'), 'utf8'), '');
    for (const asset of ['app.js', 'styles.css', 'lib/pricing.mjs', 'views/calculator.mjs']) {
      assert.ok((await readFile(path.join(outDir, 'assets', asset), 'utf8')).length > 0, asset + ' copied');
    }
    const search = JSON.parse(await readFile(path.join(outDir, 'site-data', 'search-index.json'), 'utf8'));
    assert.equal(search.count, FULL.models.length);
    const meta = JSON.parse(await readFile(path.join(outDir, 'site-data', 'catalog-meta.json'), 'utf8'));
    assert.equal(meta.counts.models, FULL.models.length);
    assert.equal(meta.shards.count, 32);
    assert.equal(meta.payloads.detailChunkCount, 32);

    let detailCount = 0;
    for (let shard = 0; shard < 32; shard += 1) {
      const chunk = JSON.parse(await readFile(path.join(outDir, 'site-data', 'models', shardName(shard) + '.json'), 'utf8'));
      detailCount += chunk.models.length;
      assert.equal(chunk.shard, shard);
    }
    assert.equal(detailCount, FULL.models.length);
    const home = await readFile(path.join(outDir, 'index.html'), 'utf8');
    assert.ok(home.includes(RELEASE_BASE + '/models.json'));
    const fallback = await readFile(path.join(outDir, '404.html'), 'utf8');
    assert.ok(fallback.includes('Page not found — models-json'));

    const expected = new Set(result.files);
    for (const expectedFile of ['index.html', 'search/index.html', 'models/index.html', 'calculator/index.html', '404.html', 'CNAME', '.nojekyll']) {
      assert.ok(expected.has(expectedFile), 'build result lists ' + expectedFile);
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('DeepSeek creator artifact is official-priced, alias-folded and third-party-free', async () => {
  const { artifact, text, schema } = await buildCreatorArtifact();
  assert.deepEqual(validateCreatorArtifact(artifact, schema), []);

  assert.equal(artifact.creator.iconName, 'deepseek');
  assert.equal(artifact.icons.providerLogoFallback, false);
  assert.equal(artifact.providers.length, 1);
  assert.equal(artifact.providers[0].id, 'deepseek');
  assert.equal(artifact.providers[0].official, true);
  assert.equal(artifact.providers.filter((provider) => !provider.official).length, 0);

  assert.deepEqual(artifact.models.map((model) => model.id), ['deepseek-flash', 'deepseek-v4-pro']);
  const flash = artifact.models.find((model) => model.id === 'deepseek-flash');
  const pro = artifact.models.find((model) => model.id === 'deepseek-v4-pro');
  assert.deepEqual(flash.aliases, ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']);
  assert.deepEqual(pro.aliases, []);
  for (const alias of flash.aliases) {
    assert.ok(!artifact.models.some((model) => model.id === alias), 'alias must not be a model row: ' + alias);
  }
  assert.equal(flash.canonicalId, 'deepseek/deepseek-v4.1-flash-1214');
  assert.equal(pro.canonicalId, 'deepseek/deepseek-v4-pro-0813');
  assert.equal(flash.capabilities.contextWindow, 1_048_576);
  assert.equal(flash.capabilities.maxOutput, 393_216);
  assert.equal(flash.capabilities.vision, true);
  assert.equal(pro.capabilities.vision, false);
  assert.equal(flash.pricing.currency, 'CNY');
  assert.equal(pro.pricing.currency, 'CNY');
  assert.deepEqual(flash.pricing.baseline, {
    input: 1,
    output: 4,
    cacheRead: 0.02,
    cacheWrite: null,
  });
  assert.deepEqual(pro.pricing.baseline, {
    input: 4.5,
    output: 13.5,
    cacheRead: 0.15,
    cacheWrite: null,
  });
  const flashPeak = flash.pricing.timeTiers.find((tier) => tier.id === 'peak');
  const proPeak = pro.pricing.timeTiers.find((tier) => tier.id === 'peak');
  assert.deepEqual(flashPeak.prices, { input: 2, output: 8, cacheRead: 0.04, cacheWrite: null });
  assert.deepEqual(proPeak.prices, { input: 9, output: 27, cacheRead: 0.3, cacheWrite: null });
  for (const [label, peak] of [['flash', flashPeak], ['pro', proPeak]]) {
    assert.equal(peak.window.timezone, 'UTC', label + ' peak timezone');
    assert.deepEqual(
      peak.window.days,
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      label + ' peak days',
    );
    assert.deepEqual(
      peak.window.ranges,
      [
        { start: '01:00', end: '04:00' },
        { start: '06:00', end: '10:00' },
      ],
      label + ' peak ranges',
    );
    assert.equal(peak.window.excludes, 'Chinese public holidays', label + ' peak holidays');
    assert.ok(!Object.prototype.hasOwnProperty.call(peak.window, 'sourceText'), label + ' peak has no page text');
  }
  const factsFixturePath = await latestFixtureFile(path.join(ROOT, 'fixtures', 'creators', 'deepseek'), 'deepseek-pricing-facts-');
  const factsFixture = JSON.parse(await readFile(factsFixturePath, 'utf8'));
  assert.equal(artifact.sources[0].sha256, factsFixture.officialPageSha256);
  assert.equal(artifact.sources[0].sha256, artifact.models[0].pricing.sha256);
  assert.ok(Number.isInteger(artifact.sources[0].bytes) && artifact.sources[0].bytes > 0);
  assert.ok(Number.isInteger(artifact.sources[0].bytes) && artifact.sources[0].bytes === factsFixture.officialPageBytes);

  for (const model of artifact.models) {
    for (const section of ['capabilities', 'pricing']) {
      assert.equal(model[section].sourceUrl, artifact.creator.pricingUrl);
      assert.match(model[section].retrievedAt, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(model[section].sha256, /^[a-f0-9]{64}$/);
    }
    assert.equal(model.identitySource.sourceId, 'models.dev');
    assert.match(model.identitySource.sha256, /^[a-f0-9]{64}$/);
  }
  assert.equal(artifact.audit.artifact.thirdPartyProviders, 0);
  assert.equal(artifact.audit.catalogSnapshot.deepseekRows, 921);
  assert.equal(artifact.audit.catalogSnapshot.officialRows, 4);
  assert.equal(artifact.audit.catalogSnapshot.thirdPartyRowsDropped, 917);
  assert.equal(artifact.audit.catalogSnapshot.thirdPartyProvidersDropped, 209);
  assert.equal(artifact.audit.catalogSnapshot.canonicalIds, 25);

  const committed = await readFile(path.join(DIST, 'creators', 'deepseek.json'), 'utf8');
  assert.equal(committed, text, 'committed creator artifact must match a fixture build');
});

test('DeepSeek creator build is deterministic and rejects third-party providers', async () => {
  const first = await buildCreatorArtifact();
  const second = await buildCreatorArtifact();
  assert.equal(first.text, second.text);

  const withThirdParty = structuredClone(first.artifact);
  withThirdParty.providers.push({
    id: 'openrouter',
    name: 'OpenRouter',
    official: false,
    api: 'https://openrouter.ai/api/v1',
    doc: 'https://openrouter.ai/docs',
    npm: null,
    env: [],
  });
  const errors = validateCreatorArtifact(withThirdParty, first.schema);
  assert.ok(errors.some((error) => error.path === '/providers'), 'third-party provider must fail validation');
});

test('official facts and artifact gates reject a 01:00 → 02:00 peak window', async () => {
  const factsDir = path.join(ROOT, 'fixtures', 'creators', 'deepseek');
  const factsFixture = path.join(
    factsDir,
    (await readdir(factsDir))
      .filter((name) => name.startsWith('deepseek-pricing-facts-') && name.endsWith('.json'))
      .sort()
      .at(-1),
  );
  const facts = JSON.parse(await readFile(factsFixture, 'utf8'));
  facts.peakPolicy.ranges[0].start = '02:00';
  assert.throws(() => validateOfficialFacts(facts), /peak ranges/);

  const badProvenance = JSON.parse(await readFile(factsFixture, 'utf8'));
  badProvenance.officialPageSha256 = 'not-a-sha256';
  assert.throws(() => validateOfficialFacts(badProvenance), /official page sha256/);

  const { artifact, schema } = await buildCreatorArtifact();
  const mutated = structuredClone(artifact);
  for (const model of mutated.models) {
    const peak = model.pricing.timeTiers.find((tier) => tier.id === 'peak');
    peak.window.ranges[0].start = '02:00';
  }
  const errors = validateCreatorArtifact(mutated, schema);
  assert.ok(
    errors.some((error) => error.path.includes('/window/ranges')),
    '02:00 must fail the artifact peak-window gate',
  );
});

test('creator catalog is official-provider-only, deployer-free and deterministic', async () => {
  const first = await buildCreatorCatalog();
  const second = await buildCreatorCatalog();
  assert.equal(first.text, second.text, 'creator catalog must be deterministic');
  assert.deepEqual(validateCreatorCatalog(first.artifact, first.schema), []);

  const catalog = first.artifact;
  assert.equal(catalog.schemaVersion, '2');
  assert.equal(catalog.creators.length, 32);
  assert.equal(catalog.audit.creators, 32);
  assert.equal(catalog.audit.creatorsWithActiveModels, 32);
  assert.equal(catalog.audit.thirdPartyProviders, 0);
  assert.ok(!first.text.includes('302ai'), '302ai must not appear anywhere in the creator artifact');
  assert.equal(catalog.providers.filter((provider) => !provider.official).length, 0);
  assert.deepEqual(catalog.audit.creatorsWithGaps, []);
  const perplexity = catalog.creators.find((creator) => creator.id === 'perplexity');
  assert.ok(perplexity.models.length > 0, 'Perplexity OpenRouter entries fill the deprecated models.dev rows');
  assert.equal(perplexity.gap, null);
  assert.ok(perplexity.coverage.dropped.deprecatedOnlyGroups > 0);
  assert.ok(perplexity.coverage.scannedRows > 0, 'Perplexity rows were scanned, not skipped');

  for (const forbidden of ['302ai', 'openrouter', 'amazon-bedrock', 'google-vertex']) {
    assert.ok(!catalog.providers.some((provider) => provider.id === forbidden), 'deployer provider leaked: ' + forbidden);
    assert.ok(
      !catalog.creators.some((creator) => creator.models.some((model) => model.provider === forbidden)),
      'deployer model leaked: ' + forbidden,
    );
  }

  const providerById = new Map(catalog.providers.map((provider) => [provider.id, provider]));
  const seen = new Set();
  const seenCanonical = new Map();
  for (const creator of catalog.creators) {
    assert.ok(creator.officialProviders.length > 0);
    assert.equal(creator.coverage.modelCount, creator.models.length, creator.id + ' modelCount is in models');
    assert.equal(
      creator.coverage.aliasCount,
      creator.models.reduce((sum, model) => sum + model.aliases.length, 0),
      creator.id + ' aliasCount is in unique alias ids',
    );
    assert.ok(
      creator.coverage.scannedRows >= creator.coverage.activeRows,
      creator.id + ' scannedRows must cover activeRows',
    );
    assert.ok(
      creator.coverage.canonicalGroupCount >= creator.coverage.modelCount,
      creator.id + ' canonicalGroupCount is in canonical groups',
    );
    for (const model of creator.models) {
      const key = model.provider + '/' + model.id;
      assert.ok(!seen.has(key), 'duplicate creator model ' + key);
      seen.add(key);
      const canonicalKey = creator.id + '|' + model.canonicalId.toLowerCase().replace(/[._]+/g, '-');
      assert.ok(
        !seenCanonical.has(canonicalKey),
        'duplicate canonical model ' + canonicalKey + ' (' + seenCanonical.get(canonicalKey) + ' and ' + key + ')',
      );
      seenCanonical.set(canonicalKey, key);
      const provider = providerById.get(model.provider);
      assert.ok(provider, 'provider is listed for ' + key);
      assert.equal(provider.creator, creator.id, 'provider belongs to the creator for ' + key);
      assert.equal(model.creator, creator.id);
      assert.equal(model.vendor, creator.vendor, 'vendor is the creator for ' + key);
      assert.equal(model.iconName, creator.iconName, 'iconName is the creator mark for ' + key);
      assert.ok(['models.dev', 'openrouter', 'moonshot-pricing'].includes(model.identitySource.sourceId), 'identity source is known for ' + key);
      assert.match(model.identitySource.sha256, /^[a-f0-9]{64}$/);
      assert.match(model.identitySource.url, /^https:\/\//);
      assert.match(model.identitySource.retrievedAt, /^\d{4}-\d{2}-\d{2}$/);
      if (model.pricing.baseline === null) {
        assert.equal(model.pricing.status, 'missing-token-price', 'missing price must be explicit for ' + key);
      } else {
        assert.ok(
          model.pricing.status === 'published' || model.pricing.status === 'official-time-tiers',
          'priced model must carry a pricing status for ' + key,
        );
      }
    }
  }
  assert.ok(catalog.audit.models > 100, 'creator catalog should be a meaningful catalog, got ' + catalog.audit.models);
  assert.equal(catalog.audit.models, seen.size);
  assert.equal(catalog.audit.providers, catalog.providers.length);
  assert.equal(
    catalog.audit.officialRowsScanned,
    catalog.creators.reduce((sum, creator) => sum + creator.coverage.scannedRows, 0),
  );
  assert.equal(
    catalog.audit.dropped.otherCreatorNamespaceRows,
    catalog.creators.reduce((sum, creator) => sum + creator.coverage.dropped.otherCreatorNamespaceRows, 0),
  );

  const committed = await readFile(path.join(DIST, 'creators', 'catalog.json'), 'utf8');
  assert.equal(committed, first.text, 'committed creator catalog must match a fixture build');
});

test('creator catalog keeps only each creator identity and folds aliases', async () => {
  const { artifact } = await buildCreatorCatalog();
  const creatorById = new Map(artifact.creators.map((creator) => [creator.id, creator]));

  const tencent = creatorById.get('tencent');
  assert.ok(tencent.models.length > 0);
  for (const model of tencent.models) {
    assert.ok(model.canonicalId.startsWith('tencent/'), 'tencent must not claim a hosted model: ' + model.canonicalId);
    assert.ok(!model.canonicalId.startsWith('deepseek/'), 'tencent hosted DeepSeek leaked');
    assert.ok(!model.canonicalId.startsWith('zhipuai/'), 'tencent hosted GLM leaked');
    assert.ok(!model.canonicalId.startsWith('moonshotai/'), 'tencent hosted Kimi leaked');
  }
  assert.ok(tencent.coverage.dropped.otherCreatorNamespaceRows > 0);

  const alibaba = creatorById.get('alibaba');
  assert.ok(alibaba.models.length > 0);
  for (const model of alibaba.models) {
    assert.ok(['alibaba', 'alibaba-cn', 'qwen'].includes(model.provider));
    assert.ok(model.canonicalId.startsWith('alibaba/') || model.canonicalId.startsWith('qwen/'), 'alibaba must not claim a hosted model: ' + model.canonicalId);
    assert.equal(model.vendor, 'alibaba');
    assert.equal(model.iconName, 'alibaba');
  }
  assert.ok(alibaba.coverage.dropped.otherCreatorNamespaceRows > 0);

  const bytedance = creatorById.get('bytedance');
  assert.ok(bytedance.models.length > 0);
  for (const model of bytedance.models) {
    assert.ok(['byteplus', 'volcengine', 'bytedance', 'bytedance-seed'].includes(model.provider));
    assert.ok(model.canonicalId.startsWith('bytedance-seed/') || model.canonicalId.startsWith('bytedance/'), 'bytedance must not claim a hosted model');
  }
  assert.ok(bytedance.coverage.dropped.otherCreatorNamespaceRows > 0);

  const deepseek = creatorById.get('deepseek');
  assert.ok(deepseek.models.some((model) => model.id === 'deepseek-flash'));
  assert.ok(deepseek.models.some((model) => model.id === 'deepseek-v4-pro'));
  const flash = deepseek.models.find((model) => model.id === 'deepseek-flash');
  assert.deepEqual(flash.aliases, ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']);
  assert.ok(!deepseek.models.some((model) => model.id === 'deepseek-v4-flash'));
  assert.equal(flash.pricing.source, 'deepseek-official');
  assert.equal(flash.pricing.status, 'official-time-tiers');
  assert.equal(flash.pricing.currency, 'CNY');
  assert.deepEqual(flash.pricing.baseline, {
    input: 1,
    output: 4,
    cacheRead: 0.02,
    cacheWrite: null,
  });
  // OpenRouter rows that repeat an official canonical ID must be folded away.
  assert.ok(!deepseek.models.some((model) => model.pricing.source === 'openrouter' && model.canonicalId === 'deepseek/deepseek-v4.1-flash-1214'));
  assert.ok(!deepseek.models.some((model) => model.id === 'deepseek-v4.1-flash-1214'));
  assert.ok(deepseek.coverage.dropped.duplicateCanonicalRows >= 2);

  // The aggregate DeepSeek entry must agree with the frozen v1 artifact.
  const { artifact: v1 } = await buildCreatorArtifact();
  for (const v1Model of v1.models) {
    const aggregate = deepseek.models.find((model) => model.id === v1Model.id);
    assert.ok(aggregate, 'aggregate is missing ' + v1Model.id);
    assert.equal(aggregate.canonicalId, v1Model.canonicalId);
    assert.deepEqual(aggregate.aliases, v1Model.aliases);
    assert.deepEqual(aggregate.pricing.baseline, v1Model.pricing.baseline);
    assert.deepEqual(aggregate.pricing.timeTiers, v1Model.pricing.timeTiers);
  }
});

test('curated cache hit defaults populate LLM rows with cache-read prices', async () => {
  const config = JSON.parse(await readFile(path.join(ROOT, 'config', 'cache-hit-defaults.json'), 'utf8'));
  assert.equal(config.version, 2);
  assert.match(config.asOf, /^\d{4}-\d{2}-\d{2}$/);
  const creatorCatalog = JSON.parse(await readFile(path.join(DIST, 'creators', 'catalog.json'), 'utf8'));
  const v1Catalog = JSON.parse(await readFile(path.join(DIST, 'models.json'), 'utf8'));
  const models = creatorCatalog.creators.flatMap((creator) => creator.models);
  const withHit = models.filter((model) => typeof model.avgCacheHitRatePct === 'number');
  assert.ok(withHit.length > 0);
  assert.equal(v1Catalog.models.filter((model) => typeof model.avgCacheHitRatePct === 'number').length, withHit.length);
  for (const model of withHit) {
    assert.equal(model.kind, 'llm', 'cache default only on llm rows');
    assert.ok(model.avgCacheHitRatePct >= 0 && model.avgCacheHitRatePct <= 100);
    const hasCacheLine = (model.pricing.baseline && model.pricing.baseline.cacheRead > 0)
      || (model.pricing.tiers || []).some((tier) => tier.baseline && tier.baseline.cacheRead > 0)
      || (model.pricing.timeTiers || []).some((tier) => tier.prices && tier.prices.cacheRead > 0);
    assert.ok(hasCacheLine, 'cache default requires a published cache-read price for ' + model.id);
  }
  for (const model of models) {
    if (withHit.includes(model)) continue;
    assert.ok(!Object.prototype.hasOwnProperty.call(model, 'avgCacheHitRatePct')
      || model.avgCacheHitRatePct === null, 'no cache default for rows without cache pricing ' + model.id);
  }
  const deepseek = creatorCatalog.creators.find((creator) => creator.id === 'deepseek');
  const flash = deepseek.models.find((model) => model.id === 'deepseek-flash');
  assert.equal(flash.avgCacheHitRatePct, 99);
  assert.equal(config.creators.deepseek.basis, 'session-measured');
  assert.equal(config.creators.deepseek.pct, 99);
  assert.equal(config.creators.openai.pct, 96);
  assert.equal(config.creators.anthropic.pct, 98);
  assert.equal(config.defaultCreatorPct, 80);
  assert.equal(config.generationAdjustments, undefined, 'v2 drops generation adjustments');
  for (const entry of Object.values(config.creators)) {
    assert.ok(['session-measured', 'estimate'].includes(entry.basis));
  }
  // Kernel fallback uses model metadata when hitRatePct is omitted.
  const normalized = normalizeModelConfig(flash, { custom: false }).model;
  const cost = calcModelCost(normalized, { contextK: 200, outPerTurnK: 4, displayCurrency: 'CNY' });
  assert.equal(cost.hitRatePct, 99);
  assertClose(cost.metrics.totalCost, 0.02196, 9);
  const explicit = calcModelCost(normalized, { contextK: 200, outPerTurnK: 4, displayCurrency: 'CNY', hitRatePct: 99.112232 });
  assert.equal(explicit.hitRatePct, 99.112232);
  // CSV carries the optional column in the documented position.
  const parsed = parseCsv(FULL_CSV);
  const hitIndex = COLUMN_NAMES.indexOf('avgCacheHitRatePct');
  assert.ok(hitIndex > 0);
  const flashRow = parsed.slice(1).find((row) => row[0] === 'deepseek' && row[1] === 'deepseek-flash');
  assert.equal(Number(flashRow[hitIndex]), 99);
});

test('creator site data carries vendor/iconName independently and never deployers', async () => {
  const { artifact } = await buildCreatorCatalog();
  const siteCatalog = buildCreatorSiteCatalog(artifact);
  assert.equal(siteCatalog.models.length, artifact.audit.models);
  assert.equal(siteCatalog.providers.length, artifact.audit.providers);

  const alibabaCn = siteCatalog.models.find((model) => model.provider === 'alibaba-cn');
  assert.ok(alibabaCn, 'expected a regional official endpoint row');
  assert.equal(alibabaCn.vendor, 'alibaba');
  assert.equal(alibabaCn.iconName, 'alibaba');
  assert.notEqual(alibabaCn.provider, alibabaCn.vendor, 'provider and vendor are orthogonal');

  const data = buildCreatorSiteData(artifact);
  assert.equal(data.searchIndex.count, artifact.audit.models);
  assert.equal(data.searchIndex.models.length, artifact.audit.models);
  assert.equal(data.meta.counts.models, artifact.audit.models);
  assert.equal(data.meta.counts.providers, artifact.audit.providers);
  assert.equal(data.meta.generatedFrom, 'dist/creators/catalog.json');
  assert.equal(data.meta.selection.policy, 'creator-only-official-providers');
  assert.equal(data.meta.selection.thirdPartyProviders, 0);
  assert.equal(data.meta.selection.creatorModels, artifact.audit.models);

  const tampered = structuredClone(artifact);
  tampered.audit.thirdPartyProviders = 3;
  const tamperedData = buildCreatorSiteData(tampered);
  assert.equal(
    tamperedData.meta.selection.thirdPartyProviders,
    3,
    'site metadata must derive thirdPartyProviders from the catalog audit, not hardcode 0',
  );

  const deepseekSearch = data.searchIndex.models.find(
    (model) => model.provider === 'deepseek' && model.id === 'deepseek-flash',
  );
  assert.ok(deepseekSearch, 'DeepSeek search row is present');
  assert.equal(deepseekSearch.pricing.timeTierCount, 2);
  assert.equal(deepseekSearch.pricing.defaultTimeTier, 'off-peak');
  assert.equal(deepseekSearch.pricing.currency, 'CNY');
  assert.deepEqual(deepseekSearch.pricing.peak, {
    input: 2,
    output: 8,
    cacheRead: 0.04,
    cacheWrite: null,
  });
  assert.equal(deepseekSearch.pricing.peakMultiplier, 2);
  assert.equal(deepseekSearch.pricing.pricingStatus, 'official-time-tiers');

  const names = buildSearchNames(data.searchIndex);
  assert.equal(names.source, 'dist/creators/catalog.json');
  assert.equal(names.count, artifact.audit.models);
  for (const [provider, id, displayName, kind, vendor, iconName] of names.models) {
    assert.equal(typeof provider, 'string');
    assert.equal(typeof id, 'string');
    assert.equal(typeof displayName, 'string');
    assert.equal(typeof kind, 'string');
    assert.ok(vendor, 'vendor must be filled for ' + provider + '/' + id);
    assert.ok(iconName, 'iconName must be filled for ' + provider + '/' + id);
    assert.ok(!['302ai', 'openrouter', 'amazon-bedrock'].includes(provider), 'deployer in name tuple: ' + provider);
  }
  assert.ok(!JSON.stringify(names).includes('"302ai"'), '302ai must not appear in the name index');

  let shardModels = 0;
  let deepseekDetail = null;
  for (const chunk of data.chunks) {
    for (const model of chunk.models) {
      shardModels += 1;
      assert.ok(model.vendor, 'detail model vendor present for ' + model.provider + '/' + model.id);
      assert.ok(model.iconName, 'detail model iconName present for ' + model.provider + '/' + model.id);
      assert.ok(!Object.prototype.hasOwnProperty.call(model.pricing, 'raw'));
      assert.ok(!['302ai', 'openrouter', 'amazon-bedrock'].includes(model.provider));
      if (model.provider === 'deepseek' && model.id === 'deepseek-flash') deepseekDetail = model;
    }
  }
  assert.equal(shardModels, artifact.audit.models);
  assert.ok(deepseekDetail, 'DeepSeek detail shard must include deepseek-flash');
  assert.equal(deepseekDetail.pricing.status, 'official-time-tiers');
  assert.equal(deepseekDetail.pricing.sourceUrl, 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing');
  assert.equal(deepseekDetail.pricing.timeTiers.length, 2);
  assert.deepEqual(
    deepseekDetail.pricing.timeTiers.map((tier) => tier.id),
    ['off-peak', 'peak'],
  );
  assert.equal(deepseekDetail.pricing.currency, 'CNY');
  assert.deepEqual(deepseekDetail.pricing.timeTiers[1].prices, {
    input: 2,
    output: 8,
    cacheRead: 0.04,
    cacheWrite: null,
  });
  assert.equal(deepseekDetail.pricing.timeTiers[1].multiplier, 2);
  assert.equal(deepseekDetail.pricing.timeTiers[1].window.timezone, 'UTC');
});

test('OpenRouter refresh follows author slug redirects and preserves previous creator models', async () => {
  const { refreshOpenRouter } = await import('./refresh-upstreams.mjs');
  const config = {
    creators: [
      { id: 'inworld-ai', officialProviders: ['inworld-ai'] },
    ],
  };
  const previous = {
    sourceUrl: 'https://openrouter.ai/api/v1/models',
    providers: {
      'inworld-ai': { id: 'inworld-ai', name: 'Inworld AI', doc: 'https://openrouter.ai/inworld-ai' },
    },
    models: [
      {
        id: 'inworld-ai/inworld-stt-1',
        provider: 'inworld-ai',
        creator: 'inworld-ai',
        name: 'Inworld AI: Inworld STT-1',
        inputModalities: ['audio'],
        outputModalities: ['text'],
        pricing: {},
      },
      {
        id: 'inworld-ai/legacy-only',
        provider: 'inworld-ai',
        creator: 'inworld-ai',
        name: 'Inworld AI: Legacy Only',
        inputModalities: ['text'],
        outputModalities: ['audio'],
        pricing: {},
      },
    ],
  };
  const pages = {
    'https://openrouter.ai/models': [],
    'https://openrouter.ai/models?output_modalities=image': [],
    'https://openrouter.ai/models?output_modalities=video': [],
    'https://openrouter.ai/models?output_modalities=audio': [],
    'https://openrouter.ai/models?output_modalities=rerank': [],
    'https://openrouter.ai/models?input_modalities=audio': [],
    'https://openrouter.ai/api/v1/models': [],
    'https://openrouter.ai/api/v1/models?output_modalities=image': [],
    'https://openrouter.ai/api/v1/models?output_modalities=video': [],
    'https://openrouter.ai/api/v1/models?output_modalities=audio': [],
    'https://openrouter.ai/api/v1/models?output_modalities=rerank': [],
    'https://openrouter.ai/api/v1/models?input_modalities=audio': [],
    'https://openrouter.ai/api/v1/images/models': [],
    'https://openrouter.ai/api/v1/videos/models': [],
  };
  const fetchImpl = async (url) => {
    if (url === 'https://openrouter.ai/inworld-ai') {
      return {
        ok: true,
        url: 'https://openrouter.ai/inworld',
        arrayBuffer: async () => Buffer.from(JSON.stringify({
          '@type': 'ItemList',
          itemListElement: [
            { name: 'Inworld: TTS-2', item: 'https://openrouter.ai/inworld/inworld-tts-2' },
          ],
        })),
      };
    }
    const body = pages[url] ?? [];
    return {
      ok: true,
      url,
      arrayBuffer: async () => Buffer.from(JSON.stringify({ data: body })),
    };
  };
  // JSON-LD script must be embedded in HTML for the author page parser.
  const fetchImplHtml = async (url, options) => {
    if (url.startsWith('https://openrouter.ai/inworld')) {
      const html = '<script type="application/ld+json">' + JSON.stringify({
        '@type': 'ItemList',
        itemListElement: [
          { name: 'Inworld: TTS-2', item: 'https://openrouter.ai/inworld/inworld-tts-2' },
        ],
      }) + '</script>';
      return {
        ok: true,
        url: 'https://openrouter.ai/inworld',
        arrayBuffer: async () => Buffer.from(html),
      };
    }
    return fetchImpl(url, options);
  };
  const refreshed = await refreshOpenRouter(previous, config, '2026-12-23', fetchImplHtml);
  const ids = refreshed.models.map((model) => model.id);
  assert.ok(ids.includes('inworld-ai/inworld-tts-2'), 'redirected author page model is kept under the configured provider slug');
  assert.ok(ids.includes('inworld-ai/inworld-stt-1'), 'previous public model is preserved');
  assert.ok(ids.includes('inworld-ai/legacy-only'), 'previous author-only model is preserved when page listing is empty');
  assert.ok(refreshed.providers['inworld-ai'], 'provider record stays present');
});

test('daily workflow refreshes upstream fixtures before rebuilding and committing', async () => {
  const update = await readFile(path.join(ROOT, '.github', 'workflows', 'update.yml'), 'utf8');
  const refreshIndex = update.indexOf('node scripts/refresh-upstreams.mjs');
  const rebuildIndex = update.indexOf('node scripts/build-creators.mjs\n');
  assert.ok(refreshIndex > 0, 'update workflow must refresh upstream fixtures');
  assert.ok(rebuildIndex > refreshIndex, 'upstream refresh must run before the creator rebuild');
  assert.ok(update.includes('git add dist/ fixtures/creators/ fixtures/agents/ site-v2/public/agents/logos/ config/creators.json config/provider-capabilities.json'));
  assert.ok(update.includes('config/creators.json config/provider-capabilities.json)'), 'changed detection includes config');
});

test('update schedule runs three times daily and release assets include agent catalogs', async () => {
  const update = await readFile(path.join(ROOT, '.github', 'workflows', 'update.yml'), 'utf8');
  const crons = [...update.matchAll(/- cron: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(crons, ['17 4 * * *', '17 12 * * *', '17 20 * * *']);
  assert.ok(update.includes('release/agents.json'));
  assert.ok(update.includes('release/agents.lite.json'));
  assert.ok(update.includes('release/agents.schema.json'));
  assert.ok(update.includes('--agents dist/agents.json'));
  assert.ok(update.includes('release/models-json-icons-svg.zip'));
  assert.ok(update.includes('release/models-json-icons-webp.zip'));
  assert.ok(update.includes('node scripts/build-icons.mjs --packs'), 'release update builds static icon packs');
});

test('Moonshot Kimi K3.2 Flash is official-priced with availability-derived status', async () => {
  const { artifact } = await buildCreatorCatalog();
  const moonshot = artifact.creators.find((creator) => creator.id === 'moonshot');
  const flash = moonshot.models.find((model) => model.id === 'kimi-k3.2-flash');
  assert.ok(flash, 'Kimi K3.2 Flash must be present');
  assert.equal(flash.provider, 'moonshotai');
  assert.equal(flash.canonicalId, 'moonshotai/kimi-k3.2-flash');
  assert.deepEqual(flash.capabilities.modalities.input, ['text', 'image', 'video']);
  assert.equal(flash.capabilities.contextWindow, 1_048_576);
  assert.equal(flash.capabilities.maxOutput, 1_048_576);
  assert.equal(flash.capabilities.vision, true);
  assert.equal(flash.capabilities.reasoning, true);
  assert.equal(flash.capabilities.toolCall, true);
  assert.equal(flash.capabilities.structuredOutput, true);
  assert.equal(flash.capabilities.temperature, false);
  const moonshotFixture = JSON.parse(await readFile(
    await latestFixtureFile(path.join(ROOT, 'fixtures', 'creators', 'moonshot'), 'moonshot-official-models-'),
    'utf8',
  ));
  const moonshotModel = moonshotFixture.models.find((model) => model.id === 'kimi-k3.2-flash');
  assert.ok(moonshotModel, 'official Moonshot fixture must include Kimi K3.2 Flash');
  assert.equal(flash.capabilities.releaseDate, moonshotModel.releaseDate);
  assert.equal(flash.status, moonshotModel.status);
  assert.equal(flash.status, moonshotFixture.availabilityNote ? 'beta' : 'active');
  assert.match(flash.capabilities.releaseDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(flash.capabilities.webSearch, true);
  assert.deepEqual(flash.capabilities.reasoningModes, ['effort']);
  assert.deepEqual(flash.capabilities.reasoningEffort, {
    values: ['low', 'medium', 'high', 'xhigh', 'max'],
    default: 'max',
    mandatory: true,
  });
  assert.equal(flash.pricing.source, 'moonshot-official');
  assert.equal(flash.pricing.currency, 'USD');
  assert.deepEqual(flash.pricing.baseline, {
    input: 0.3,
    output: 1.2,
    cacheRead: 0.006,
    cacheWrite: 0.3,
  });
  assert.ok(flash.sources.includes('moonshot-pricing'), 'Kimi K3.2 Flash must carry official moonshot pricing provenance');
  assert.ok(flash.sources.every((source) => ['models.dev', 'openrouter', 'moonshot-pricing'].includes(source)));
  const v1 = FULL.models.find((model) => model.provider === 'moonshotai' && model.id === 'kimi-k3.2-flash');
  assert.ok(v1, 'schema-v1 projection includes Kimi K3.2 Flash');
  assert.equal(v1.pricing.source, 'moonshot-pricing');
  assert.equal(v1.capabilities.status, flash.status);
});

test('capabilities cover web search, system messages and reasoning effort standards from OpenAI/Anthropic/Google', async () => {
  const { artifact, schema } = await buildCreatorCatalog();
  assert.equal(validateCreatorCatalog(artifact, schema).length, 0);
  const findModel = (provider, id) => {
    for (const creator of artifact.creators) {
      const model = creator.models.find((entry) => entry.provider === provider && entry.id === id);
      if (model) return model;
    }
    return null;
  };

  const astra = findModel('openai', 'gpt-6.3-astra');
  assert.ok(astra, 'OpenAI GPT-6.3 Astra must be present');
  assert.equal(astra.capabilities.webSearch, true);
  assert.equal(astra.capabilities.systemMessages, true);
  assert.equal(astra.capabilities.midConversationSystemMessages, true);
  assert.ok(astra.capabilities.reasoningModes?.includes('effort'));
  assert.deepEqual(astra.capabilities.reasoningEffort, {
    values: ['low', 'medium', 'high', 'xhigh', 'max'],
    default: 'medium',
    mandatory: true,
  });

  const opus = findModel('anthropic', 'claude-opus-5-6');
  assert.ok(opus, 'Anthropic Claude Opus 5.6 must be present');
  assert.equal(opus.capabilities.webSearch, true);
  assert.equal(opus.capabilities.systemMessages, true);
  assert.equal(opus.capabilities.midConversationSystemMessages, true);
  assert.deepEqual(opus.capabilities.reasoningEffort?.values, ['low', 'medium', 'high', 'xhigh', 'max']);

  const haiku = findModel('anthropic', 'claude-haiku-4-5');
  assert.ok(haiku, 'Anthropic Claude Haiku 4.5 must be present');
  assert.equal(haiku.capabilities.midConversationSystemMessages, undefined);
  assert.deepEqual(haiku.capabilities.reasoningModes, ['toggle', 'budget_tokens']);
  assert.deepEqual(haiku.capabilities.reasoningBudget, { min: 1024 });

  const helium = findModel('google', 'gemini-helium');
  assert.ok(helium, 'Google Gemini Helium must be present');
  assert.equal(helium.capabilities.webSearch, true);
  assert.equal(helium.capabilities.systemMessages, true);
  assert.deepEqual(helium.capabilities.reasoningEffort?.values, ['minimal', 'low', 'medium', 'high', 'xhigh']);

  const neon = findModel('google', 'gemini-4-neon');
  assert.ok(neon, 'Google Gemini 4 Neon must be present');
  assert.equal(neon.capabilities.midConversationSystemMessages, true);

  const gemma = findModel('google', 'gemma-4-31b-it');
  assert.ok(gemma, 'Google Gemma 4 31B must be present');
  assert.equal(gemma.capabilities.webSearch, undefined, 'Gemma is not covered by Google Search grounding rules');
  assert.equal(gemma.capabilities.systemMessages, true);

  // The schema-v1 projection carries the same facts.
  const projected = FULL.models.find((entry) => entry.provider === 'openai' && entry.id === 'gpt-6.3-astra');
  assert.ok(projected, 'projected OpenAI model must be present');
  assert.equal(projected.capabilities.webSearch, true);
  assert.equal(projected.capabilities.midConversationSystemMessages, true);
  assert.deepEqual(projected.capabilities.reasoningEffort?.values, ['low', 'medium', 'high', 'xhigh', 'max']);

  const capsConfig = JSON.parse(await readFile(path.join(ROOT, 'config', 'provider-capabilities.json'), 'utf8'));
  for (const provider of ['openai', 'anthropic', 'google']) {
    assert.ok(capsConfig.sources[provider]?.webSearch?.startsWith('https://'), provider + ' has a web search source');
    assert.ok(capsConfig.providers[provider], provider + ' has capability rules');
  }

  const csvHeader = (await readFile(path.join(ROOT, 'dist', 'models.csv'), 'utf8')).split('\r\n')[0].split(',');
  for (const column of [
    'capabilities.webSearch',
    'capabilities.systemMessages',
    'capabilities.midConversationSystemMessages',
    'capabilities.reasoningModes',
    'capabilities.reasoningEffort',
    'capabilities.reasoningBudget',
  ]) {
    assert.ok(csvHeader.includes(column), 'CSV has column ' + column);
  }
});

test('agent catalog follows OpenSpec tools and reports logo coverage', async () => {
  const { buildAgentsCatalog } = await import('./build-agents.mjs');
  const { artifact, liteArtifact, text } = await buildAgentsCatalog();
  assert.equal(artifact.schemaVersion, '1');
  assert.ok(artifact.counts.total >= 40, 'OpenSpec tool list should be meaningful');
  assert.match(artifact.counts.coverage, /^\d+\/\d+$/);
  assert.equal(artifact.counts.withLogo + artifact.counts.missingLogo, artifact.counts.total);
  assert.ok(artifact.counts.withLogo > 0, 'some agent logos must be available');
  const ids = artifact.agents.map((agent) => agent.id);
  assert.ok(ids.includes('claude'));
  assert.ok(ids.includes('codex'));
  assert.ok(ids.includes('opencode'));
  assert.ok(!ids.includes('agents'), 'universal target is not a concrete agent');
  for (const agent of artifact.agents) {
    assert.ok(agent.logo && typeof agent.logo.available === 'boolean');
    if (agent.logo.source === 'lobehub') assert.ok(agent.logo.iconName);
    if (agent.logo.source === 'frontierharness') {
      assert.ok(agent.logo.frontierLogoFile);
      assert.ok(agent.logo.frontierLogoUrl.startsWith('https://models.jixoai.com/agents/logos/'));
    }
  }
  assert.ok(liteArtifact.agents.length >= 10 && liteArtifact.agents.length <= 20, 'lite agents is 10-20');
  assert.ok(liteArtifact.selection.max === 20);
  const committed = await readFile(path.join(DIST, 'agents.json'), 'utf8');
  assert.equal(committed, text);
  const frontier = JSON.parse(await readFile(await latestFixtureFile(path.join(ROOT, 'fixtures', 'agents'), 'frontierharness-'), 'utf8'));
  assert.ok(frontier.harnesses.length > 10);
  assert.ok(Object.keys(frontier.logos).length > 10);
});

test('llms.txt and llms-full.txt follow the llmstxt structure and cover the catalog', async () => {
  const { buildLlmsFullText, buildLlmsText } = await import('./build-llms.mjs');
  const catalog = JSON.parse(await readFile(path.join(DIST, 'creators', 'catalog.json'), 'utf8'));
  const text = buildLlmsText(catalog);
  assert.ok(text.startsWith('# JixoAI Models\n'));
  assert.ok(text.includes('Base URL: https://models.jixoai.com/'));
  assert.ok(text.includes('## Documentation'));
  assert.ok(text.includes('## WebMCP'));
  assert.ok(text.includes('search_models'));
  const full = buildLlmsFullText(catalog);
  for (const creator of catalog.creators) {
    if (creator.models.length === 0) continue;
    assert.ok(full.includes('### ' + creator.name + ' (' + creator.id + ')'));
  }
  assert.ok(full.length > text.length);
});

test('UI Design Grail static check catches banned patterns and passes the repository', async () => {
  const { run, scanMessages, scanSourceText } = await import('./ui-grail-check.mjs');
  const flagged = scanSourceText(
    'site-v2/src/pages/fake.tsx',
    [
      '<IconSparkles />',
      '<Badge>metadata</Badge>',
      '<span className="uppercase">label</span>',
      '<p className="max-w-2xl">body</p>',
      '<p>word · word</p>',
      '<p>a | b</p>',
      '<div className="bg-linear-to-r from-x to-y" />',
    ].join('\n'),
  );
  for (const rule of ['banned-identifier', 'badge-default', 'uppercase', 'text-max-width', 'middle-dot', 'pipe-separator', 'decorative-gradient']) {
    assert.ok(flagged.some((item) => item.rule === rule), 'scanner must flag ' + rule);
  }
  assert.equal(scanSourceText('site-v2/src/pages/fake.tsx', '<Badge variant="destructive">Unpriced</Badge>').length, 0);
  assert.equal(scanSourceText('site-v2/src/pages/fake.tsx', '<div className="checkerboard" />').length, 0);
  const chartFlagged = scanSourceText('site-v2/src/components/cost-curve.tsx', '<circle cx="1" cy="1" r="2" />');
  assert.ok(chartFlagged.some((item) => item.rule === 'chart-circle'));
  const messageFlagged = scanMessages('en', { 'a.b': 'word · word', 'a.c': 'blocked localStorage' });
  assert.ok(messageFlagged.some((item) => item.rule === 'middle-dot'));
  assert.ok(messageFlagged.some((item) => item.rule === 'ui-jargon'));
  const result = await run(ROOT);
  assert.equal(result.locales, 12);
  assert.deepEqual(result.violations, []);

  const doc = await readFile(path.join(ROOT, 'docs', 'UI-DESIGN-GRAIL.md'), 'utf8');
  const agents = await readFile(path.join(ROOT, 'AGENTS.md'), 'utf8');
  const pr = await readFile(path.join(ROOT, '.github', 'PULL_REQUEST_TEMPLATE.md'), 'utf8');
  assert.ok(doc.includes('Shift-left') && doc.includes('更少的 UI') && doc.includes('方形标记'));
  assert.ok(agents.includes('docs/UI-DESIGN-GRAIL.md') && agents.includes('node scripts/ui-grail-check.mjs'));
  assert.ok(pr.includes('node scripts/ui-grail-check.mjs'));
});

test('UI Design Grail checks are wired into PR, release and Pages gates', async () => {
  const update = await readFile(path.join(ROOT, '.github', 'workflows', 'update.yml'), 'utf8');
  const pages = await readFile(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
  const verifyStart = update.indexOf('  verify:');
  const siteStart = update.indexOf('  site-v2:');
  const updateStart = update.indexOf('  update:');
  const verifyJob = update.slice(verifyStart, siteStart);
  const siteJob = update.slice(siteStart, updateStart);
  assert.ok(verifyJob.includes('node scripts/ui-grail-check.mjs'), 'PR verify runs UI grail check');
  assert.ok(siteJob.includes('node scripts/ui-grail-check.mjs'), 'PR site-v2 job runs UI grail check');
  assert.ok(pages.includes('node scripts/ui-grail-check.mjs'), 'Pages deploy runs UI grail check');
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['check:ui'], 'node scripts/ui-grail-check.mjs');
  const sitePkg = JSON.parse(await readFile(path.join(ROOT, 'site-v2', 'package.json'), 'utf8'));
  assert.equal(sitePkg.scripts['check:ui'], 'node ../scripts/ui-grail-check.mjs');
});

test('workflows are structured for PR check-only and main release/Pages deploys', async () => {
  const update = await readFile(path.join(ROOT, '.github', 'workflows', 'update.yml'), 'utf8');
  const pages = await readFile(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
  for (const [name, text] of [['update.yml', update], ['pages.yml', pages]]) {
    assert.ok(!/secrets\./.test(text), name + ' must not reference repository secrets');
    assert.ok(text.includes('permissions:'), name + ' must declare permissions');
  }
  assert.ok(update.includes('pull_request:'));
  assert.ok(update.includes('workflow_dispatch:'));
  assert.ok(update.includes('contents: write'));
  const verifyStart = update.indexOf('  verify:');
  const updateStart = update.indexOf('  update:');
  assert.ok(verifyStart >= 0 && updateStart > verifyStart, 'workflow has verify and update jobs');
  const verifyJob = update.slice(verifyStart, updateStart);
  const updateJob = update.slice(updateStart);
  assert.ok(verifyJob.includes('node scripts/validate.mjs'));
  assert.ok(verifyJob.includes('node scripts/validate-patch.mjs'));
  assert.ok(verifyJob.includes('node --test scripts/test.mjs'));
  assert.ok(verifyJob.includes('node scripts/build-site.mjs --out _site'));
  assert.ok(!verifyJob.includes('build.mjs --check'), 'PR verify must not fetch live upstream');
  assert.ok(updateJob.includes('node scripts/build-creators.mjs --check'), 'main/schedule update keeps the deterministic creator rebuild check');
  assert.ok(updateJob.includes('node scripts/build-creator-dist.mjs'), 'main/schedule update projects creator-only models.json and lite');
  assert.ok(updateJob.includes('node scripts/build-agents.mjs'), 'main/schedule update builds agents.json and agents.lite.json');
  assert.ok(updateJob.includes('node scripts/refresh-agents.mjs'), 'main/schedule update refreshes OpenSpec and FrontierHarness fixtures');
  assert.ok(updateJob.includes('gh issue create'), 'OpenSpec agent list changes open an issue');
  assert.ok(update.includes('gh release create'));
  assert.ok(update.includes('release-tag.mjs'));
  assert.ok(update.includes('checksums.mjs'));
  assert.ok(update.includes('release-notes.mjs'));
  assert.ok(update.includes('force_release=true is only allowed on the main branch'));
  assert.ok(update.includes('[ "${{ github.ref }}" = "refs/heads/main" ]'));
  assert.ok(pages.includes('workflow_run:'));
  assert.ok(pages.includes('workflows: ["Update model catalog"]'));
  assert.ok(pages.includes('head_repository.full_name == github.repository'));
  assert.ok(pages.includes("workflow_run.event == 'schedule'"));
  assert.ok(pages.includes('actions/configure-pages@v5'));
  assert.ok(pages.includes('actions/upload-pages-artifact@v3'));
  assert.ok(pages.includes('actions/deploy-pages@v4'));
  assert.ok(pages.includes('pages: write'));
  assert.ok(pages.includes('id-token: write'));
  assert.ok(pages.includes('environment:'));
  assert.ok(pages.includes('github-pages'));
  assert.ok(!pages.includes('gh-pages'));
  assert.ok(pages.includes('pnpm --prefix site-v2 build'));
  assert.ok(pages.includes('node scripts/build-site-v2.mjs --skip-build'));
  assert.ok(pages.includes('node scripts/verify-site-v2-artifact.mjs --dir _site-v2'));
  assert.ok(pages.includes('path: _site-v2'));
  assert.ok(!pages.includes('scripts/build-site.mjs'), 'Pages deploys site v2, not the v1 artifact');
  const verifier = await readFile(path.join(ROOT, 'scripts', 'verify-site-v2-artifact.mjs'), 'utf8');
  assert.ok(verifier.includes('search/index.html'));
  assert.ok(verifier.includes('calculator/index.html'));
  assert.ok(verifier.includes('404.html'));
  assert.ok(verifier.includes('site-data/search-index.json'));
  assert.ok(verifier.includes('site-data/catalog-meta.json'));
  assert.ok(verifier.includes('models.jixoai.com'));
  assert.ok(verifier.includes('https://github.com/jixoai/models-json/releases/latest/download'));
  assert.ok(verifier.includes('SHA256SUMS.txt'));
  assert.ok(verifier.includes('models-json-icons-svg.zip'));
  assert.ok(verifier.includes('models-json-icons-webp.zip'));
  assert.ok(verifier.includes('no client bundle references'));
});

test('session cost accumulates output into context and is convex across steps', () => {
  const model = normalizeModelConfig({
    id: 'session-kernel',
    provider: 'deepseek',
    currency: 'CNY',
    input: 1,
    output: 4,
    cacheRead: 0.02,
    maxContextTokens: 1_048_576,
  }, { custom: true }).model;

  const options = {
    contextK: 200,
    hitRatePct: 98,
    outPerTurnK: 4,
    displayCurrency: 'CNY',
    mode: 'auto',
  };
  const session = calcSessionCost(model, options);
  assert.equal(session.steps, 50);
  assertClose(session.totalCost, 0.99404);

  const exact = calcSessionCost(model, {
    ...options,
    contextK: 442,
    hitRatePct: 99.112232,
    outPerTurnK: 2.442087,
  });
  assertClose(exact.steps, 180.9927328551358, 9);
  assertClose(exact.totalCost, 2.9096451874891063, 9);

  // Direct per-step summation across a tier boundary (16K out -> 20 steps
  // for 320K context, crossing the 128K tier at step 8).
  const tiered = normalizeModelConfig({
    id: 'session-tiered',
    provider: 'deepseek',
    currency: 'CNY',
    input: 1,
    output: 4,
    cacheRead: 0.02,
    tiers: [{ minContextTokens: 128_000, baseline: { input: 2, output: 8, cacheRead: 0.04 } }],
  }, { custom: true }).model;
  const stepped = calcSessionCost(tiered, {
    ...options,
    contextK: 320,
    outPerTurnK: 16,
  });
  let direct = 0;
  for (let step = 0; step < stepped.steps; step += 1) {
    direct += calcModelCost(tiered, {
      ...options,
      contextK: step * 16,
      outPerTurnK: 16,
    }).metrics.totalCost;
  }
  assertClose(stepped.totalCost, direct, 9);
  assertClose(stepped.finalStepCost, calcModelCost(tiered, { ...options, contextK: 304 }).metrics.totalCost, 9);
  assertClose(stepped.averageContextK, 152, 9);
  assert.equal(stepped.startContextK, 0);
  assert.equal(stepped.endContextK, 320);

  const half = calcSessionCost(model, { ...options, contextK: 100 }).totalCost;
  const full = calcSessionCost(model, { ...options, contextK: 200 }).totalCost;
  assert.ok(full > 2 * half, 'cumulative session cost grows faster than linear');
  assert.ok(full < 4 * half, 'linear per-step output keeps growth below pure quadratic');

  const points = sampleSessionCurve(model, { hitRatePct: 98, outPerTurnK: 4 });
  assert.equal(points[0].x, 0);
  assert.equal(points[points.length - 1].x, 1048.576);
  let previousSlope = -Infinity;
  for (let index = 1; index < points.length; index += 1) {
    assert.ok(points[index].x > points[index - 1].x);
    assert.ok(points[index].y > points[index - 1].y);
    const slope = (points[index].y - points[index - 1].y) / (points[index].x - points[index - 1].x);
    assert.ok(slope > previousSlope, 'curve slope is monotonically increasing');
    previousSlope = slope;
  }

  // Screenshot reconciliation: 229 steps, 559,238 output tokens, 99.112232%
  // cache hit, off-peak CNY. Context is read before each step's output.
  const steps = 229;
  const outPerTurnK = 559238 / 1000 / steps;
  const hitRatePct = (100324608 / (100324608 + 898627)) * 100;
  const startContextK = (100324608 + 898627) / 1000 / steps - (outPerTurnK * (steps - 1)) / 2;
  const screenshot = calcSessionCost(model, {
    startContextK,
    steps,
    hitRatePct,
    outPerTurnK,
    displayCurrency: 'CNY',
  });
  assertClose(screenshot.totalCost, 5.14207116, 9);
  assertClose(screenshot.inputCost, 2.90511916, 9);
  assertClose(screenshot.outputCost, 2.236952, 9);
  assertClose(screenshot.averageContextK, 442.022860262, 8);
  assertClose(screenshot.endContextK, 722.86290393, 8);
  const implied = calcSessionCost(model, {
    contextK: 722.86290393,
    steps,
    hitRatePct,
    outPerTurnK,
    displayCurrency: 'CNY',
  });
  assertClose(implied.startContextK, startContextK, 8);
  assertClose(implied.totalCost, screenshot.totalCost, 8);
  // Explicit start/steps wins over a conflicting target context.
  assertClose(
    calcSessionCost(model, {
      startContextK,
      steps,
      hitRatePct,
      outPerTurnK,
      displayCurrency: 'CNY',
      contextK: 100,
    }).totalCost,
    screenshot.totalCost,
    9,
  );

  // Local FX override updates one pair without mutating the daily snapshot.
  const overridden = overrideRate(FX_RATES, 'USD', 'CNY', 7.2);
  assert.notEqual(FX_RATES.CNY, 7.2);
  assertClose(rateBetween('USD', 'CNY', overridden), 7.2, 10);
  assertClose(rateBetween('CNY', 'USD', overridden), 1 / 7.2, 10);
  assert.equal(overridden.EUR, FX_RATES.EUR);
  assert.deepEqual(fxPairFor('CNY', 'USD'), { from: 'CNY', to: 'USD' });
  assert.deepEqual(fxPairFor('CNY', 'CNY'), { from: 'USD', to: 'CNY' });
});

test('daily rate snapshot covers 17 currencies and powers cross-currency conversion', async () => {
  const snapshot = JSON.parse(await readFile(path.join(ROOT, 'site-v2', 'src', 'pricing', 'rates.json'), 'utf8'));
  assert.equal(snapshot.base, 'USD');
  assert.equal(snapshot.provider, 'exchangerate-api.com');
  assert.match(RATES_DATE, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(snapshot.fetchedAt, RATES_DATE);
  assert.equal(DISPLAY_CURRENCIES.length, 17);
  assert.deepEqual(Object.keys(snapshot.rates).sort(), [...DISPLAY_CURRENCIES].sort());
  assert.deepEqual(FX_RATES, snapshot.rates);
  for (const code of DISPLAY_CURRENCIES) {
    assert.ok(snapshot.rates[code] > 0, code + ' has a positive USD rate');
  }
  assert.equal(rateBetween('USD', 'CNY'), snapshot.rates.CNY);
  assertClose(rateBetween('CNY', 'USD'), 1 / snapshot.rates.CNY, 10);
  assertClose(convertCurrency(1, 'USD', 'EUR'), snapshot.rates.EUR, 10);
  assertClose(convertCurrency(1, 'CNY', 'USD'), 1 / snapshot.rates.CNY, 10);

  const model = normalizeModelConfig({ id: 'cny-fx', provider: 'deepseek', currency: 'CNY', input: 2, output: 8 }, { custom: true }).model;
  const real = calcModelCost(model, { contextK: 100, displayCurrency: 'USD' });
  const legacy = calcModelCost(model, { contextK: 100, displayCurrency: 'USD', fxRate: 7.2 });
  assertClose(real.money.miss, 2 / snapshot.rates.CNY, 10);
  assertClose(legacy.money.miss, 2 / 7.2, 10);
  assert.notEqual(real.money.miss, legacy.money.miss);

  const pages = await readFile(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
  assert.ok(pages.includes('node scripts/update-rates.mjs'));
});
