// Unit tests for the dependency-free build/test machinery.
// Run with: node --test scripts/test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

test('schema validator accepts the committed catalog and rejects drift', async () => {
  const schema = JSON.parse(await readFile(path.join(ROOT, 'schema', 'v1', 'models-catalog.schema.json'), 'utf8'));
  const catalog = JSON.parse(await readFile(path.join(ROOT, 'dist', 'models.json'), 'utf8'));
  assert.deepEqual(validate(schema, catalog), []);

  const broken = structuredClone(catalog);
  broken.models[0].kind = 'not-a-kind';
  broken.models[0].pricing.baseline = { input: -1 };
  const errors = validate(schema, broken);
  assert.ok(errors.some((error) => error.path === '/models/0/kind'));
  assert.ok(errors.some((error) => error.path === '/models/0/pricing/baseline'));
});

test('patch schema accepts the example patch', async () => {
  const schema = JSON.parse(await readFile(path.join(ROOT, 'schema', 'v1', 'patch.schema.json'), 'utf8'));
  const patch = JSON.parse(await readFile(path.join(ROOT, 'patches', 'example.patch.json'), 'utf8'));
  assert.deepEqual(validate(schema, patch), []);
});
