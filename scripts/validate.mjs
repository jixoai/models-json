#!/usr/bin/env node
// Validate a built catalog against the versioned JSON Schema and the semantic
// invariants the schema cannot express (cross references, taxonomy relations,
// tier ordering, pricing/source coherence).

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './lib/json-schema-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CATALOG = path.join(ROOT, 'dist', 'models.json');
const DEFAULT_SCHEMA = path.join(ROOT, 'schema', 'v1', 'models-catalog.schema.json');

const KINDS = ['llm', 'realtime', 'image', 'audio', 'embedding', 'systemone', 'video'];
const SUBCATEGORIES_BY_KIND = {
  llm: ['chat', 'reasoning', 'code', 'vision'],
  realtime: ['voice'],
  image: ['t2i', 'i2i'],
  audio: ['asr', 'tts'],
  embedding: ['text'],
  systemone: ['moderation', 'guardrail', 'classification', 'rerank', 'scoring'],
  video: ['t2v', 'i2v'],
};
const SOURCE_IDS = ['models.dev', 'openrouter-models-json'];

function parseArgs(argv) {
  const args = { catalog: DEFAULT_CATALOG, schema: DEFAULT_SCHEMA, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--catalog') {
      index += 1;
      if (!argv[index]) throw new Error('--catalog requires a path');
      args.catalog = path.resolve(argv[index]);
    } else if (arg === '--schema') {
      index += 1;
      if (!argv[index]) throw new Error('--schema requires a path');
      args.schema = path.resolve(argv[index]);
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  return args;
}

function checkUnique(errors, values, label) {
  const seen = new Set();
  for (const value of values) {
    if (seen.has(value)) errors.push({ path: label, message: 'duplicate value: ' + value });
    seen.add(value);
  }
}

function semanticChecks(catalog, errors) {
  const providers = Array.isArray(catalog.providers) ? catalog.providers : [];
  const models = Array.isArray(catalog.models) ? catalog.models : [];

  checkUnique(errors, providers.map((provider) => provider.id), '/providers');
  checkUnique(errors, models.map((model) => model.provider + '/' + model.id), '/models');

  const providerIds = new Set(providers.map((provider) => provider.id));
  for (const model of models) {
    if (!providerIds.has(model.provider)) {
      errors.push({
        path: '/models/' + model.provider + '/' + model.id,
        message: 'provider is not declared in providers[]',
      });
    }
    if (!KINDS.includes(model.kind)) continue;
    const allowed = new Set(SUBCATEGORIES_BY_KIND[model.kind]);
    for (const subcategory of model.subcategories || []) {
      if (!allowed.has(subcategory)) {
        errors.push({
          path: '/models/' + model.provider + '/' + model.id + '/subcategories',
          message: 'subcategory "' + subcategory + '" does not belong to kind "' + model.kind + '"',
        });
      }
    }
    if (!Array.isArray(model.sources) || model.sources.length === 0) {
      errors.push({
        path: '/models/' + model.provider + '/' + model.id + '/sources',
        message: 'at least one provenance source is required',
      });
    } else {
      for (const sourceId of model.sources) {
        if (!SOURCE_IDS.includes(sourceId)) {
          errors.push({
            path: '/models/' + model.provider + '/' + model.id + '/sources',
            message: 'unknown source id: ' + sourceId,
          });
        }
      }
    }

    const pricing = model.pricing;
    if (!pricing || typeof pricing !== 'object') continue;
    const hasBaseline = pricing.baseline !== null && typeof pricing.baseline === 'object';
    if (!hasBaseline) {
      if (pricing.source !== null) {
        errors.push({
          path: '/models/' + model.provider + '/' + model.id + '/pricing/source',
          message: 'source must be null when baseline is null',
        });
      }
      if (Array.isArray(pricing.tiers) && pricing.tiers.length > 0) {
        errors.push({
          path: '/models/' + model.provider + '/' + model.id + '/pricing/tiers',
          message: 'tiers require a baseline',
        });
      }
    } else if (pricing.source === null) {
      errors.push({
        path: '/models/' + model.provider + '/' + model.id + '/pricing/source',
        message: 'a non-null baseline requires a source',
      });
    }
    let previous = -1;
    for (const [index, tier] of (pricing.tiers || []).entries()) {
      if (tier.minContextTokens <= previous) {
        errors.push({
          path: '/models/' + model.provider + '/' + model.id + '/pricing/tiers/' + index,
          message: 'tier thresholds must be strictly ascending',
        });
      }
      previous = tier.minContextTokens;
      if (!SOURCE_IDS.includes(tier.source)) {
        errors.push({
          path: '/models/' + model.provider + '/' + model.id + '/pricing/tiers/' + index + '/source',
          message: 'unknown tier source',
        });
      }
      if (!tier.baseline || typeof tier.baseline !== 'object' || Object.keys(tier.baseline).length === 0) {
        errors.push({
          path: '/models/' + model.provider + '/' + model.id + '/pricing/tiers/' + index + '/baseline',
          message: 'tier baseline must be a non-empty price line',
        });
      }
    }
  }

  if (catalog.taxonomy && Array.isArray(catalog.taxonomy.kinds)) {
    const kinds = catalog.taxonomy.kinds.map((entry) => entry.kind);
    if (kinds.join('|') !== KINDS.join('|')) {
      errors.push({ path: '/taxonomy/kinds', message: 'taxonomy kinds must be the seven Keel kinds in order' });
    }
    for (const entry of catalog.taxonomy.kinds) {
      const expected = SUBCATEGORIES_BY_KIND[entry.kind];
      if (!expected) continue;
      if (JSON.stringify(entry.subcategories) !== JSON.stringify(expected)) {
        errors.push({
          path: '/taxonomy/kinds/' + entry.kind,
          message: 'subcategories must equal the first-class vocabulary for this kind',
        });
      }
    }
  }

  const sources = Array.isArray(catalog.sources) ? catalog.sources : [];
  checkUnique(errors, sources.map((source) => source.id), '/sources');
  for (const source of sources) {
    if (source.status === 'available' && typeof source.sha256 !== 'string') {
      errors.push({ path: '/sources/' + source.id, message: 'available source must record a sha256 digest' });
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node scripts/validate.mjs [--catalog <path>] [--schema <path>]');
    return;
  }
  const schema = JSON.parse(await readFile(args.schema, 'utf8'));
  const catalog = JSON.parse(await readFile(args.catalog, 'utf8'));
  const errors = validate(schema, catalog, { pointer: '' }).map((error) => ({
    path: error.path,
    message: error.message,
  }));
  semanticChecks(catalog, errors);

  if (errors.length > 0) {
    console.error('catalog validation failed with ' + errors.length + ' error(s):');
    for (const error of errors.slice(0, 50)) {
      console.error('  ' + error.path + ': ' + error.message);
    }
    if (errors.length > 50) console.error('  ... and ' + (errors.length - 50) + ' more');
    process.exitCode = 1;
    return;
  }

  const kinds = {};
  let baselineMissing = 0;
  let tiered = 0;
  for (const model of catalog.models) {
    kinds[model.kind] = (kinds[model.kind] || 0) + 1;
    if (model.pricing.baseline === null) baselineMissing += 1;
    if (model.pricing.tiers.length > 0) tiered += 1;
  }
  const sources = catalog.sources.map((source) => source.id + ':' + source.status).join(', ');
  console.log(
    'catalog ok: schemaVersion=' + catalog.schemaVersion +
    ', providers=' + catalog.providers.length +
    ', models=' + catalog.models.length +
    ', kinds=' + JSON.stringify(kinds) +
    ', baselineMissing=' + baselineMissing +
    ', tiered=' + tiered +
    ', sources=' + sources,
  );
}

main().catch((error) => {
  console.error('validation failed: ' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
