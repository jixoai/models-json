// Unit tests for the dependency-free build/test machinery.
// Run with: node --test scripts/test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
import { buildReleaseNotes } from './release-notes.mjs';
import { renderSite } from './build-site.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
  assert.equal(LITE.selection.cutoffDate, subtractMonthsIsoDate(LITE.asOf, LITE.selection.windowMonths));

  const broken = structuredClone(LITE);
  broken.selection.policy = 'something-else';
  const errors = validate(SCHEMA, broken);
  assert.ok(errors.some((error) => error.path === '/selection/policy'));
});

test('patch schema accepts the example patch', async () => {
  const patch = JSON.parse(await readFile(path.join(ROOT, 'patches', 'example.patch.json'), 'utf8'));
  assert.deepEqual(validate(PATCH_SCHEMA, patch), []);
});

test('mainstream config ids all exist in the snapshot; a typo fails loudly', () => {
  assert.equal(CONFIG.policy.name, 'mainstream-or-recent');
  assert.equal(CONFIG.policy.windowMonths, 12);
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
});

test('lite catalog is a strict subset of full and matches deterministic selection', () => {
  assert.ok(LITE.models.length > 0, 'lite catalog must not be empty');
  assert.ok(LITE.models.length < FULL.models.length, 'lite must be a strict subset of full');
  assert.ok(LITE.providers.length <= FULL.providers.length);
  assert.deepEqual(LITE.selection.mainstreamProviders, CONFIG.ids);
  assert.equal(LITE.selection.windowMonths, 12);
  assert.equal(LITE.selection.mainstreamConfig, DEFAULT_CONFIG_PATH);
  assert.equal(LITE.selection.policy, 'mainstream-or-recent');

  const fullModelIndex = new Map();
  for (const model of FULL.models) fullModelIndex.set(model.provider + '/' + model.id, model);
  const seen = new Set();
  for (const model of LITE.models) {
    const key = model.provider + '/' + model.id;
    assert.ok(!seen.has(key), 'duplicate lite model ' + key);
    seen.add(key);
    assert.ok(fullModelIndex.has(key), 'lite model missing from full: ' + key);
    assert.deepEqual(model, fullModelIndex.get(key), 'lite model differs from full: ' + key);
  }
  const fullProviderIndex = new Map(FULL.providers.map((provider) => [provider.id, provider]));
  for (const provider of LITE.providers) {
    assert.ok(fullProviderIndex.has(provider.id), 'lite provider missing from full: ' + provider.id);
    assert.deepEqual(provider, fullProviderIndex.get(provider.id));
  }
  assert.deepEqual(LITE.sources, FULL.sources);
  assert.deepEqual(LITE.taxonomy, FULL.taxonomy);
  assert.deepEqual(diffLiteSelection(FULL, LITE, CONFIG), []);

  // Every full model's membership must follow the documented rule.
  const mainstream = new Set(CONFIG.ids);
  const expectedKeys = [];
  for (const model of FULL.models) {
    const date = modelFreshnessDate(model);
    const included = mainstream.has(model.provider) || (date !== null && isWithinWindow(date, LITE.asOf, 12));
    if (included) expectedKeys.push(model.provider + '/' + model.id);
  }
  assert.deepEqual(
    LITE.models.map((model) => model.provider + '/' + model.id),
    expectedKeys,
  );
  assert.ok(LITE.models.some((model) => !mainstream.has(model.provider)), 'expected recent non-mainstream models in lite');
  const expectedSet = new Set(expectedKeys);
  assert.ok(
    FULL.models.some((model) => !mainstream.has(model.provider) && !expectedSet.has(model.provider + '/' + model.id)),
    'expected at least one old non-mainstream model excluded from lite',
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
    tag: 'v2026.12.16',
    assets: [
      { name: 'models.json', bytes: 123, sha256: 'a'.repeat(64) },
      { name: 'models.lite.json', bytes: 45, sha256: 'b'.repeat(64) },
    ],
  });
  assert.ok(notes.startsWith('# models-json v2026.12.16\n'));
  assert.ok(notes.includes('| Full (`models.json`) | ' + FULL.providers.length + ' | ' + FULL.models.length + ' |'));
  assert.ok(notes.includes('| Lite (`models.lite.json`) | ' + LITE.providers.length + ' | ' + LITE.models.length + ' |'));
  assert.ok(notes.includes('Lite selection: policy `mainstream-or-recent`, asOf `' + LITE.asOf + '`'));
  for (const source of FULL.sources) {
    assert.ok(notes.includes(source.id));
    if (source.sha256) assert.ok(notes.includes(source.sha256));
  }
  assert.ok(notes.includes('`' + 'a'.repeat(64) + '`'));
  assert.ok(notes.includes('models.lite.json'));
});

