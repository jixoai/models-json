#!/usr/bin/env node
// Validate built catalog artifacts against the versioned JSON Schema, the
// semantic invariants the schema cannot express, the lite-selection contract,
// and the RFC 4180 CSV projection.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './lib/json-schema-lite.mjs';
import {
  buildColumnsSidecar,
  COLUMN_NAMES,
  validateCsvText,
} from './lib/csv.mjs';
import {
  DEFAULT_CONFIG_PATH,
  diffLiteSelection,
  findMissingMainstreamProviders,
  loadMainstreamConfig,
} from './lib/lite.mjs';
import { validateCreatorArtifact, validateCreatorCatalog } from './build-creators.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DEFAULTS = {
  catalog: path.join(DIST, 'models.json'),
  schema: path.join(ROOT, 'schema', 'v1', 'models-catalog.schema.json'),
  lite: path.join(DIST, 'models.lite.json'),
  csv: path.join(DIST, 'models.csv'),
  liteCsv: path.join(DIST, 'models.lite.csv'),
  columns: path.join(DIST, 'models.csv.columns.json'),
  config: path.join(ROOT, DEFAULT_CONFIG_PATH),
  creators: path.join(DIST, 'creators', 'deepseek.json'),
  creatorSchema: path.join(ROOT, 'schema', 'creator', 'v1', 'deepseek.schema.json'),
  creatorCatalog: path.join(DIST, 'creators', 'catalog.json'),
  creatorCatalogSchema: path.join(ROOT, 'schema', 'creator', 'v2', 'catalog.schema.json'),
};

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
const SOURCE_IDS = ['models.dev', 'openrouter-models-json', 'openrouter', 'deepseek-pricing', 'moonshot-pricing'];

