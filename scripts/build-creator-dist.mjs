#!/usr/bin/env node
// Project the creator-only aggregate catalog into the public schema-v1
// models.json / models.lite.json / CSV artifacts. dist/models.json is no
// longer the 10k deployer catalog: every row comes from the creator-only
// catalog, and lite is selected from that creator-only set.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeColumnsSidecar, serializeCsvForCatalog } from './lib/csv.mjs';
import { DEFAULT_CONFIG_PATH, buildLiteCatalog, loadMainstreamConfig } from './lib/lite.mjs';
import { KINDS, SUBCATEGORIES } from './build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const CREATOR_CATALOG = path.join(DIST, 'creators', 'catalog.json');
const SCHEMA_URL = 'https://raw.githubusercontent.com/jixoai/models-json/main/schema/v1/models-catalog.schema.json';

function cleanPriceLine(line) {
  if (!line || typeof line !== 'object') return line;
  return Object.fromEntries(
    Object.entries(line).filter(([, value]) => typeof value === 'number' && Number.isFinite(value) && value >= 0),
  );
}

function projectModel(model) {
  const pricing = model.pricing;
  const rawBaseline = pricing.baseline === undefined ? null : pricing.baseline;
  const baseline = rawBaseline === null ? null : cleanPriceLine(rawBaseline);
  const source = model.capabilities;
  const capabilities = {
    modalities: source.modalities,
    contextWindow: source.contextWindow ?? null,
    maxOutput: source.maxOutput ?? null,
    reasoning: source.reasoning,
    toolCall: source.toolCall,
    structuredOutput: source.structuredOutput,
    ...(typeof source.webSearch === 'boolean' ? { webSearch: source.webSearch } : {}),
    ...(typeof source.systemMessages === 'boolean' ? { systemMessages: source.systemMessages } : {}),
    ...(typeof source.midConversationSystemMessages === 'boolean'
      ? { midConversationSystemMessages: source.midConversationSystemMessages }
      : {}),
    ...(Array.isArray(source.reasoningModes) && source.reasoningModes.length > 0
      ? { reasoningModes: source.reasoningModes.slice() }
      : {}),
    ...(source.reasoningEffort && typeof source.reasoningEffort === 'object'
      ? {
          reasoningEffort: {
            values: Array.isArray(source.reasoningEffort.values) ? source.reasoningEffort.values.slice() : [],
            ...(typeof source.reasoningEffort.default === 'string'
              ? { default: source.reasoningEffort.default }
              : {}),
            ...(typeof source.reasoningEffort.mandatory === 'boolean'
              ? { mandatory: source.reasoningEffort.mandatory }
              : {}),
          },
        }
      : {}),
    ...(source.reasoningBudget && typeof source.reasoningBudget === 'object'
      ? {
          reasoningBudget: {
            ...(Number.isInteger(source.reasoningBudget.min) ? { min: source.reasoningBudget.min } : {}),
            ...(Number.isInteger(source.reasoningBudget.max) ? { max: source.reasoningBudget.max } : {}),
          },
        }
      : {}),
    attachment: source.attachment,
    temperature: source.temperature,
    openWeights: source.openWeights,
    knowledgeCutoff: source.knowledgeCutoff ?? null,
    releaseDate: source.releaseDate ?? null,
    lastUpdated: source.lastUpdated ?? null,
    status: source.status ?? null,
  };
  const projectedPricing = {
    currency: pricing.currency === 'CNY' ? 'CNY' : 'USD',
    unit: 'per_1m_tokens',
    baseline,
    tiers: (pricing.tiers || []).map((tier) => ({
      minContextTokens: tier.minContextTokens,
      baseline: cleanPriceLine(tier.baseline),
      source: tier.source,
    })),
    source: baseline === null
      ? null
      : pricing.source === 'openrouter'
        ? 'openrouter-models-json'
        : pricing.source === 'deepseek-official'
          ? 'deepseek-pricing'
          : pricing.source === 'moonshot-official'
            ? 'moonshot-pricing'
            : 'models.dev',
  };
  return {
    provider: model.provider,
    id: model.id,
    displayName: model.displayName,
    family: model.family ?? null,
    ...(typeof model.avgCacheHitRatePct === 'number'
      ? { avgCacheHitRatePct: model.avgCacheHitRatePct }
      : {}),
    kind: model.kind,
    subcategories: model.subcategories || [],
    capabilities,
    pricing: projectedPricing,
    sources: model.sources,
  };
}

export function projectCreatorCatalog(creatorCatalog) {
  const sources = creatorCatalog.sources
    .filter((source) => ['models.dev', 'openrouter', 'deepseek-pricing', 'moonshot-pricing'].includes(source.id))
    .map((source) => ({
      id: source.id,
      url: source.url,
      status: 'available',
      ...(source.sha256 ? { sha256: source.sha256 } : {}),
      ...(source.bytes ? { bytes: source.bytes } : {}),
      license: source.license ?? null,
      licenseUrl: source.licenseUrl ?? null,
      ...(source.note ? { note: source.note } : {}),
    }));
  return {
    $schema: SCHEMA_URL,
    schemaVersion: '1',
    sources,
    taxonomy: {
      kinds: KINDS.map((kind) => ({ kind, subcategories: SUBCATEGORIES[kind].slice() })),
      deferredPolicy: creatorCatalog.taxonomy.deferredPolicy,
    },
    providers: creatorCatalog.providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      ...(provider.api ? { api: provider.api } : {}),
      ...(provider.doc ? { doc: provider.doc } : {}),
      ...(provider.npm ? { npm: provider.npm } : {}),
      env: provider.env || [],
    })),
    models: creatorCatalog.creators.flatMap((creator) => creator.models).map(projectModel),
  };
}

export async function buildCreatorDist({ root = ROOT } = {}) {
  const creatorCatalog = JSON.parse(await readFile(path.join(root, path.relative(ROOT, CREATOR_CATALOG)), 'utf8'));
  const config = await loadMainstreamConfig(path.join(root, DEFAULT_CONFIG_PATH));
  const catalog = projectCreatorCatalog(creatorCatalog);
  const liteCatalog = buildLiteCatalog(catalog, {
    asOf: creatorCatalog.asOf,
    config,
    configPath: DEFAULT_CONFIG_PATH,
  });
  return {
    catalog,
    liteCatalog,
    full: JSON.stringify(catalog, null, 2) + '\n',
    lite: JSON.stringify(liteCatalog, null, 2) + '\n',
    csv: serializeCsvForCatalog(catalog),
    liteCsv: serializeCsvForCatalog(liteCatalog),
    columns: serializeColumnsSidecar(),
  };
}

async function main() {
  const built = await buildCreatorDist();
  await writeFile(path.join(DIST, 'models.json'), built.full);
  await writeFile(path.join(DIST, 'models.lite.json'), built.lite);
  await writeFile(path.join(DIST, 'models.csv'), built.csv);
  await writeFile(path.join(DIST, 'models.lite.csv'), built.liteCsv);
  await writeFile(path.join(DIST, 'models.csv.columns.json'), built.columns);
  console.log(
    'wrote creator-only models.json (' + built.catalog.providers.length + ' providers, ' +
    built.catalog.models.length + ' models) and models.lite.json (' +
    built.liteCatalog.providers.length + ' providers, ' + built.liteCatalog.models.length +
    ' models, asOf ' + built.liteCatalog.asOf + ')',
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