test('site build produces index.html + CNAME with links and no leftover tokens', () => {
  const site = renderSite({
    templateHtml: SITE_TEMPLATE,
    cname: SITE_CNAME,
    catalog: FULL,
    lite: LITE,
  });
  assert.equal(site.cname, 'models.jixoai.com\n');
  assert.ok(site.indexHtml.includes('<link rel="canonical" href="https://models.jixoai.com/">'));
  const releaseBase = 'https://github.com/jixoai/models-json/releases/latest/download/';
  for (const asset of [
    'models.json',
    'models.lite.json',
    'models.csv',
    'models.lite.csv',
    'models.csv.columns.json',
    'models-catalog.schema.json',
    'patch.schema.json',
    'SHA256SUMS.txt',
  ]) {
    assert.ok(site.indexHtml.includes(releaseBase + asset), 'absolute release link for ' + asset);
  }
  assert.ok(!/(?:href|src)="\/releases\//.test(site.indexHtml), 'no root-relative /releases links');
  assert.ok(!/(?:href|src)="\/releases\//.test(SITE_TEMPLATE), 'site template has no root-relative /releases links');
  assert.ok(site.indexHtml.includes('models-catalog.schema.json'));
  assert.ok(site.indexHtml.includes('https://github.com/jixoai/models-json/releases/latest'));
  assert.ok(!/\{\{[A-Z0-9_]+\}\}/.test(site.indexHtml), 'no unreplaced template tokens');
  assert.ok(site.indexHtml.includes(String(FULL.models.length)));
  assert.ok(site.indexHtml.includes(String(LITE.models.length)));
  assert.ok(site.indexHtml.includes(LITE.asOf));
  assert.throws(
    () => renderSite({ templateHtml: SITE_TEMPLATE, cname: 'wrong.example.com', catalog: FULL, lite: LITE }),
    /models\.jixoai\.com/,
  );
  assert.throws(
    () => renderSite({ templateHtml: SITE_TEMPLATE + '{{UNKNOWN_TOKEN}}', cname: SITE_CNAME, catalog: FULL, lite: LITE }),
    /unreplaced template token/,
  );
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
  assert.ok(update.includes('node scripts/build.mjs --check'));
  assert.ok(update.includes('gh release create'));
  assert.ok(update.includes('release-tag.mjs'));
  assert.ok(update.includes('checksums.mjs'));
  assert.ok(update.includes('release-notes.mjs'));
  assert.ok(update.includes('force_release=true is only allowed on the main branch'));
  assert.ok(update.includes('[ "${{ github.ref }}" = "refs/heads/main" ]'));
  assert.ok(pages.includes('workflow_run:'));
  assert.ok(pages.includes('workflows: ["Update model catalog"]'));
  assert.ok(pages.includes('https://github.com/jixoai/models-json/releases/latest/download'));
  assert.ok(pages.includes('root-relative /releases link found'));
  assert.ok(pages.includes('actions/configure-pages@v5'));
  assert.ok(pages.includes('actions/upload-pages-artifact@v3'));
  assert.ok(pages.includes('actions/deploy-pages@v4'));
  assert.ok(pages.includes('pages: write'));
  assert.ok(pages.includes('id-token: write'));
  assert.ok(pages.includes('environment:'));
  assert.ok(pages.includes('github-pages'));
  assert.ok(!pages.includes('gh-pages'));
  assert.ok(pages.includes('scripts/build-site.mjs'));
  assert.ok(pages.includes('models.jixoai.com'));
});