function parseArgs(argv) {
  const args = { ...DEFAULTS, help: false };
  const flags = {
    '--catalog': 'catalog',
    '--schema': 'schema',
    '--lite': 'lite',
    '--csv': 'csv',
    '--lite-csv': 'liteCsv',
    '--columns': 'columns',
    '--config': 'config',
    '--creators': 'creators',
    '--creator-schema': 'creatorSchema',
    '--creator-catalog': 'creatorCatalog',
    '--creator-catalog-schema': 'creatorCatalogSchema',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (Object.prototype.hasOwnProperty.call(flags, arg)) {
      index += 1;
      if (!argv[index]) throw new Error(arg + ' requires a path');
      args[flags[arg]] = path.resolve(argv[index]);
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

function prefixErrors(errors, prefix) {
  return errors.map((error) => ({
    path: prefix + (error.path || ''),
    message: error.message,
  }));
}

function displayConfigPath(configPath) {
  const relative = path.relative(ROOT, configPath);
  if (relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/');
  }
  return configPath;
}

function checkLiteSubset(full, lite, errors) {  const fullModels = new Map();
  for (const model of full.models || []) fullModels.set(model.provider + '/' + model.id, JSON.stringify(model));
  for (const model of lite.models || []) {
    const key = model.provider + '/' + model.id;
    if (!fullModels.has(key)) {
      errors.push({ path: '/lite/models/' + key, message: 'lite model is not present in the full catalog' });
    } else if (fullModels.get(key) !== JSON.stringify(model)) {
      errors.push({ path: '/lite/models/' + key, message: 'lite model differs from the full catalog entry' });
    }
  }
  const fullProviders = new Map();
  for (const provider of full.providers || []) fullProviders.set(provider.id, JSON.stringify(provider));
  for (const provider of lite.providers || []) {
    if (!fullProviders.has(provider.id)) {
      errors.push({ path: '/lite/providers/' + provider.id, message: 'lite provider is not present in the full catalog' });
    } else if (fullProviders.get(provider.id) !== JSON.stringify(provider)) {
      errors.push({ path: '/lite/providers/' + provider.id, message: 'lite provider differs from the full catalog entry' });
    }
  }
  if (JSON.stringify(full.sources) !== JSON.stringify(lite.sources)) {
    errors.push({ path: '/lite/sources', message: 'lite sources must match the full catalog sources' });
  }
  if (JSON.stringify(full.taxonomy) !== JSON.stringify(lite.taxonomy)) {
    errors.push({ path: '/lite/taxonomy', message: 'lite taxonomy must match the full catalog taxonomy' });
  }
}

function addCsvErrors(errors, filename, validation) {
  for (const issue of validation.errors) {
    let issuePath = '/' + filename;
    if (issue.row !== null && issue.row !== undefined) issuePath += '/row/' + issue.row;
    if (issue.column !== null && issue.column !== undefined) issuePath += '/' + issue.column;
    errors.push({ path: issuePath, message: issue.message });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node scripts/validate.mjs [--catalog <path>] [--schema <path>] [--lite <path>] ' +
      '[--csv <path>] [--lite-csv <path>] [--columns <path>] [--config <path>] ' +
      '[--creators <path>] [--creator-schema <path>] [--creator-catalog <path>] ' +
      '[--creator-catalog-schema <path>]',
    );
    return;
  }
  const [schemaText, catalogText, liteText, csvText, liteCsvText, columnsText] = await Promise.all([
    readFile(args.schema, 'utf8'),
    readFile(args.catalog, 'utf8'),
    readFile(args.lite, 'utf8'),
    readFile(args.csv, 'utf8'),
    readFile(args.liteCsv, 'utf8'),
    readFile(args.columns, 'utf8'),
  ]);
  const [creatorSchemaText, creatorText] = await Promise.all([
    readFile(args.creatorSchema, 'utf8'),
    readFile(args.creators, 'utf8'),
  ]);
  const [creatorCatalogSchemaText, creatorCatalogText] = await Promise.all([
    readFile(args.creatorCatalogSchema, 'utf8'),
    readFile(args.creatorCatalog, 'utf8'),
  ]);
  const schema = JSON.parse(schemaText);
  const catalog = JSON.parse(catalogText);
  const lite = JSON.parse(liteText);
  const columnsSidecar = JSON.parse(columnsText);
  const creatorSchema = JSON.parse(creatorSchemaText);
  const creator = JSON.parse(creatorText);
  const creatorCatalogSchema = JSON.parse(creatorCatalogSchemaText);
  const creatorCatalog = JSON.parse(creatorCatalogText);
  const config = await loadMainstreamConfig(args.config);

  const errors = [];
  for (const error of validate(schema, catalog, { pointer: '' })) {
    errors.push({ path: error.path, message: error.message });
  }
  semanticChecks(catalog, errors);
  for (const error of validateCreatorArtifact(creator, creatorSchema)) {
    errors.push({
      path: '/creators/deepseek.json' + (error.path || ''),
      message: error.message,
    });
  }
  for (const error of validateCreatorCatalog(creatorCatalog, creatorCatalogSchema)) {
    errors.push({
      path: '/creators/catalog.json' + (error.path || ''),
      message: error.message,
    });
  }
  if (Object.prototype.hasOwnProperty.call(catalog, 'asOf') || Object.prototype.hasOwnProperty.call(catalog, 'selection')) {
    errors.push({ path: '/asOf', message: 'full catalog must not include lite-only asOf/selection metadata' });
  }

  for (const error of validate(schema, lite, { pointer: '' })) {
    errors.push({ path: '/lite' + (error.path || ''), message: error.message });
  }
  const liteSemanticErrors = [];
  semanticChecks(lite, liteSemanticErrors);
  errors.push(...prefixErrors(liteSemanticErrors, '/lite'));
  if (!Object.prototype.hasOwnProperty.call(lite, 'asOf')) {
    errors.push({ path: '/lite/asOf', message: 'lite catalog must include an explicit asOf date' });
  }
  if (!Object.prototype.hasOwnProperty.call(lite, 'selection')) {
    errors.push({ path: '/lite/selection', message: 'lite catalog must include selection metadata' });
  }
  checkLiteSubset(catalog, lite, errors);
  if (lite.asOf && lite.selection) {
    try {
      const differences = diffLiteSelection(catalog, lite, config, displayConfigPath(args.config));
      for (const difference of differences) {
        errors.push({ path: '/lite/selection', message: difference });
      }
    } catch (error) {
      errors.push({ path: '/lite/selection', message: error.message });
    }
  }
  for (const id of findMissingMainstreamProviders(config, catalog)) {
    errors.push({
      path: '/config/mainstream-providers.json',
      message: 'mainstream provider id missing from catalog.providers: ' + id,
    });
  }

  if (JSON.stringify(columnsSidecar) !== JSON.stringify(buildColumnsSidecar())) {
    errors.push({
      path: '/models.csv.columns.json',
      message: 'column sidecar differs from the documented column contract (run scripts/build.mjs)',
    });
  }
  if (JSON.stringify(columnsSidecar.columns && columnsSidecar.columns.map((column) => column.name)) !== JSON.stringify(COLUMN_NAMES)) {
    errors.push({ path: '/models.csv.columns.json/columns', message: 'column names/order drift from scripts/lib/csv.mjs' });
  }

  const fullCsvValidation = validateCsvText(csvText, catalog);
  addCsvErrors(errors, path.basename(args.csv), fullCsvValidation);
  const liteCsvValidation = validateCsvText(liteCsvText, lite);
  addCsvErrors(errors, path.basename(args.liteCsv), liteCsvValidation);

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
  console.log(
    'artifacts ok: liteProviders=' + lite.providers.length +
    ', liteModels=' + lite.models.length +
    ', asOf=' + lite.asOf +
    ', policy=' + lite.selection.policy +
    ', cutoff=' + (lite.selection.cutoffDate ?? 'none') +
    ', csvRows=' + fullCsvValidation.rowCount +
    ', liteCsvRows=' + liteCsvValidation.rowCount +
    ', csvColumns=' + columnsSidecar.columns.length +
    ', mainstreamProviders=' + config.ids.length,
  );
  console.log(
    'creator ok: ' + creator.models.length + ' active models' +
    ', providers=' + creator.providers.length +
    ', thirdPartyProviders=' + creator.audit.artifact.thirdPartyProviders +
    ', aliases=' + creator.audit.artifact.aliasesFolded +
    ', asOf=' + creator.asOf,
  );
  console.log(
    'creator catalog ok: ' + creatorCatalog.audit.creators + ' creators' +
    ', ' + creatorCatalog.audit.creatorsWithActiveModels + ' with active models' +
    ', models=' + creatorCatalog.audit.models +
    ', officialProviders=' + creatorCatalog.audit.providers +
    ', thirdPartyProviders=' + creatorCatalog.audit.thirdPartyProviders +
    ', asOf=' + creatorCatalog.asOf,
  );
}

main().catch((error) => {
  console.error('validation failed: ' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
