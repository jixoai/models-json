#!/usr/bin/env node
// Build the additive creator-only DeepSeek artifact from committed fixtures.
//
// The official DeepSeek pricing page is the only price source. models.dev
// supplies identity (canonical_model_id), parameters and the official provider
// anchor; its cost fields are intentionally absent from the fixture and are
// never read. The output is a pure function of the fixture bytes and this code:
// no network, no wall-clock timestamps.
//
// The existing dist/models.json and dist/models.lite.json pipelines are not
// touched.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './lib/json-schema-lite.mjs';
import { MODELS_DEV_PRICE_FIELDS, priceLineFromFields } from './lib/price.mjs';
import {
  DEFERRED_POLICY,
  KINDS,
  SUBCATEGORIES,
  deriveSubcategories,
  kindFromModelsDevType,
  modalitiesFromRecord,
} from './build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(ROOT, 'dist', 'creators', 'deepseek.json');
const DEFAULT_CATALOG_OUT = path.join(ROOT, 'dist', 'creators', 'catalog.json');
const SCHEMA_PATH = path.join(ROOT, 'schema', 'creator', 'v1', 'deepseek.schema.json');
const CREATOR_CATALOG_SCHEMA_PATH = path.join(ROOT, 'schema', 'creator', 'v2', 'catalog.schema.json');
const CREATORS_CONFIG_PATH = path.join(ROOT, 'config', 'creators.json');
function latestDatedFixture(directory, prefix) {
  let names;
  try {
    names = readdirSync(directory);
  } catch {
    return null;
  }
  const matches = names
    .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
    .map((name) => ({ name, date: name.slice(prefix.length, -'.json'.length) }))
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return matches.length > 0 ? path.join(directory, matches[0].name) : null;
}

const OFFICIAL_PROVIDERS_FIXTURE =
  latestDatedFixture(path.join(ROOT, 'fixtures', 'creators'), 'models-dev-official-') ||
  path.join(ROOT, 'fixtures', 'creators', 'models-dev-official-2026-12-21.json');
const CREATOR_CATALOG_SCAN_FIXTURE = path.join(
  ROOT,
  'fixtures',
  'creators',
  'catalog-scan-2026-12-18.json',
);
const OPENROUTER_FIXTURE =
  latestDatedFixture(path.join(ROOT, 'fixtures', 'creators'), 'openrouter-') ||
  path.join(ROOT, 'fixtures', 'creators', 'openrouter-2026-12-21.json');
const OFFICIAL_FACTS_FIXTURE =
  latestDatedFixture(path.join(ROOT, 'fixtures', 'creators', 'deepseek'), 'deepseek-pricing-facts-') ||
  path.join(ROOT, 'fixtures', 'creators', 'deepseek', 'deepseek-pricing-facts-2026-12-21.json');
const MOONSHOT_OFFICIAL_MODELS_FIXTURE =
  latestDatedFixture(path.join(ROOT, 'fixtures', 'creators', 'moonshot'), 'moonshot-official-models-');
const MODELS_DEV_FIXTURE =
  latestDatedFixture(path.join(ROOT, 'fixtures', 'creators', 'deepseek'), 'models-dev-deepseek-') ||
  path.join(ROOT, 'fixtures', 'creators', 'deepseek', 'models-dev-deepseek-2026-12-21.json');
const CATALOG_SCAN_FIXTURE = path.join(
  ROOT,
  'fixtures',
  'creators',
  'deepseek',
  'catalog-scan-2026-12-17.json',
);
const CACHE_HIT_DEFAULTS_PATH = path.join(ROOT, 'config', 'cache-hit-defaults.json');

const SCHEMA_URL =
  'https://raw.githubusercontent.com/jixoai/models-json/main/schema/creator/v1/deepseek.schema.json';
const CREATOR_CATALOG_SCHEMA_URL =
  'https://raw.githubusercontent.com/jixoai/models-json/main/schema/creator/v2/catalog.schema.json';
const OFFICIAL_URL = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing';
const MODELS_DEV_URL = 'https://models.dev/api.json?type=all';
const EXPECTED_MODEL_IDS = ['deepseek-flash', 'deepseek-v4-pro'];
const EXPECTED_CANONICAL_IDS = {
  'deepseek-flash': 'deepseek/deepseek-v4.1-flash-1214',
  'deepseek-v4-pro': 'deepseek/deepseek-v4-pro-0813',
};
const EXPECTED_ALIASES = {
  'deepseek-flash': ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'],
  'deepseek-v4-pro': [],
};
const EXPECTED_CONTEXT_WINDOW = 1048576;
const EXPECTED_MAX_OUTPUT = 393216;
const EXPECTED_VERSIONS = {
  'deepseek-flash': 'DeepSeek-V4.1-Flash-1214',
  'deepseek-v4-pro': 'DeepSeek-V4-Pro-0813',
};
const EXPECTED_PEAK_WINDOW = {
  timezone: 'UTC',
  days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  ranges: [
    { start: '01:00', end: '04:00' },
    { start: '06:00', end: '10:00' },
  ],
  excludes: 'Chinese public holidays',
};
const MOONSHOT_PRICING_LICENSE =
  'Moonshot AI API Docs and Kimi K3.2 Flash guide. Only factual values (prices, limits, capabilities, availability note) are recorded with the source URL; the page text is not included or redistributed. Upstream terms continue to apply.';
const DEEPSEEK_PRICING_LICENSE =
  'DeepSeek API Docs. Only factual values (prices, limits, peak window) are recorded with the source URL; the page text is not included or redistributed. Upstream terms continue to apply.';
const CREATOR_CATALOG_ICONS_NOTE =
  'iconName is the creator mark only. It is resolved from the creator registry and never from the provider. No provider-logo fallback. Icon assets and /icons/ are later slices; AVIF remains experimental.';
const THIRD_PARTY_PROVIDER_EXAMPLES = [
  '302ai',
  'openrouter',
  'amazon-bedrock',
  'google-vertex',
  'azure',
  'fireworks-ai',
  'siliconflow',
];
// The aggregate artifact intentionally does not echo deployer names: the
// reseller list is validation-only so the creator-only data has no "302ai"
// model attribution, even in audit metadata.

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(label + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

function assertDeepEqual(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(label + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

/**
 * Validate the minimal official-pricing facts fixture. The fixture records
 * values and the source reference only; no page markup or full page text is
 * stored or redistributed.
 */
export function validateOfficialFacts(facts) {
  if (!facts || typeof facts !== 'object') throw new Error('official facts fixture is missing');
  assertEqual(facts.sourceUrl, OFFICIAL_URL, 'official sourceUrl');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(facts.retrievedAt || ''))) {
    throw new Error('official facts fixture is missing retrievedAt');
  }
  if (!/^[a-f0-9]{64}$/.test(facts.officialPageSha256)) {
    throw new Error('official page sha256 is missing or invalid');
  }
  if (!Number.isInteger(facts.officialPageBytes) || facts.officialPageBytes <= 0) {
    throw new Error('official page bytes are missing or invalid');
  }
  assertEqual(facts.currency, 'CNY', 'currency');
  assertEqual(facts.contextWindow, EXPECTED_CONTEXT_WINDOW, 'contextWindow');
  assertEqual(facts.maxOutput, EXPECTED_MAX_OUTPUT, 'maxOutput');
  if (typeof facts.currencyAssumption !== 'string' || facts.currencyAssumption.length === 0) {
    throw new Error('official facts fixture is missing currencyAssumption');
  }
  const contextM = Number(String(facts.officialLabels?.context).match(/^(\d+)M$/)?.[1]);
  if (!Number.isFinite(contextM) || contextM * 1024 * 1024 !== facts.contextWindow) {
    throw new Error('official context label does not match the fact value');
  }
  const outputK = Number(String(facts.officialLabels?.maxOutput).match(/(\d+)K/)?.[1]);
  if (!Number.isFinite(outputK) || outputK * 1024 !== facts.maxOutput) {
    throw new Error('official max-output label does not match the fact value');
  }

  const policy = facts.peakPolicy;
  if (!policy || typeof policy !== 'object') {
    throw new Error('official facts fixture is missing the peak window');
  }
  assertEqual(policy.timezone, EXPECTED_PEAK_WINDOW.timezone, 'peak timezone');
  assertDeepEqual(policy.days, EXPECTED_PEAK_WINDOW.days, 'peak days');
  assertDeepEqual(policy.ranges, EXPECTED_PEAK_WINDOW.ranges, 'peak ranges');
  assertEqual(policy.excludes, EXPECTED_PEAK_WINDOW.excludes, 'peak holiday exclusion');

  const modelIds = (facts.models || []).map((model) => model.id).sort();
  assertDeepEqual(modelIds, EXPECTED_MODEL_IDS.slice().sort(), 'official model ids');
  for (const model of facts.models) {
    assertEqual(model.version, EXPECTED_VERSIONS[model.id], 'official version ' + model.id);
    if (typeof model.vision !== 'boolean') {
      throw new Error('official vision flag missing for ' + model.id);
    }
    assertEqual(model.jsonOutput, true, 'official Json Output ' + model.id);
    assertEqual(model.toolCalls, true, 'official Tool Calls ' + model.id);
    for (const category of ['cacheHit', 'input', 'output']) {
      const line = model.prices?.[category];
      if (!line) throw new Error('official prices missing for ' + model.id + ' ' + category);
      for (const tier of ['offPeak', 'peak']) {
        if (!Number.isFinite(line[tier]) || line[tier] < 0) {
          throw new Error(
            'official price is not a non-negative number for ' + model.id + ' ' + category + ' ' + tier,
          );
        }
      }
      if (Math.abs(line.peak - line.offPeak * 2) > 1e-9) {
        throw new Error('official peak price is not 2x off-peak for ' + model.id + ' ' + category);
      }
    }
  }
  return facts;
}

function groupModelsDevModels(modelsDev) {
  if (!modelsDev || !modelsDev.provider || modelsDev.provider.id !== 'deepseek') {
    throw new Error('models.dev fixture must contain the deepseek provider');
  }
  const groups = new Map();
  for (const [id, model] of Object.entries(modelsDev.models || {})) {
    const canonicalId = model.canonical_model_id;
    if (typeof canonicalId !== 'string' || !canonicalId.startsWith('deepseek/')) {
      throw new Error('models.dev model ' + id + ' has no deepseek canonical_model_id');
    }
    if (!groups.has(canonicalId)) groups.set(canonicalId, []);
    groups.get(canonicalId).push({ ...model, id });
  }
  return groups;
}

/**
 * Validate the Moonshot/Kimi official-models fixture. It records factual
 * values from the official pricing page and model guide, never page markup.
 */
export function validateOfficialModelsFacts(facts) {
  if (!facts || typeof facts !== 'object') throw new Error('official models fixture is missing');
  if (typeof facts.sourceUrl !== 'string' || !facts.sourceUrl.startsWith('https://')) {
    throw new Error('official models sourceUrl is missing or invalid');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(facts.retrievedAt || ''))) {
    throw new Error('official models fixture is missing retrievedAt');
  }
  if (!/^[a-f0-9]{64}$/.test(facts.pricingPageSha256)) {
    throw new Error('official models pricing page sha256 is missing or invalid');
  }
  if (!Number.isInteger(facts.pricingPageBytes) || facts.pricingPageBytes <= 0) {
    throw new Error('official models pricing page bytes are missing or invalid');
  }
  if (!/^[a-f0-9]{64}$/.test(facts.guideSha256)) {
    throw new Error('official models guide sha256 is missing or invalid');
  }
  if (!Number.isInteger(facts.guideBytes) || facts.guideBytes <= 0) {
    throw new Error('official models guide bytes are missing or invalid');
  }
  if (facts.currency !== 'USD') throw new Error('official models currency must be USD');
  if (!Array.isArray(facts.models) || facts.models.length === 0) {
    throw new Error('official models fixture has no models');
  }
  for (const model of facts.models) {
    if (typeof model.id !== 'string' || model.id === '') throw new Error('official model id is missing');
    if (!['active', 'beta', 'alpha'].includes(model.status)) {
      throw new Error('official model status is invalid for ' + model.id);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(model.releaseDate || ''))) {
      throw new Error('official model releaseDate is missing for ' + model.id);
    }
    if (!Number.isInteger(model.capabilities?.contextWindow) || model.capabilities.contextWindow <= 0) {
      throw new Error('official model contextWindow is missing for ' + model.id);
    }
    if (!Number.isInteger(model.capabilities?.maxOutput) || model.capabilities.maxOutput <= 0) {
      throw new Error('official model maxOutput is missing for ' + model.id);
    }
    if (!Array.isArray(model.capabilities?.modalities?.input) || !Array.isArray(model.capabilities?.modalities?.output)) {
      throw new Error('official model modalities are missing for ' + model.id);
    }
    for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) {
      const value = model.pricing?.[key];
      if (!Number.isFinite(value) || value < 0) {
        throw new Error('official model price is missing for ' + model.id + ' ' + key);
      }
    }
  }
  return facts;
}

function applyOfficialModelsFacts(pricing, capabilities, model, facts) {
  const official = facts.models.find((entry) => entry.id === model.id);
  if (!official) return null;
  pricing.currency = facts.currency;
  pricing.baseline = {
    input: official.pricing.input,
    output: official.pricing.output,
    cacheRead: official.pricing.cacheRead,
    cacheWrite: official.pricing.cacheWrite,
  };
  pricing.tiers = [];
  pricing.timeTiers = [];
  pricing.source = 'moonshot-official';
  pricing.sourceUrl = facts.sourceUrl;
  pricing.retrievedAt = facts.retrievedAt;
  pricing.sha256 = facts.pricingPageSha256;
  pricing.status = 'published';
  capabilities.modalities = {
    input: official.capabilities.modalities.input.slice(),
    output: official.capabilities.modalities.output.slice(),
  };
  capabilities.contextWindow = official.capabilities.contextWindow;
  capabilities.maxOutput = official.capabilities.maxOutput;
  capabilities.vision = official.capabilities.vision === true;
  capabilities.reasoning = official.capabilities.reasoning === true;
  capabilities.toolCall = official.capabilities.toolCall === true;
  capabilities.structuredOutput = official.capabilities.structuredOutput === true;
  if (typeof official.capabilities.webSearch === 'boolean') capabilities.webSearch = official.capabilities.webSearch;
  if (Array.isArray(official.capabilities.reasoningModes)) {
    capabilities.reasoningModes = official.capabilities.reasoningModes.filter((mode) => REASONING_MODE_VALUES.includes(mode));
    if (capabilities.reasoningModes.length === 0) delete capabilities.reasoningModes;
  }
  if (official.capabilities.reasoningEffort) {
    const effort = official.capabilities.reasoningEffort;
    const values = normalizeReasoningEffortValues(effort.values);
    if (values.length > 0) {
      capabilities.reasoningEffort = {
        values,
        ...(typeof effort.default === 'string' && values.includes(effort.default.toLowerCase())
          ? { default: effort.default.toLowerCase() }
          : {}),
        ...(typeof effort.mandatory === 'boolean' ? { mandatory: effort.mandatory } : {}),
      };
    }
  }
  capabilities.attachment = official.capabilities.attachment === true;
  capabilities.temperature = official.capabilities.temperature === true;
  capabilities.openWeights = official.capabilities.openWeights === true;
  capabilities.releaseDate = official.releaseDate;
  capabilities.lastUpdated = official.lastUpdated || official.releaseDate;
  capabilities.status = official.status;
  capabilities.source = 'moonshot-official';
  capabilities.sourceUrl = facts.guideUrl || facts.sourceUrl;
  capabilities.retrievedAt = facts.retrievedAt;
  capabilities.sha256 = facts.guideSha256;
  return official;
}

function buildOfficialModelsEntry({ creator, provider, facts, official }) {
  const modalities = {
    input: official.capabilities.modalities.input.slice(),
    output: official.capabilities.modalities.output.slice(),
  };
  const canonicalId = creator.canonicalNamespaces[0] + '/' + official.id;
  const capabilities = {
    modalities,
    contextWindow: official.capabilities.contextWindow,
    maxOutput: official.capabilities.maxOutput,
    vision: official.capabilities.vision === true,
    reasoning: official.capabilities.reasoning === true,
    toolCall: official.capabilities.toolCall === true,
    structuredOutput: official.capabilities.structuredOutput === true,
    ...(typeof official.capabilities.webSearch === 'boolean' ? { webSearch: official.capabilities.webSearch } : {}),
    attachment: official.capabilities.attachment === true,
    temperature: official.capabilities.temperature === true,
    openWeights: official.capabilities.openWeights === true,
    knowledgeCutoff: null,
    releaseDate: official.releaseDate,
    lastUpdated: official.lastUpdated || official.releaseDate,
    status: official.status,
    source: 'moonshot-official',
    sourceUrl: facts.guideUrl || facts.sourceUrl,
    retrievedAt: facts.retrievedAt,
    sha256: facts.guideSha256,
  };
  const officialModes = Array.isArray(official.capabilities.reasoningModes)
    ? official.capabilities.reasoningModes.filter((mode) => REASONING_MODE_VALUES.includes(mode))
    : [];
  if (officialModes.length > 0) capabilities.reasoningModes = officialModes;
  if (official.capabilities.reasoningEffort) {
    const effort = official.capabilities.reasoningEffort;
    const values = normalizeReasoningEffortValues(effort.values);
    if (values.length > 0) {
      capabilities.reasoningEffort = {
        values,
        ...(typeof effort.default === 'string' && values.includes(effort.default.toLowerCase())
          ? { default: effort.default.toLowerCase() }
          : {}),
        ...(typeof effort.mandatory === 'boolean' ? { mandatory: effort.mandatory } : {}),
      };
    }
  }
  const pricing = {
    currency: facts.currency,
    unit: 'per_1m_tokens',
    baseline: {
      input: official.pricing.input,
      output: official.pricing.output,
      cacheRead: official.pricing.cacheRead,
      cacheWrite: official.pricing.cacheWrite,
    },
    tiers: [],
    timeTiers: [],
    source: 'moonshot-official',
    sourceUrl: facts.sourceUrl,
    retrievedAt: facts.retrievedAt,
    sha256: facts.pricingPageSha256,
    status: 'published',
  };
  return {
    id: official.id,
    canonicalId,
    canonicalIdSource: 'official-provider-id',
    provider,
    displayName: official.displayName || official.id,
    family: official.family || null,
    kind: 'llm',
    subcategories: deriveSubcategories('llm', {
      modalities,
      reasoning: official.capabilities.reasoning === true,
    }),
    status: official.status,
    aliases: [],
    vendor: creator.vendor,
    iconName: creator.iconName,
    creator: creator.id,
    capabilities,
    pricing,
    sources: ['moonshot-pricing'],
    identitySource: {
      sourceId: 'moonshot-pricing',
      url: facts.guideUrl || facts.sourceUrl,
      retrievedAt: facts.retrievedAt,
      sha256: facts.guideSha256,
      bytes: facts.guideBytes,
    },
  };
}

function buildModel(canonicalId, rows, officialModel, provenance, avgCacheHitRatePct = null) {
  const activeRows = rows.filter((model) => model.status !== 'deprecated');
  if (activeRows.length !== 1) {
    throw new Error('canonical group ' + canonicalId + ' must have exactly one active row');
  }
  const active = activeRows[0];
  const aliases = rows
    .filter((model) => model.status === 'deprecated')
    .map((model) => model.id)
    .sort();
  assertEqual(active.id, officialModel.id, 'active model id');
  assertEqual(active.canonical_model_id, canonicalId, 'canonical id');
  assertEqual(active.limit.context, officialModel.contextWindow, 'contextWindow');
  assertEqual(active.limit.output, officialModel.maxOutput, 'maxOutput');
  assertEqual(active.limit.context, EXPECTED_CONTEXT_WINDOW, 'expected contextWindow');
  assertEqual(active.limit.output, EXPECTED_MAX_OUTPUT, 'expected maxOutput');

  const hasImage = (active.modalities?.input || []).includes('image');
  assertEqual(officialModel.vision, hasImage, 'official vision flag vs models.dev image modality');
  assertEqual(officialModel.jsonOutput, active.structured_output === true, 'official Json Output');
  assertEqual(officialModel.toolCalls, active.tool_call === true, 'official Tool Calls');

  const baseline = {
    input: officialModel.prices.input.offPeak,
    output: officialModel.prices.output.offPeak,
    cacheRead: officialModel.prices.cacheHit.offPeak,
    cacheWrite: null,
  };
  const peak = {
    input: officialModel.prices.input.peak,
    output: officialModel.prices.output.peak,
    cacheRead: officialModel.prices.cacheHit.peak,
    cacheWrite: null,
  };

  const capabilities = {
    modalities: {
      input: active.modalities.input.slice(),
      output: active.modalities.output.slice(),
    },
    contextWindow: active.limit.context,
    maxOutput: active.limit.output,
    vision: officialModel.vision,
    reasoning: active.reasoning === true,
    toolCall: active.tool_call === true,
    structuredOutput: active.structured_output === true,
    attachment: active.attachment === true,
    temperature: active.temperature === true,
    openWeights: active.open_weights === true,
    ...(active.knowledge ? { knowledgeCutoff: active.knowledge } : {}),
    releaseDate: active.release_date,
    lastUpdated: active.last_updated,
    source: 'deepseek-official+models.dev',
    sourceUrl: OFFICIAL_URL,
    retrievedAt: provenance.official.retrievedAt,
    sha256: provenance.official.sha256,
  };
  applyReasoningControls(capabilities, reasoningControlsFromModelsDev(active));

  const pricing = {
    currency: provenance.currency,
    unit: 'per_1m_tokens',
    baseline,
    timeTiers: [
      {
        id: 'off-peak',
        default: true,
        multiplier: 1,
        prices: baseline,
      },
      {
        id: 'peak',
        default: false,
        multiplier: 2,
        prices: peak,
        window: provenance.peakPolicy,
      },
    ],
    source: 'deepseek-official',
    sourceUrl: OFFICIAL_URL,
    retrievedAt: provenance.official.retrievedAt,
    sha256: provenance.official.sha256,
  };

  return {
    id: active.id,
    canonicalId,
    displayName: active.name,
    version: officialModel.version,
    aliases,
    family: active.family,
    ...(avgCacheHitRatePct !== null ? { avgCacheHitRatePct } : {}),
    kind: 'llm',
    subcategories: ['chat', 'reasoning', ...(officialModel.vision ? ['vision'] : [])],
    status: 'active',
    capabilities,
    pricing,
    identitySource: provenance.modelsDev,
  };
}

/**
 * Build the artifact object from fixture text and the digests of the exact
 * fixture bytes. Pure and deterministic.
 */
export function buildDeepSeekArtifact({
  officialFacts,
  modelsDev,
  modelsDevSha256,
  modelsDevBytes,
  catalogScan,
  cacheHitDefaults = {},
  root = ROOT,
}) {
  const facts = validateOfficialFacts(officialFacts);
  const groups = groupModelsDevModels(modelsDev);
  const officialById = new Map(
    facts.models.map((model) => [
      model.id,
      { ...model, contextWindow: facts.contextWindow, maxOutput: facts.maxOutput },
    ]),
  );
  assertEqual(facts.models.length, 2, 'official model count');

  const provenance = {
    official: {
      sourceId: 'deepseek-pricing',
      url: OFFICIAL_URL,
      retrievedAt: facts.retrievedAt,
      sha256: facts.officialPageSha256,
      bytes: facts.officialPageBytes,
    },
    modelsDev: {
      sourceId: 'models.dev',
      url: MODELS_DEV_URL,
      retrievedAt: String(modelsDev.retrievedAt || facts.retrievedAt),
      sha256: modelsDevSha256,
      bytes: modelsDevBytes,
    },
    peakPolicy: facts.peakPolicy,
    currency: facts.currency,
  };

  const models = [];
  for (const [canonicalId, rows] of groups) {
    const active = rows.find((model) => model.status !== 'deprecated');
    if (!active || !EXPECTED_MODEL_IDS.includes(active.id)) continue;
    const officialModel = officialById.get(active.id);
    if (!officialModel) throw new Error('official page has no column for ' + active.id);
    models.push(
      buildModel(
        canonicalId,
        rows,
        officialModel,
        provenance,
        typeof cacheHitDefaults[active.id] === 'number' ? cacheHitDefaults[active.id] : null,
      ),
    );
  }
  models.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  assertEqual(models.length, 2, 'creator model count');
  const capabilityConfig = loadProviderCapabilityConfig(root);
  for (const model of models) {
    applyProviderCapabilityRules(model.capabilities, 'deepseek', model.id, capabilityConfig, 'llm');
  }

  const catalogScanData = catalogScan;
  if (!catalogScanData || catalogScanData.catalogCommit === undefined) {
    throw new Error('catalog-scan fixture is missing or incomplete');
  }

  const providers = [
    {
      id: modelsDev.provider.id,
      name: modelsDev.provider.name,
      official: true,
      api: modelsDev.provider.api,
      doc: OFFICIAL_URL,
      npm: modelsDev.provider.npm,
      env: modelsDev.provider.env.slice(),
    },
  ];
  assertEqual(providers.length, 1, 'provider count');
  assertEqual(providers.filter((provider) => !provider.official).length, 0, 'third-party providers');

  const aliasesFolded = models.reduce((count, model) => count + model.aliases.length, 0);

  const artifact = {
    $schema: SCHEMA_URL,
    schemaVersion: '1',
    asOf: String(modelsDev.retrievedAt || facts.retrievedAt),
    creator: {
      id: 'deepseek',
      name: 'DeepSeek',
      iconName: 'deepseek',
      officialProvider: 'deepseek',
      homepage: 'https://www.deepseek.com/',
      pricingUrl: OFFICIAL_URL,
      docsUrl: 'https://api-docs.deepseek.com/',
    },
    currencyAssumption: facts.currencyAssumption,
    icons: {
      iconName: 'deepseek',
      formats: ['svg', 'png', 'webp'],
      avif: 'experimental',
      providerLogoFallback: false,
      note: 'Creator mark only. No provider logo fallback. Not wired into site UI in this slice; AVIF is not a P0 requirement.',
    },
    providers,
    models,
    sources: [
      {
        id: 'deepseek-pricing',
        kind: 'official-pricing',
        url: OFFICIAL_URL,
        retrievedAt: facts.retrievedAt,
        sha256: facts.officialPageSha256,
        bytes: facts.officialPageBytes,
        license:
          'DeepSeek API Docs. Only factual values (prices, limits, peak window) are recorded with the source URL; the page text is not included or redistributed. Upstream terms continue to apply.',
      },
      {
        id: 'models.dev',
        kind: 'identity-and-parameters',
        url: MODELS_DEV_URL,
        retrievedAt: String(modelsDev.retrievedAt || facts.retrievedAt),
        sha256: modelsDevSha256,
        bytes: modelsDevBytes,
        sourceSha256: modelsDev.sourceSha256,
        sourceBytes: modelsDev.sourceBytes,
        license: 'MIT',
        licenseUrl: 'https://github.com/anomalyco/models.dev/blob/dev/LICENSE',
      },
    ],
    audit: {
      artifact: {
        activeModels: models.length,
        providers: providers.length,
        thirdPartyProviders: 0,
        aliasesFolded,
      },
      catalogSnapshot: {
        catalogCommit: catalogScan.catalogCommit,
        catalogAsOf: catalogScan.catalogAsOf,
        catalogModels: catalogScan.catalogModels,
        catalogProviders: catalogScan.catalogProviders,
        deepseekRows: catalogScan.deepseekRows,
        deepseekProviders: catalogScan.deepseekProviders,
        officialRows: catalogScan.officialRows,
        thirdPartyRowsDropped: catalogScan.thirdPartyRowsDropped,
        thirdPartyProvidersDropped: catalogScan.thirdPartyProvidersDropped,
        canonicalIds: catalogScan.canonicalIds,
      },
    },
  };

  return artifact;
}

/**
 * Schema validation plus the invariants the schema cannot express.
 * Returns an array of {path, message}; empty means valid.
 */
export function validateCreatorArtifact(artifact, schema) {
  const errors = validate(schema, artifact);
  const push = (path, message) => errors.push({ path, message });

  if (artifact.providers.length !== 1 || artifact.providers[0].id !== 'deepseek') {
    push('/providers', 'must contain exactly the official deepseek provider');
  }
  if (artifact.providers.some((provider) => provider.official !== true)) {
    push('/providers', 'third-party providers are not allowed');
  }
  const modelIds = artifact.models.map((model) => model.id).sort();
  assertArrayEqual(modelIds, EXPECTED_MODEL_IDS.slice().sort(), '/models', 'model ids', push);

  for (const model of artifact.models) {
    const expectedAliases = EXPECTED_ALIASES[model.id];
    if (!expectedAliases) {
      push('/models/' + model.id, 'unexpected model id');
      continue;
    }
    assertArrayEqual(model.aliases, expectedAliases, '/models/' + model.id + '/aliases', 'aliases', push);
    if (model.aliases.includes(model.id)) {
      push('/models/' + model.id + '/aliases', 'active model id must not be an alias');
    }
    if (model.canonicalId !== EXPECTED_CANONICAL_IDS[model.id]) {
      push('/models/' + model.id + '/canonicalId', 'canonical id mismatch');
    }
    if (model.status !== 'active') push('/models/' + model.id + '/status', 'must be active');
    if (model.capabilities.contextWindow !== EXPECTED_CONTEXT_WINDOW) {
      push('/models/' + model.id + '/capabilities/contextWindow', 'context window mismatch');
    }
    if (model.capabilities.maxOutput !== EXPECTED_MAX_OUTPUT) {
      push('/models/' + model.id + '/capabilities/maxOutput', 'max output mismatch');
    }
    const imageModality = model.capabilities.modalities.input.includes('image');
    if (imageModality !== model.capabilities.vision) {
      push('/models/' + model.id + '/capabilities/vision', 'vision must match the image input modality');
    }
    if (model.id === 'deepseek-flash' && model.capabilities.vision !== true) {
      push('/models/deepseek-flash/capabilities/vision', 'flash must support vision');
    }
    if (model.id === 'deepseek-v4-pro' && model.capabilities.vision !== false) {
      push('/models/deepseek-v4-pro/capabilities/vision', 'pro must not claim vision');
    }

    const tiers = model.pricing.timeTiers;
    assertArrayEqual(
      tiers.map((tier) => tier.id),
      ['off-peak', 'peak'],
      '/models/' + model.id + '/pricing/timeTiers',
      'time tier ids',
      push,
    );
    const offPeak = tiers.find((tier) => tier.id === 'off-peak');
    const peak = tiers.find((tier) => tier.id === 'peak');
    if (offPeak && peak) {
      if (JSON.stringify(offPeak.prices) !== JSON.stringify(model.pricing.baseline)) {
        push('/models/' + model.id + '/pricing/baseline', 'baseline must equal the off-peak tier');
      }
      for (const key of ['input', 'output', 'cacheRead']) {
        const expected = offPeak.prices[key] * 2;
        if (Math.abs(peak.prices[key] - expected) > 1e-9) {
          push('/models/' + model.id + '/pricing/timeTiers/1/prices/' + key, 'peak must be 2x off-peak');
        }
      }
      if (peak.prices.cacheWrite !== null) {
        push('/models/' + model.id + '/pricing/timeTiers/1/prices/cacheWrite', 'cache write is not published');
      }
      const peakWindow = peak.window;
      for (const key of ['timezone', 'days', 'ranges', 'excludes']) {
        if (JSON.stringify(peakWindow?.[key]) !== JSON.stringify(EXPECTED_PEAK_WINDOW[key])) {
          push(
            '/models/' + model.id + '/pricing/timeTiers/1/window/' + key,
            'peak window must match the official UTC weekday window',
          );
        }
      }
    }
    for (const section of ['capabilities', 'pricing']) {
      const value = model[section];
      if (value.sourceUrl !== OFFICIAL_URL) {
        push('/models/' + model.id + '/' + section + '/sourceUrl', 'must point at the official pricing page');
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value.retrievedAt || ''))) {
        push('/models/' + model.id + '/' + section + '/retrievedAt', 'missing retrieval date');
      }
      if (!/^[a-f0-9]{64}$/.test(value.sha256)) {
        push('/models/' + model.id + '/' + section + '/sha256', 'missing source sha256');
      }
    }
  }

  const sourceIds = artifact.sources.map((source) => source.id).sort();
  assertArrayEqual(
    sourceIds,
    ['deepseek-pricing', 'models.dev'],
    '/sources',
    'source ids',
    push,
  );
  const officialSource = artifact.sources.find((source) => source.id === 'deepseek-pricing');
  const modelsDevSource = artifact.sources.find((source) => source.id === 'models.dev');
  if (officialSource && officialSource.url !== OFFICIAL_URL) {
    push('/sources/deepseek-pricing/url', 'official source URL mismatch');
  }
  if (modelsDevSource && modelsDevSource.url !== MODELS_DEV_URL) {
    push('/sources/models.dev/url', 'models.dev source URL mismatch');
  }
  for (const model of artifact.models) {
    if (officialSource && model.pricing.sha256 !== officialSource.sha256) {
      push('/models/' + model.id + '/pricing/sha256', 'must match the official fixture digest');
    }
    if (officialSource && model.capabilities.sha256 !== officialSource.sha256) {
      push('/models/' + model.id + '/capabilities/sha256', 'must match the official fixture digest');
    }
    if (modelsDevSource && model.identitySource.sha256 !== modelsDevSource.sha256) {
      push('/models/' + model.id + '/identitySource/sha256', 'must match the models.dev fixture digest');
    }
  }

  if (artifact.audit.artifact.activeModels !== artifact.models.length) {
    push('/audit/artifact/activeModels', 'audit does not match model count');
  }
  if (artifact.audit.artifact.aliasesFolded !== artifact.models.reduce((sum, model) => sum + model.aliases.length, 0)) {
    push('/audit/artifact/aliasesFolded', 'audit does not match alias count');
  }
  if (artifact.audit.artifact.thirdPartyProviders !== 0) {
    push('/audit/artifact/thirdPartyProviders', 'must be zero');
  }
  return errors;
}

function assertArrayEqual(actual, expected, pathLabel, label, push) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    push(pathLabel, label + ' mismatch: ' + JSON.stringify(actual));
  }
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function nullableString(value) {
  return typeof value === 'string' && value !== '' ? value : null;
}

function nonNegativeIntegerOrNull(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function assertHttpsOrNull(value, label) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^https:\/\//.test(value)) {
    throw new Error(label + ' must be an https URL or null');
  }
  return value;
}

/**
 * Parse config/creators.json. The registry is the auditable creator list:
 * one canonical id per creator, its official provider ids, canonical id
 * namespaces, and the narrow rules for a missing canonical_model_id.
 */
export function parseCreatorConfig(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('creator config must be a JSON object');
  }
  if (raw.configVersion !== '1') throw new Error('creator config configVersion must be "1"');
  const policy = raw.policy;
  if (policy === null || typeof policy !== 'object' || Array.isArray(policy)) {
    throw new Error('creator config policy must be an object');
  }
  for (const key of ['name', 'identity', 'description', 'iconNamePolicy']) {
    if (typeof policy[key] !== 'string' || policy[key] === '') {
      throw new Error('creator config policy.' + key + ' is required');
    }
  }
  if (policy.officialProviderOnly !== true) {
    throw new Error('creator config policy.officialProviderOnly must be true');
  }
  if (policy.thirdPartyProviders !== 0) {
    throw new Error('creator config policy.thirdPartyProviders must be 0');
  }
  if (!Array.isArray(raw.creators) || raw.creators.length < 1) {
    throw new Error('creator config must list at least one creator');
  }

  const seenCreators = new Set();
  const seenProviders = new Map();
  const seenNamespaces = new Map();
  const creators = raw.creators.map((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('creator config entries must be objects');
    }
    for (const key of ['id', 'name', 'vendor', 'iconName']) {
      if (typeof entry[key] !== 'string' || entry[key] === '') {
        throw new Error('creator config entry has no ' + key);
      }
    }
    if (!/^[a-z0-9-]+$/.test(entry.id)) {
      throw new Error('creator config id must be a lower-case slug: ' + entry.id);
    }
    if (seenCreators.has(entry.id)) throw new Error('duplicate creator id: ' + entry.id);
    seenCreators.add(entry.id);
    if (!Array.isArray(entry.officialProviders) || entry.officialProviders.length === 0) {
      throw new Error(entry.id + ' must list at least one official provider');
    }
    if (!Array.isArray(entry.canonicalNamespaces) || entry.canonicalNamespaces.length === 0) {
      throw new Error(entry.id + ' must list at least one canonical namespace');
    }
    if (typeof entry.allowMissingCanonical !== 'boolean') {
      throw new Error(entry.id + ' must declare allowMissingCanonical');
    }
    const officialProviders = entry.officialProviders.map((providerId) => {
      if (typeof providerId !== 'string' || providerId === '') {
        throw new Error(entry.id + ' has an invalid official provider id');
      }
      if (seenProviders.has(providerId)) {
        throw new Error(
          'official provider ' + providerId + ' is assigned to both ' + seenProviders.get(providerId) + ' and ' + entry.id,
        );
      }
      seenProviders.set(providerId, entry.id);
      return providerId;
    });
    if (new Set(officialProviders).size !== officialProviders.length) {
      throw new Error(entry.id + ' lists an official provider twice');
    }
    const canonicalNamespaces = entry.canonicalNamespaces.map((namespace) => {
      if (typeof namespace !== 'string' || namespace === '') {
        throw new Error(entry.id + ' has an invalid canonical namespace');
      }
      if (seenNamespaces.has(namespace)) {
        throw new Error(
          'canonical namespace ' + namespace + ' is assigned to both ' + seenNamespaces.get(namespace) + ' and ' + entry.id,
        );
      }
      seenNamespaces.set(namespace, entry.id);
      return namespace;
    });
    const prefixes = entry.officialIdPrefixes ?? [];
    if (!Array.isArray(prefixes) || prefixes.some((prefix) => typeof prefix !== 'string' || prefix === '')) {
      throw new Error(entry.id + ' officialIdPrefixes must be a non-empty-string array');
    }
    return {
      id: entry.id,
      name: entry.name,
      vendor: entry.vendor,
      iconName: entry.iconName,
      officialProviders,
      canonicalNamespaces,
      allowMissingCanonical: entry.allowMissingCanonical,
      officialIdPrefixes: prefixes.slice(),
      homepage: assertHttpsOrNull(entry.homepage, entry.id + ' homepage'),
      pricingFacts: typeof entry.pricingFacts === 'string' ? entry.pricingFacts : null,
      officialModels: typeof entry.officialModels === 'string' ? entry.officialModels : null,
    };
  });

  return {
    configVersion: raw.configVersion,
    policy: {
      name: policy.name,
      identity: policy.identity,
      officialProviderOnly: true,
      thirdPartyProviders: 0,
      description: policy.description,
      iconNamePolicy: policy.iconNamePolicy,
    },
    creators,
    ids: creators.map((creator) => creator.id).sort(compareStrings),
    officialProviderIds: [...seenProviders.keys()].sort(compareStrings),
  };
}

function creatorAttribution(creator, model) {
  const canonical = model.canonical_model_id;
  if (canonical !== undefined && canonical !== null) {
    if (typeof canonical !== 'string' || canonical.trim() === '' || !canonical.includes('/')) {
      return { drop: 'malformedCanonicalIdRows' };
    }
    const namespace = canonical.split('/')[0];
    if (!creator.canonicalNamespaces.includes(namespace)) {
      return { drop: 'otherCreatorNamespaceRows' };
    }
    return { canonicalId: canonical, source: 'models.dev' };
  }
  const syntheticId = creator.id + '/' + model.id;
  if (creator.allowMissingCanonical) {
    return { canonicalId: syntheticId, source: 'official-provider-id' };
  }
  const lowerId = model.id.toLowerCase();
  if (creator.officialIdPrefixes.some((prefix) => lowerId.startsWith(prefix.toLowerCase()))) {
    return { canonicalId: syntheticId, source: 'official-provider-id' };
  }
  return { drop: 'missingCanonicalIdRows' };
}

function tiersFromModelsDevCost(cost) {
  if (cost === null || typeof cost !== 'object' || Array.isArray(cost)) return [];
  const byThreshold = new Map();
  if (Array.isArray(cost.tiers)) {
    for (const tier of cost.tiers) {
      if (tier === null || typeof tier !== 'object' || Array.isArray(tier)) continue;
      const meta = tier.tier;
      if (!meta || meta.type !== 'context') continue;
      if (!Number.isInteger(meta.size) || meta.size < 0) continue;
      const line = normalizePriceLine(priceLineFromFields(tier, MODELS_DEV_PRICE_FIELDS));
      if (line) byThreshold.set(meta.size, { ...(byThreshold.get(meta.size) || {}), ...line });
    }
  }
  if (byThreshold.size === 0 && cost.context_over_200k && typeof cost.context_over_200k === 'object') {
    const line = normalizePriceLine(priceLineFromFields(cost.context_over_200k, MODELS_DEV_PRICE_FIELDS));
    if (line) byThreshold.set(200000, line);
  }
  return [...byThreshold.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([minContextTokens, baseline]) => ({ minContextTokens, baseline, source: 'models.dev' }));
}

function normalizePriceLine(line) {
  if (line === null || typeof line !== 'object' || Array.isArray(line)) return null;
  const out = {};
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'inputAudio', 'outputAudio']) {
    if (Object.prototype.hasOwnProperty.call(line, key)) {
      const value = line[key];
      if (value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)) {
        out[key] = value;
      }
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function deepSeekOfficialPricing(officialModel, facts) {
  const baseline = {
    input: officialModel.prices.input.offPeak,
    output: officialModel.prices.output.offPeak,
    cacheRead: officialModel.prices.cacheHit.offPeak,
    cacheWrite: null,
  };
  const peak = {
    input: officialModel.prices.input.peak,
    output: officialModel.prices.output.peak,
    cacheRead: officialModel.prices.cacheHit.peak,
    cacheWrite: null,
  };
  return {
    baseline,
    timeTiers: [
      { id: 'off-peak', default: true, multiplier: 1, prices: baseline },
      {
        id: 'peak',
        default: false,
        multiplier: 2,
        prices: peak,
        window: facts.peakPolicy,
      },
    ],
  };
}

const PROVIDER_CAPABILITIES_PATH = path.join(ROOT, 'config', 'provider-capabilities.json');
const REASONING_EFFORT_VALUES = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const REASONING_MODE_VALUES = ['toggle', 'effort', 'budget_tokens'];

function normalizeCapabilityModelId(value) {
  return String(value || '').toLowerCase().replace(/[._]+/g, '-');
}

function normalizeReasoningEffortValues(values) {
  if (!Array.isArray(values)) return [];
  const present = new Set(values.filter((value) => typeof value === 'string').map((value) => value.toLowerCase()));
  return REASONING_EFFORT_VALUES.filter((value) => present.has(value));
}

function reasoningBudgetFromOption(option) {
  if (!option || option.type !== 'budget_tokens') return null;
  const out = {};
  if (Number.isInteger(option.min) && option.min >= 0) out.min = option.min;
  if (Number.isInteger(option.max) && option.max >= 0) out.max = option.max;
  return Object.keys(out).length > 0 ? out : null;
}

/** Extract reasoning controls from a models.dev model or reasoning_options list. */
export function reasoningControlsFromModelsDev(model) {
  const options = Array.isArray(model?.reasoning_options) ? model.reasoning_options : [];
  const modes = new Set();
  let values = [];
  let budget = null;
  for (const option of options) {
    if (!option || typeof option !== 'object') continue;
    if (option.type === 'toggle') modes.add('toggle');
    if (option.type === 'effort') {
      values = normalizeReasoningEffortValues(option.values);
      if (values.length > 0) modes.add('effort');
    }
    if (option.type === 'budget_tokens') {
      const candidate = reasoningBudgetFromOption(option);
      if (candidate) {
        modes.add('budget_tokens');
        budget = { ...(budget || {}), ...candidate };
      }
    }
  }
  return {
    reasoningModes: REASONING_MODE_VALUES.filter((mode) => modes.has(mode)),
    reasoningEffortValues: values,
    reasoningBudget: budget,
  };
}

/** Extract reasoning controls from a normalized OpenRouter fixture record. */
export function reasoningControlsFromOpenRouter(record) {
  const source = record?.reasoningOptions && typeof record.reasoningOptions === 'object'
    ? record.reasoningOptions
    : {};
  const modes = new Set();
  const values = normalizeReasoningEffortValues(source.supportedEfforts);
  if (values.length > 0) modes.add('effort');
  if (source.supportsMaxTokens === true) modes.add('budget_tokens');
  if (modes.size === 0 && record?.reasoning === true) modes.add('toggle');
  const defaultEffort =
    typeof source.defaultEffort === 'string' && values.includes(source.defaultEffort.toLowerCase())
      ? source.defaultEffort.toLowerCase()
      : null;
  const mandatory = typeof source.mandatory === 'boolean' ? source.mandatory : null;
  return {
    reasoningModes: REASONING_MODE_VALUES.filter((mode) => modes.has(mode)),
    reasoningEffortValues: values,
    reasoningEffortDefault: defaultEffort,
    reasoningEffortMandatory: mandatory,
    reasoningBudget: null,
  };
}

function applyReasoningControls(capabilities, controls, fallbackControls = null) {
  const modes = [...new Set([
    ...(controls.reasoningModes || []),
    ...((fallbackControls && fallbackControls.reasoningModes) || []),
  ])]
    .filter((mode) => REASONING_MODE_VALUES.includes(mode))
    .sort((a, b) => REASONING_MODE_VALUES.indexOf(a) - REASONING_MODE_VALUES.indexOf(b));
  if (modes.length > 0) capabilities.reasoningModes = modes;
  let values = controls.reasoningEffortValues || [];
  if (values.length === 0 && fallbackControls) values = fallbackControls.reasoningEffortValues || [];
  if (values.length > 0) {
    const effort = { values: values.slice() };
    const defaultEffort =
      (controls.reasoningEffortDefault && values.includes(controls.reasoningEffortDefault) && controls.reasoningEffortDefault) ||
      (fallbackControls?.reasoningEffortDefault && values.includes(fallbackControls.reasoningEffortDefault) && fallbackControls.reasoningEffortDefault);
    if (defaultEffort) effort.default = defaultEffort;
    const mandatory =
      typeof controls.reasoningEffortMandatory === 'boolean'
        ? controls.reasoningEffortMandatory
        : typeof fallbackControls?.reasoningEffortMandatory === 'boolean'
          ? fallbackControls.reasoningEffortMandatory
          : null;
    if (typeof mandatory === 'boolean') effort.mandatory = mandatory;
    capabilities.reasoningEffort = effort;
  }
  const budget = controls.reasoningBudget || fallbackControls?.reasoningBudget;
  if (budget && Object.keys(budget).length > 0) capabilities.reasoningBudget = { ...budget };
  return capabilities;
}

export function loadProviderCapabilityConfig(root = ROOT) {
  let raw;
  try {
    raw = readFileSync(path.join(root, path.relative(ROOT, PROVIDER_CAPABILITIES_PATH)), 'utf8');
  } catch {
    throw new Error('provider capability config is missing: ' + path.relative(ROOT, PROVIDER_CAPABILITIES_PATH));
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || !parsed.providers) {
    throw new Error('provider capability config must include providers');
  }
  return parsed;
}

function regexList(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new Error(label + ' must be an array of regex strings');
  }
  return value.map((entry) => {
    try {
      return new RegExp(entry);
    } catch (error) {
      throw new Error(label + ' has invalid regex ' + JSON.stringify(entry) + ': ' + error.message);
    }
  });
}

/** Apply documented provider standards when upstream metadata is silent. */
export function applyProviderCapabilityRules(capabilities, provider, modelId, config, kind = 'llm') {
  if (!config || !config.providers) return capabilities;
  if (kind !== 'llm') return capabilities;
  const providerRules = config.providers[provider];
  if (!providerRules) return capabilities;
  const normalized = normalizeCapabilityModelId(modelId);
  for (const [field, rule] of Object.entries(providerRules)) {
    if (!rule || typeof rule !== 'object') continue;
    if (!['systemMessages', 'midConversationSystemMessages', 'webSearch'].includes(field)) continue;
    if (capabilities[field] !== undefined) continue;
    const include = regexList(rule.match, 'provider-capabilities ' + provider + '.' + field + '.match');
    const exclude = regexList(rule.exclude, 'provider-capabilities ' + provider + '.' + field + '.exclude');
    if (!include.some((regex) => regex.test(normalized))) continue;
    if (exclude.some((regex) => regex.test(normalized))) continue;
    if (typeof rule.value !== 'boolean') {
      throw new Error('provider-capabilities ' + provider + '.' + field + '.value must be boolean');
    }
    capabilities[field] = rule.value;
  }
  return capabilities;
}

function buildCreatorModel({ creator, group, chosen, factsBundle, provenance, openRouterRecord = null, capabilityConfig = null }) {
  const model = chosen.model;
  const label = 'models.dev ' + chosen.provider + '/' + model.id;
  const modalities = modalitiesFromRecord(model.modalities, label + '.modalities');
  const kind = kindFromModelsDevType(model.type, modalities, label);
  const capabilities = {
    modalities,
    contextWindow: nonNegativeIntegerOrNull(model.limit?.context),
    maxOutput: nonNegativeIntegerOrNull(model.limit?.output),
    vision: modalities.input.includes('image'),
    reasoning: model.reasoning === true,
    toolCall: model.tool_call === true,
    structuredOutput: model.structured_output === true,
    attachment: model.attachment === true,
    temperature: model.temperature === true,
    openWeights: model.open_weights === true,
    knowledgeCutoff: nullableString(model.knowledge),
    releaseDate: nullableString(model.release_date),
    lastUpdated: nullableString(model.last_updated),
    status: nullableString(model.status),
    source: 'models.dev-official-provider',
    sourceUrl: provenance.url,
    retrievedAt: provenance.retrievedAt,
    sha256: provenance.sha256,
  };
  const mdReasoning = reasoningControlsFromModelsDev(model);
  const orReasoning = openRouterRecord ? reasoningControlsFromOpenRouter(openRouterRecord) : null;
  applyReasoningControls(capabilities, mdReasoning, orReasoning);
  if (openRouterRecord?.webSearch === true) capabilities.webSearch = true;
  applyProviderCapabilityRules(capabilities, chosen.provider, model.id, capabilityConfig, kind);

  const pricing = {
    currency: 'USD',
    unit: 'per_1m_tokens',
    baseline: normalizePriceLine(priceLineFromFields(model.cost, MODELS_DEV_PRICE_FIELDS)),
    tiers: tiersFromModelsDevCost(model.cost),
    timeTiers: [],
    source: 'models.dev-official-provider',
    sourceUrl: provenance.url,
    retrievedAt: provenance.retrievedAt,
    sha256: provenance.sha256,
    status: 'published',
  };
  const sources = ['models.dev'];
  let version = null;

  if (factsBundle && factsBundle.kind === 'official-models') {
    const officialModel = factsBundle.byId.get(model.id);
    if (officialModel) {
      const applied = applyOfficialModelsFacts(pricing, capabilities, model, factsBundle.facts);
      if (applied) {
        version = null;
        sources.push('moonshot-pricing');
      }
    }
  } else if (factsBundle) {
    const officialModel = factsBundle.byId.get(model.id);
    if (!officialModel) {
      throw new Error(
        'official pricing facts have no row for ' + creator.id + '/' + model.id + '; refresh the facts fixture',
      );
    }
    if (capabilities.contextWindow !== factsBundle.facts.contextWindow) {
      throw new Error(
        creator.id + '/' + model.id + ' contextWindow ' + capabilities.contextWindow +
        ' does not match the official facts ' + factsBundle.facts.contextWindow,
      );
    }
    if (capabilities.maxOutput !== factsBundle.facts.maxOutput) {
      throw new Error(
        creator.id + '/' + model.id + ' maxOutput ' + capabilities.maxOutput +
        ' does not match the official facts ' + factsBundle.facts.maxOutput,
      );
    }
    if (capabilities.vision !== officialModel.vision) {
      throw new Error(
        creator.id + '/' + model.id + ' vision flag does not match the official facts',
      );
    }
    const officialPricing = deepSeekOfficialPricing(officialModel, factsBundle.facts);
    pricing.currency = factsBundle.facts.currency;
    pricing.baseline = officialPricing.baseline;
    pricing.tiers = [];
    pricing.timeTiers = officialPricing.timeTiers;
    pricing.source = 'deepseek-official';
    pricing.sourceUrl = OFFICIAL_URL;
    pricing.retrievedAt = factsBundle.facts.retrievedAt;
    pricing.sha256 = factsBundle.facts.officialPageSha256;
    pricing.status = 'official-time-tiers';
    capabilities.contextWindow = factsBundle.facts.contextWindow;
    capabilities.maxOutput = factsBundle.facts.maxOutput;
    capabilities.vision = officialModel.vision;
    capabilities.toolCall = officialModel.toolCalls;
    capabilities.structuredOutput = officialModel.jsonOutput;
    capabilities.source = 'deepseek-official+models.dev';
    capabilities.sourceUrl = OFFICIAL_URL;
    capabilities.retrievedAt = factsBundle.facts.retrievedAt;
    capabilities.sha256 = factsBundle.facts.officialPageSha256;
    version = officialModel.version;
    sources.push('deepseek-pricing');
  } else if (
    !pricing.baseline ||
    (pricing.baseline.input === undefined && pricing.baseline.output === undefined)
  ) {
    pricing.status = 'missing-token-price';
  }

  const aliases = [...new Set(group.rows.filter((row) => row !== chosen).map((row) => row.model.id))]
    .filter((alias) => alias !== model.id)
    .sort(compareStrings);

  return {
    id: model.id,
    canonicalId: group.canonicalId,
    canonicalIdSource: group.source,
    provider: chosen.provider,
    displayName: nullableString(model.name) || model.id,
    ...(version ? { version } : {}),
    family: nullableString(model.family),
    kind,
    subcategories: deriveSubcategories(kind, {
      type: model.type,
      modalities,
      reasoning: model.reasoning === true,
    }),
    status: model.status === 'beta' ? 'beta' : model.status === 'alpha' ? 'alpha' : 'active',
    aliases,
    vendor: creator.vendor,
    iconName: creator.iconName,
    creator: creator.id,
    capabilities,
    pricing,
    sources,
    identitySource: provenance,
  };
}

const OPENROUTER_OUTPUT_KIND = {
  video: 'video',
  image: 'image',
  audio: 'audio',
  rerank: 'systemone',
};

function normalizeCanonicalId(value) {
  return String(value).toLowerCase().replace(/[._]+/g, '-');
}

function openRouterName(record) {
  return String(record.name || '') + ' ' + String(record.id || '').toLowerCase();
}

function isOpenRouterAsr(record) {
  return /asr|transcrib|scribe|whisper|filetrans|universal-|nova-3|\bstt\b|voice-transcribe/.test(openRouterName(record).toLowerCase());
}

function isOpenRouterRealtime(record) {
  const text = openRouterName(record).toLowerCase();
  if (isOpenRouterAsr(record)) return false;
  if (/tts|speech-2/.test(text) && !/realtime/.test(text)) return false;
  return /realtime|\blive\b|conversational|duplex|grok[- ]voice/.test(text);
}

function isOpenRouterTts(record) {
  const text = openRouterName(record).toLowerCase();
  if (isOpenRouterAsr(record) || isOpenRouterRealtime(record)) return false;
  return /tts|speech|voice|audio|music|voicedesign/.test(text);
}

function openRouterModalities(record, label) {
  const mapModality = (value) => (value === 'file' ? 'pdf' : value);
  const allowed = new Set(['text', 'image', 'audio', 'video', 'pdf']);
  const norm = (list) => [...new Set((Array.isArray(list) ? list : []).map(mapModality).filter((v) => allowed.has(v)))];
  let input = norm(record.inputModalities);
  let output = norm(record.outputModalities);
  if (input.length === 0) input = ['text'];
  if (output.length === 0) output = ['text'];
  return { input, output };
}

function kindFromOpenRouter(record, modalities) {
  const outputs = record.outputModalities || [];
  if (outputs.includes('video')) return 'video';
  if (outputs.includes('image')) return 'image';
  if (outputs.includes('rerank')) return 'systemone';
  if (isOpenRouterRealtime(record)) return 'realtime';
  if (outputs.includes('audio')) return 'audio';
  if (modalities.input.includes('audio') && !modalities.output.includes('audio')) return 'audio';
  return 'llm';
}

function openRouterPriceLine(pricing) {
  if (!pricing || typeof pricing !== 'object') return null;
  const perM = (key) => {
    if (pricing[key] === undefined || pricing[key] === null || pricing[key] === '') return null;
    const value = Number(pricing[key]);
    if (!Number.isFinite(value) || value < 0) return null;
    return value * 1_000_000;
  };
  const line = {};
  let input = perM('prompt');
  if (input === null || input === 0) {
    const mediaInput = perM('image');
    if (mediaInput !== null && mediaInput > 0) input = mediaInput;
  }
  let output = perM('completion');
  if (output === null || output === 0) {
    for (const key of ['image_output', 'audio_output', 'output']) {
      const candidate = perM(key);
      if (candidate !== null && candidate > 0) {
        output = candidate;
        break;
      }
    }
  }
  // Per-second / per-request media pricing is not token pricing; do not emit
  // a fabricated $0 token line when the provider's token fields are all zero.
  if ((input ?? 0) <= 0 && (output ?? 0) <= 0) return null;
  const cacheRead = perM('input_cache_read');
  const cacheWrite = perM('input_cache_write');
  if (input !== null) line.input = input;
  if (output !== null) line.output = output;
  if (cacheRead !== null && cacheRead > 0) line.cacheRead = cacheRead;
  if (cacheWrite !== null && cacheWrite > 0) line.cacheWrite = cacheWrite;
  return Object.keys(line).length > 0 ? line : null;
}

function buildOpenRouterModel({ creator, record, provenance, capabilityConfig = null }) {
  const modelId = record.id.split('/').slice(1).join('/');
  const label = 'openrouter ' + record.id;
  const modalities = openRouterModalities(record, label);
  const kind = kindFromOpenRouter(record, modalities);
  const baseline = openRouterPriceLine(record.pricing);
  const created = Number(record.createdAt);
  const releaseDate = Number.isFinite(created) && created > 0
    ? new Date(created * 1000).toISOString().slice(0, 10)
    : null;
  const supported = Array.isArray(record.supportedParameters) ? record.supportedParameters : [];
  const reasoning = record.reasoning === true || supported.includes('reasoning');
  const capabilities = {
    modalities,
    contextWindow: nonNegativeIntegerOrNull(record.contextLength),
    maxOutput: nonNegativeIntegerOrNull(record.maxOutput),
    vision: modalities.input.includes('image'),
    reasoning,
    toolCall: supported.includes('tools') || supported.includes('tool_choice'),
    structuredOutput: supported.includes('structured_outputs') || supported.includes('response_format'),
    ...(record.webSearch === true ? { webSearch: true } : {}),
    attachment: modalities.input.some((m) => m !== 'text'),
    temperature: supported.includes('temperature'),
    openWeights: record.isOpenWeight === true,
    knowledgeCutoff: nullableString(record.knowledgeCutoff),
    releaseDate,
    lastUpdated: null,
    status: null,
    source: 'openrouter-model-catalog',
    sourceUrl: provenance.url,
    retrievedAt: provenance.retrievedAt,
    sha256: provenance.sha256,
  };
  applyReasoningControls(capabilities, reasoningControlsFromOpenRouter(record));
  if (capabilityConfig) applyProviderCapabilityRules(capabilities, record.provider, modelId, capabilityConfig, kind);
  const pricing = {
    currency: 'USD',
    unit: 'per_1m_tokens',
    baseline,
    tiers: [],
    timeTiers: [],
    source: 'openrouter',
    sourceUrl: provenance.url,
    retrievedAt: provenance.retrievedAt,
    sha256: provenance.sha256,
    status: baseline === null ? 'missing-token-price' : 'published',
  };
  return {
    id: modelId,
    canonicalId: record.provider + '/' + modelId,
    canonicalIdSource: 'openrouter',
    provider: record.provider,
    displayName: nullableString(record.name) || modelId,
    family: null,
    kind,
    subcategories: deriveSubcategories(kind, {
      type: kind === 'audio' ? (isOpenRouterAsr(record) ? 'transcription' : isOpenRouterTts(record) ? 'speech' : undefined) : undefined,
      modalities,
      reasoning,
    }),
    status: 'active',
    aliases: [],
    vendor: creator.vendor,
    iconName: creator.iconName,
    creator: creator.id,
    capabilities,
    pricing,
    sources: ['openrouter'],
    identitySource: provenance,
  };
}

function cacheHitConfig(configRaw) {
  if (!configRaw || typeof configRaw !== 'object' || Array.isArray(configRaw)) {
    throw new Error('cache-hit defaults must be a JSON object');
  }
  if (configRaw.version !== 2) throw new Error('cache-hit defaults version must be 2');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(configRaw.asOf || ''))) {
    throw new Error('cache-hit defaults asOf must be a YYYY-MM-DD date');
  }
  if (configRaw.generationAdjustments !== undefined) {
    throw new Error('cache-hit defaults no longer accept generationAdjustments; use per-creator baselines or modelOverrides');
  }
  const clampPct = (value) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error('cache-hit default percent must be a number within 0..100');
    }
    return value;
  };
  const creators = {};
  for (const [creatorId, entry] of Object.entries(configRaw.creators || {})) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('cache-hit creator ' + creatorId + ' must be an object');
    }
    if (!['session-measured', 'estimate'].includes(entry.basis)) {
      throw new Error('cache-hit creator ' + creatorId + ' basis must be session-measured or estimate');
    }
    creators[creatorId] = { ...entry, pct: clampPct(entry.pct) };
  }
  const overrides = configRaw.modelOverrides || {};
  if (typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new Error('cache-hit modelOverrides must be an object');
  }
  return {
    asOf: configRaw.asOf,
    creators,
    defaultCreatorPct: clampPct(configRaw.defaultCreatorPct ?? 80),
    modelOverrides: overrides,
  };
}

function rowHasCacheReadPrice(pricing) {
  const line = pricing?.baseline;
  if (line && typeof line.cacheRead === 'number' && line.cacheRead > 0) return true;
  for (const tier of pricing?.tiers || []) {
    if (typeof tier?.baseline?.cacheRead === 'number' && tier.baseline.cacheRead > 0) return true;
  }
  for (const tier of pricing?.timeTiers || []) {
    if (typeof tier?.prices?.cacheRead === 'number' && tier.prices.cacheRead > 0) return true;
  }
  return false;
}

function avgCacheHitRatePctFor(model, cacheConfig) {
  if (!cacheConfig || model.kind !== 'llm') return null;
  if (!rowHasCacheReadPrice(model.pricing)) return null;
  const key = model.provider + '/' + model.id;
  const direct = cacheConfig.modelOverrides[key] ?? cacheConfig.modelOverrides[model.id];
  if (direct !== undefined) {
    const value = typeof direct === 'number' ? direct : direct?.pct;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('cache-hit model override for ' + key + ' must be a number or {pct}');
    }
    return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
  }
  const creatorEntry = cacheConfig.creators[model.creator] ?? null;
  const base = creatorEntry ? creatorEntry.pct : cacheConfig.defaultCreatorPct;
  return Math.round(Math.max(0, Math.min(100, base)) * 10) / 10;
}

/**
 * Build the aggregate creator-only catalog from the committed models.dev
 * official-provider fixture, the creator registry and the catalog scan.
 */
export async function buildCreatorCatalog({ root = ROOT } = {}) {
  const [configRaw, fixtureRaw, openRouterRaw, scanRaw, schemaText, cacheHitRaw] = await Promise.all([
    readFile(path.join(root, path.relative(ROOT, CREATORS_CONFIG_PATH)), 'utf8'),
    readFile(path.join(root, path.relative(ROOT, OFFICIAL_PROVIDERS_FIXTURE)), 'utf8'),
    readFile(path.join(root, path.relative(ROOT, OPENROUTER_FIXTURE)), 'utf8'),
    readFile(path.join(root, path.relative(ROOT, CREATOR_CATALOG_SCAN_FIXTURE)), 'utf8'),
    readFile(path.join(root, path.relative(ROOT, CREATOR_CATALOG_SCHEMA_PATH)), 'utf8'),
    readFile(path.join(root, path.relative(ROOT, CACHE_HIT_DEFAULTS_PATH)), 'utf8'),
  ]);
  const config = parseCreatorConfig(JSON.parse(configRaw));
  const cacheConfig = cacheHitConfig(JSON.parse(cacheHitRaw));
  const capabilityConfig = loadProviderCapabilityConfig(root);
  const fixture = JSON.parse(fixtureRaw.toString('utf8'));
  const openRouterFixture = JSON.parse(openRouterRaw.toString('utf8'));
  const openRouterIndex = new Map();
  for (const rec of openRouterFixture.models || []) {
    if (typeof rec.id !== 'string' || rec.id.includes(':')) continue;
    const slash = rec.id.indexOf('/');
    if (slash <= 0) continue;
    const provider = rec.id.slice(0, slash);
    const modelId = rec.id.slice(slash + 1);
    const key = provider + '\n' + normalizeCapabilityModelId(modelId);
    if (!openRouterIndex.has(key)) openRouterIndex.set(key, []);
    openRouterIndex.get(key).push(rec);
  }
  const matchOpenRouterRecord = (provider, modelId) => {
    const exact = openRouterFixture.models?.find((rec) => rec.id === provider + '/' + modelId);
    if (exact) return exact;
    const candidates = openRouterIndex.get(provider + '\n' + normalizeCapabilityModelId(modelId)) || [];
    return candidates.length === 1 ? candidates[0] : null;
  };
  const scan = JSON.parse(scanRaw);
  const schema = JSON.parse(schemaText);
  if (fixture.sourceUrl !== MODELS_DEV_URL) {
    throw new Error('creator fixture sourceUrl must be ' + MODELS_DEV_URL);
  }
  if (config.officialProviderIds.some((providerId) => !fixture.providers?.[providerId] && !openRouterFixture.providers?.[providerId])) {
    const missing = config.officialProviderIds.filter((providerId) => !fixture.providers?.[providerId] && !openRouterFixture.providers?.[providerId]);
    throw new Error('creator fixture is missing official provider row(s): ' + missing.join(', '));
  }
  const fixtureSha256 = createHash('sha256').update(fixtureRaw).digest('hex');
  const fixtureBytes = fixtureRaw.length;
  const openRouterSha256 = createHash('sha256').update(openRouterRaw).digest('hex');
  const openRouterBytes = openRouterRaw.length;
  const openRouterProvenance = {
    sourceId: 'openrouter',
    url: openRouterFixture.sourceUrl,
    retrievedAt: openRouterFixture.retrievedAt,
    sha256: openRouterSha256,
    bytes: openRouterBytes,
  };
  const modelsDevSource = {
    id: 'models.dev',
    kind: 'identity-parameters-and-official-provider-pricing',
    url: fixture.sourceUrl,
    retrievedAt: fixture.retrievedAt,
    sha256: fixtureSha256,
    bytes: fixtureBytes,
    sourceSha256: fixture.sourceSha256,
    sourceBytes: fixture.sourceBytes,
    license: fixture.license,
    licenseUrl: fixture.licenseUrl,
    note: fixture.note,
  };
  const provenance = {
    sourceId: 'models.dev',
    url: fixture.sourceUrl,
    retrievedAt: fixture.retrievedAt,
    sha256: fixtureSha256,
    bytes: fixtureBytes,
    sourceSha256: fixture.sourceSha256,
    sourceBytes: fixture.sourceBytes,
  };

  const factsBundles = new Map();
  for (const creator of config.creators) {
    if (creator.pricingFacts) {
      const factsPath = path.join(root, creator.pricingFacts);
      const facts = validateOfficialFacts(JSON.parse(await readFile(factsPath, 'utf8')));
      factsBundles.set(creator.id, {
        kind: 'pricing-facts',
        facts,
        byId: new Map(facts.models.map((model) => [model.id, model])),
        source: {
          id: 'deepseek-pricing',
          kind: 'official-pricing',
          url: OFFICIAL_URL,
          retrievedAt: facts.retrievedAt,
          sha256: facts.officialPageSha256,
          bytes: facts.officialPageBytes,
          license: DEEPSEEK_PRICING_LICENSE,
        },
      });
      continue;
    }
    if (creator.officialModels) {
      const factsPath = path.join(root, creator.officialModels);
      const facts = validateOfficialModelsFacts(JSON.parse(await readFile(factsPath, 'utf8')));
      factsBundles.set(creator.id, {
        kind: 'official-models',
        facts,
        byId: new Map(facts.models.map((model) => [model.id, model])),
        source: {
          id: 'moonshot-pricing',
          kind: 'official-pricing',
          url: facts.sourceUrl,
          retrievedAt: facts.retrievedAt,
          sha256: facts.pricingPageSha256,
          bytes: facts.pricingPageBytes,
          license: MOONSHOT_PRICING_LICENSE,
        },
      });
    }
  }

  const providerOwners = new Map();
  const creators = [];
  const providers = [];

  for (const creator of config.creators) {
    const groups = new Map();
    const drops = {
      otherCreatorNamespaceRows: 0,
      missingCanonicalIdRows: 0,
      malformedCanonicalIdRows: 0,
      deprecatedOnlyGroups: 0,
      duplicateCanonicalRows: 0,
    };
    const missingOfficialProviders = [];
    let scannedRows = 0;
    let activeRows = 0;

    const openRouterRows = [];
    for (const providerId of creator.officialProviders) {
      const provider = fixture.providers[providerId];
      const openRouterProvider = openRouterFixture.providers?.[providerId];
      if (!provider && !openRouterProvider) {
        missingOfficialProviders.push(providerId);
        continue;
      }
      if (openRouterProvider) {
        for (const rec of openRouterFixture.models || []) {
          if (rec.provider !== providerId) continue;
          const modelId = rec.id.split('/').slice(1).join('/');
          if (!modelId || modelId.includes(':') || modelId.startsWith('~')) continue;
          scannedRows += 1;
          activeRows += 1;
          openRouterRows.push(rec);
        }
      }
      if (!provider) continue;
      for (const [modelId, model] of Object.entries(provider.models || {})) {
        scannedRows += 1;
        if (model.status !== 'deprecated') activeRows += 1;
        const attribution = creatorAttribution(creator, { ...model, id: modelId });
        if (attribution.drop) {
          drops[attribution.drop] += 1;
          continue;
        }
        const key = attribution.canonicalId;
        if (!groups.has(key)) {
          groups.set(key, {
            canonicalId: key,
            source: attribution.source,
            rows: [],
          });
        }
        const group = groups.get(key);
        if (attribution.source === 'models.dev') group.source = 'models.dev';
        group.rows.push({ provider: providerId, model: { ...model, id: modelId } });
      }
    }

    const models = [];
    let aliasesFolded = 0;
    for (const group of groups.values()) {
      const active = group.rows.filter((row) => row.model.status !== 'deprecated');
      if (active.length === 0) {
        drops.deprecatedOnlyGroups += 1;
        continue;
      }
      active.sort((a, b) => {
        const providerOrder = creator.officialProviders.indexOf(a.provider) - creator.officialProviders.indexOf(b.provider);
        if (providerOrder !== 0) return providerOrder;
        return compareStrings(a.model.id, b.model.id);
      });
      const chosen = active[0];
      const built = buildCreatorModel({
        creator,
        group,
        chosen,
        factsBundle: factsBundles.get(creator.id) ?? null,
        provenance,
        openRouterRecord: matchOpenRouterRecord(chosen.provider, chosen.model.id),
        capabilityConfig,
      });
      aliasesFolded += built.aliases.length;
      providerOwners.set(chosen.provider, creator.id);
      models.push(built);
    }
    const officialModelsBundle = factsBundles.get(creator.id)?.kind === 'official-models'
      ? factsBundles.get(creator.id)
      : null;
    if (officialModelsBundle) {
      for (const official of officialModelsBundle.facts.models) {
        if (models.some((model) => model.id === official.id)) continue;
        const providerId = creator.officialProviders.find(
          (id) => fixture.providers?.[id] || openRouterFixture.providers?.[id],
        ) || creator.officialProviders[0];
        const built = buildOfficialModelsEntry({
          creator,
          provider: providerId,
          facts: officialModelsBundle.facts,
          official,
        });
        applyProviderCapabilityRules(built.capabilities, providerId, official.id, capabilityConfig, 'llm');
        providerOwners.set(providerId, creator.id);
        models.push(built);
      }
    }
    const seenIds = new Set(models.flatMap((model) => [
      model.id.toLowerCase(),
      ...model.aliases.map((alias) => alias.toLowerCase()),
    ]));
    const seenCanonical = new Set(
      models
        .filter((model) => model.canonicalIdSource !== 'openrouter')
        .map((model) => normalizeCanonicalId(model.canonicalId)),
    );
    let openRouterAdded = 0;
    for (const rec of openRouterRows) {
      const modelId = rec.id.split('/').slice(1).join('/');
      const canonicalId = rec.provider + '/' + modelId;
      const idDuplicate = seenIds.has(modelId.toLowerCase());
      const canonicalDuplicate = seenCanonical.has(normalizeCanonicalId(canonicalId));
      if (canonicalDuplicate) {
        drops.duplicateCanonicalRows += 1;
        continue;
      }
      if (idDuplicate) continue;
      seenIds.add(modelId.toLowerCase());
      seenCanonical.add(normalizeCanonicalId(canonicalId));
      const built = buildOpenRouterModel({ creator, record: rec, provenance: openRouterProvenance, capabilityConfig });
      providerOwners.set(rec.provider, creator.id);
      models.push(built);
      openRouterAdded += 1;
    }
    models.sort((a, b) => compareStrings(a.provider, b.provider) || compareStrings(a.id, b.id));
    for (const model of models) {
      model.avgCacheHitRatePct = avgCacheHitRatePctFor(model, cacheConfig);
    }

    if (factsBundles.has(creator.id)) {
      const factsBundle = factsBundles.get(creator.id);
      const activeIds = new Set(models.map((model) => model.id));
      for (const officialModel of factsBundle.facts.models) {
        if (!activeIds.has(officialModel.id)) {
          throw new Error(
            'official pricing facts model ' + officialModel.id + ' is not an active official row for ' + creator.id,
          );
        }
      }
    }

    const gap =
      models.length === 0
        ? 'no-active-official-models'
        : missingOfficialProviders.length > 0
          ? 'partial-official-provider-coverage'
          : null;

    const primaryProvider = fixture.providers[creator.officialProviders[0]];
    creators.push({
      id: creator.id,
      name: creator.name,
      vendor: creator.vendor,
      iconName: creator.iconName,
      homepage: creator.homepage,
      docsUrl: primaryProvider?.doc ?? openRouterFixture.providers?.[creator.officialProviders[0]]?.doc ?? null,
      pricingUrl: creator.pricingFacts
        ? OFFICIAL_URL
        : creator.officialModels && factsBundles.get(creator.id)?.facts?.sourceUrl
          ? factsBundles.get(creator.id).facts.sourceUrl
          : models.some((model) => model.sources.includes('openrouter')) && !models.some((model) => model.sources.includes('models.dev'))
            ? 'https://openrouter.ai/'
            : null,
      pricingProvenance: creator.pricingFacts || creator.officialModels
        ? 'official-pricing-page'
        : models.some((model) => model.sources.includes('openrouter')) && !models.some((model) => model.sources.includes('models.dev'))
          ? 'openrouter-author-catalog'
          : 'models.dev-official-provider-row',
      officialProviders: creator.officialProviders.slice(),
      canonicalNamespaces: creator.canonicalNamespaces.slice(),
      models,
      coverage: {
        officialProviders: creator.officialProviders.slice(),
        missingOfficialProviders,
        scannedRows,
        activeRows,
        modelCount: models.length,
        aliasCount: aliasesFolded,
        dropped: drops,
        canonicalGroupCount: groups.size + openRouterAdded,
      },
      gap,
    });
  }

  for (const providerId of [...providerOwners.keys()].sort(compareStrings)) {
    const provider = fixture.providers[providerId] ?? openRouterFixture.providers?.[providerId];
    const creatorId = providerOwners.get(providerId);
    providers.push({
      id: providerId,
      name: provider.name,
      official: true,
      creator: creatorId,
      api: nullableString(provider.api),
      doc: nullableString(provider.doc),
      npm: nullableString(provider.npm),
      env: Array.isArray(provider.env) ? provider.env.filter((value) => typeof value === 'string') : [],
    });
  }

  const sources = [modelsDevSource];
  if (creators.some((creator) => creator.models.some((model) => model.sources.includes('openrouter')))) {
    sources.push({
      id: 'openrouter',
      kind: 'model-parameters-and-pricing',
      url: openRouterFixture.sourceUrl,
      retrievedAt: openRouterFixture.retrievedAt,
      sha256: openRouterSha256,
      bytes: openRouterBytes,
      license: openRouterFixture.license,
      licenseUrl: openRouterFixture.licenseUrl,
      note: openRouterFixture.note,
    });
  }
  for (const [creatorId, bundle] of factsBundles) {
    if (creators.find((creator) => creator.id === creatorId)?.models.some((model) => model.sources.includes(bundle.source.id))) {
      sources.push(bundle.source);
    }
  }
  sources.sort((a, b) => compareStrings(a.id, b.id));

  const models = creators.flatMap((creator) => creator.models);
  const sumDrops = {
    otherCreatorNamespaceRows: 0,
    missingCanonicalIdRows: 0,
    malformedCanonicalIdRows: 0,
    deprecatedOnlyGroups: 0,
    duplicateCanonicalRows: 0,
  };
  for (const creator of creators) {
    for (const key of Object.keys(sumDrops)) sumDrops[key] += creator.coverage.dropped[key] || 0;
  }

  const artifact = {
    $schema: CREATOR_CATALOG_SCHEMA_URL,
    schemaVersion: '2',
    asOf: fixture.retrievedAt,
    policy: config.policy,
    creators,
    providers,
    sources,
    taxonomy: {
      kinds: KINDS.map((kind) => ({ kind, subcategories: SUBCATEGORIES[kind].slice() })),
      deferredPolicy: DEFERRED_POLICY,
    },
    icons: {
      policy: 'creator-mark-only',
      providerLogoFallback: false,
      formats: ['svg', 'png', 'webp'],
      avif: 'experimental',
      note: CREATOR_CATALOG_ICONS_NOTE,
    },
    audit: {
      creators: creators.length,
      creatorsWithActiveModels: creators.filter((creator) => creator.models.length > 0).length,
      creatorsWithGaps: creators
        .filter((creator) => creator.gap !== null)
        .map((creator) => ({ id: creator.id, gap: creator.gap })),
      models: models.length,
      providers: providers.length,
      officialRowsScanned: creators.reduce((sum, creator) => sum + creator.coverage.scannedRows, 0),
      activeRows: creators.reduce((sum, creator) => sum + creator.coverage.activeRows, 0),
      aliasCount: creators.reduce((sum, creator) => sum + creator.coverage.aliasCount, 0),
      dropped: sumDrops,
      thirdPartyProviders: 0,
      catalogSnapshot: {
        catalogCommit: scan.catalogCommit,
        catalogAsOf: scan.catalogAsOf,
        catalogModels: scan.catalogModels,
        catalogProviders: scan.catalogProviders,
        liteModels: scan.liteModels,
        liteProviders: scan.liteProviders,
        officialRows: scan.officialRows,
        officialProvidersUsed: scan.officialProvidersUsed,
        thirdPartyRows: scan.thirdPartyRows,
        thirdPartyProviders: scan.thirdPartyProviders,
        deepseekRows: scan.deepseekRows,
      },
    },
  };

  const errors = validateCreatorCatalog(artifact, schema);
  if (errors.length > 0) {
    throw new Error(
      'creator catalog validation failed:\n' +
        errors.map((error) => '  ' + (error.path || '/') + ': ' + error.message).join('\n'),
    );
  }
  return { artifact, text: renderCreatorCatalog(artifact), schema };
}

export function renderCreatorCatalog(artifact) {
  return JSON.stringify(artifact, null, 2) + '\n';
}

export function validateCreatorCatalog(artifact, schema) {
  const errors = validate(schema, artifact);
  const push = (pathLabel, message) => errors.push({ path: pathLabel, message });

  if (!artifact || !Array.isArray(artifact.creators)) {
    push('/', 'creator catalog must include creators');
    return errors;
  }
  if (artifact.creators.length < 1) push('/creators', 'must contain at least one creator');
  const creatorIds = new Set();
  const creatorById = new Map();
  const assignedProviders = new Map();
  for (const creator of artifact.creators) {
    if (creatorIds.has(creator.id)) push('/creators/' + creator.id, 'duplicate creator id');
    creatorIds.add(creator.id);
    creatorById.set(creator.id, creator);
    if (!creator.vendor) push('/creators/' + creator.id + '/vendor', 'vendor is required');
    if (!creator.iconName) push('/creators/' + creator.id + '/iconName', 'iconName is required');
    for (const providerId of creator.officialProviders) {
      if (assignedProviders.has(providerId)) {
        push('/creators/' + creator.id + '/officialProviders', 'provider assigned twice: ' + providerId);
      }
      assignedProviders.set(providerId, creator.id);
    }
    if (creator.models.length === 0 && creator.gap === null) {
      push('/creators/' + creator.id + '/gap', 'an empty creator must declare a gap');
    }
  }
  if (!creatorById.has('perplexity')) push('/creators', 'perplexity must be listed');

  const providerById = new Map();
  for (const provider of artifact.providers || []) {
    if (providerById.has(provider.id)) push('/providers/' + provider.id, 'duplicate provider');
    providerById.set(provider.id, provider);
    if (provider.official !== true) push('/providers/' + provider.id + '/official', 'must be true');
    if (!creatorById.has(provider.creator)) {
      push('/providers/' + provider.id + '/creator', 'unknown creator');
    }
    if (THIRD_PARTY_PROVIDER_EXAMPLES.includes(provider.id)) {
      push('/providers/' + provider.id, 'deployer/reseller provider is not allowed');
    }
  }

  const modelKeys = new Set();
  for (const creator of artifact.creators) {
    const activeIds = new Set(creator.models.map((model) => model.id));
    for (const model of creator.models) {
      const base = '/creators/' + creator.id + '/models/' + model.id;
      const key = model.provider + '/' + model.id;
      if (modelKeys.has(key)) push(base, 'duplicate provider/model key');
      modelKeys.add(key);
      const provider = providerById.get(model.provider);
      if (!provider) push(base + '/provider', 'provider is not in the official provider list');
      else if (provider.creator !== creator.id) push(base + '/provider', 'provider belongs to another creator');
      if (!creator.officialProviders.includes(model.provider)) {
        push(base + '/provider', 'provider is not an official provider of this creator');
      }
      if (model.vendor !== creator.vendor) push(base + '/vendor', 'vendor must be the creator');
      if (model.iconName !== creator.iconName) push(base + '/iconName', 'iconName must be the creator mark');
      if (!model.iconName) push(base + '/iconName', 'iconName must not be null');
      if (!model.canonicalId) push(base + '/canonicalId', 'canonicalId is required');
      if (model.canonicalIdSource === 'models.dev') {
        const namespace = model.canonicalId.split('/')[0];
        if (!creator.canonicalNamespaces.includes(namespace)) {
          push(base + '/canonicalId', 'canonical namespace is not declared for this creator');
        }
      } else if (model.canonicalIdSource === 'official-provider-id') {
        const namespace = model.canonicalId.split('/')[0];
        if (!model.canonicalId.startsWith(creator.id + '/') && !creator.canonicalNamespaces.includes(namespace)) {
          push(base + '/canonicalId', 'synthetic canonical id must use the creator namespace');
        }
      } else if (model.canonicalIdSource === 'openrouter') {
        if (!model.canonicalId.startsWith(model.provider + '/')) {
          push(base + '/canonicalId', 'openrouter canonical id must use the provider namespace');
        }
      }
      if (new Set(model.aliases).size !== model.aliases.length) push(base + '/aliases', 'aliases are not unique');
      for (const alias of model.aliases) {
        if (activeIds.has(alias)) push(base + '/aliases', 'alias is another active model id: ' + alias);
      }
      for (const section of ['capabilities', 'pricing']) {
        if (model[section].sourceUrl !== model.identitySource.url && section === 'capabilities' && !['deepseek-official+models.dev', 'moonshot-official'].includes(model.capabilities.source)) {
          push(base + '/' + section + '/sourceUrl', 'source URL is not the identity source');
        }
        if (!/^[a-f0-9]{64}$/.test(model[section].sha256)) push(base + '/' + section + '/sha256', 'missing sha256');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(model[section].retrievedAt)) {
          push(base + '/' + section + '/retrievedAt', 'missing retrieval date');
        }
      }
      const pricing = model.pricing;
      if (pricing.baseline === null) {
        if (pricing.status !== 'missing-token-price') {
          push(base + '/pricing/status', 'null baseline must be explicit as missing-token-price');
        }
      } else if (pricing.baseline.input === undefined && pricing.baseline.output === undefined) {
        push(base + '/pricing/baseline', 'baseline must carry an input or output price');
      }
      if (pricing.status === 'official-time-tiers') {
        if (!Array.isArray(pricing.timeTiers) || pricing.timeTiers.length !== 2) {
          push(base + '/pricing/timeTiers', 'official pricing must carry off-peak and peak tiers');
        }
        if (pricing.source !== 'deepseek-official') {
          push(base + '/pricing/source', 'official time tiers must come from the official page');
        }
      }
      if (creator.id === 'deepseek' && (model.id === 'deepseek-flash' || model.id === 'deepseek-v4-pro')) {
        if (model.pricing.source !== 'deepseek-official') {
          push(base + '/pricing/source', 'DeepSeek pricing must come from the official page');
        }
      }
    }
  }

  const models = artifact.creators.flatMap((creator) => creator.models);
  for (const creator of artifact.creators) {
    for (const model of creator.models) {
      const caps = model.capabilities;
      const base = '/creators/' + creator.id + '/models/' + model.id + '/capabilities';
      if (caps.reasoningModes !== undefined) {
        if (!Array.isArray(caps.reasoningModes) || caps.reasoningModes.length === 0) {
          push(base + '/reasoningModes', 'reasoningModes must be a non-empty array when present');
        } else if (caps.reasoningModes.some((mode) => !['toggle', 'effort', 'budget_tokens'].includes(mode))) {
          push(base + '/reasoningModes', 'unknown reasoning mode');
        }
      }
      if (caps.reasoningEffort !== undefined) {
        const values = caps.reasoningEffort?.values;
        if (!Array.isArray(values) || values.length === 0) {
          push(base + '/reasoningEffort/values', 'reasoningEffort.values must be non-empty');
        } else if (values.some((value) => !['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(value))) {
          push(base + '/reasoningEffort/values', 'unknown reasoning effort level');
        }
        if (caps.reasoningEffort?.default !== undefined && !(values || []).includes(caps.reasoningEffort.default)) {
          push(base + '/reasoningEffort/default', 'reasoningEffort.default must be one of values');
        }
        if (caps.reasoningEffort?.mandatory !== undefined && typeof caps.reasoningEffort.mandatory !== 'boolean') {
          push(base + '/reasoningEffort/mandatory', 'reasoningEffort.mandatory must be boolean');
        }
      }
      if (caps.reasoningBudget !== undefined) {
        const min = caps.reasoningBudget?.min;
        const max = caps.reasoningBudget?.max;
        if (min === undefined && max === undefined) push(base + '/reasoningBudget', 'reasoningBudget needs min or max');
        if (min !== undefined && max !== undefined && min > max) push(base + '/reasoningBudget', 'min must not exceed max');
      }
      if (caps.reasoningModes?.includes('effort') && caps.reasoningEffort === undefined) {
        push(base + '/reasoningEffort', 'effort mode should publish reasoningEffort values');
      }
      if (caps.reasoningEffort !== undefined && !caps.reasoningModes?.includes('effort')) {
        push(base + '/reasoningModes', 'reasoningEffort requires effort in reasoningModes');
      }
    }
  }
  if (artifact.audit?.models !== models.length) push('/audit/models', 'audit does not match model count');
  if (artifact.audit?.providers !== (artifact.providers || []).length) {
    push('/audit/providers', 'audit does not match provider count');
  }
  if (artifact.audit?.thirdPartyProviders !== 0) push('/audit/thirdPartyProviders', 'must be zero');
  if (artifact.icons?.providerLogoFallback !== false) {
    push('/icons/providerLogoFallback', 'provider logo fallback must be false');
  }
  const sourceIds = (artifact.sources || []).map((source) => source.id).sort();
  if (!sourceIds.includes('models.dev')) push('/sources', 'models.dev source is required');
  const deepseek = artifact.creators.find((creator) => creator.id === 'deepseek');
  if (deepseek) {
    const deepseekIds = new Set(deepseek.models.map((model) => model.id));
    for (const expectedId of ['deepseek-flash', 'deepseek-v4-pro']) {
      if (!deepseekIds.has(expectedId)) push('/creators/deepseek/models', 'must contain ' + expectedId);
    }
    if (!sourceIds.includes('deepseek-pricing')) push('/sources', 'deepseek-pricing source is required');
  }
  return errors;
}

export function renderCreatorArtifact(artifact) {
  return JSON.stringify(artifact, null, 2) + '\n';
}

/**
 * Read fixtures, build, validate, and return the exact bytes.
 */
export async function buildCreatorArtifact({ root = ROOT } = {}) {
  const officialPath = path.join(root, path.relative(ROOT, OFFICIAL_FACTS_FIXTURE));
  const modelsDevPath = path.join(root, path.relative(ROOT, MODELS_DEV_FIXTURE));
  const catalogScanPath = path.join(root, path.relative(ROOT, CATALOG_SCAN_FIXTURE));
  const schemaPath = path.join(root, path.relative(ROOT, SCHEMA_PATH));
  const [officialRaw, modelsDevRaw, catalogScanRaw, schemaText, cacheHitRaw] = await Promise.all([
    readFile(officialPath),
    readFile(modelsDevPath),
    readFile(catalogScanPath),
    readFile(schemaPath, 'utf8'),
    readFile(path.join(root, path.relative(ROOT, CACHE_HIT_DEFAULTS_PATH)), 'utf8'),
  ]);
  const officialFacts = JSON.parse(officialRaw.toString('utf8'));
  const modelsDev = JSON.parse(modelsDevRaw.toString('utf8'));
  const catalogScan = JSON.parse(catalogScanRaw.toString('utf8'));
  const schema = JSON.parse(schemaText);
  const cacheConfig = cacheHitConfig(JSON.parse(cacheHitRaw));
  const artifact = buildDeepSeekArtifact({
    officialFacts,
    modelsDev,
    modelsDevSha256: createHash('sha256').update(modelsDevRaw).digest('hex'),
    modelsDevBytes: modelsDevRaw.length,
    catalogScan,
    cacheHitDefaults: {
      'deepseek-flash': avgCacheHitRatePctFor(
        {
          provider: 'deepseek',
          id: 'deepseek-flash',
          kind: 'llm',
          creator: 'deepseek',
          capabilities: { releaseDate: '2026-12-14' },
          pricing: {
            baseline: { input: 1, output: 4, cacheRead: 0.02 },
            tiers: [],
            timeTiers: [{ id: 'off-peak', prices: { input: 1, output: 4, cacheRead: 0.02 } }],
          },
        },
        cacheConfig,
      ),
      'deepseek-v4-pro': avgCacheHitRatePctFor(
        {
          provider: 'deepseek',
          id: 'deepseek-v4-pro',
          kind: 'llm',
          creator: 'deepseek',
          capabilities: { releaseDate: '2026-08-13' },
          pricing: {
            baseline: { input: 4.5, output: 13.5, cacheRead: 0.15 },
            tiers: [],
            timeTiers: [{ id: 'off-peak', prices: { input: 4.5, output: 13.5, cacheRead: 0.15 } }],
          },
        },
        cacheConfig,
      ),
    },
  });
  const errors = validateCreatorArtifact(artifact, schema);
  if (errors.length > 0) {
    throw new Error(
      'creator artifact validation failed:\n' +
        errors.map((error) => '  ' + (error.path || '/') + ': ' + error.message).join('\n'),
    );
  }
  return { artifact, text: renderCreatorArtifact(artifact), schema };
}

function parseArgs(argv) {
  const args = { check: false, out: DEFAULT_OUT, catalogOut: DEFAULT_CATALOG_OUT, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--check') {
      args.check = true;
    } else if (arg === '--out') {
      index += 1;
      if (!argv[index]) throw new Error('--out requires a path');
      args.out = path.resolve(argv[index]);
    } else if (arg === '--catalog-out') {
      index += 1;
      if (!argv[index]) throw new Error('--catalog-out requires a path');
      args.catalogOut = path.resolve(argv[index]);
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  return args;
}

async function checkCommitted(filePath, text, label) {
  let committed;
  try {
    committed = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      console.error('check failed: ' + filePath + ' does not exist');
      return false;
    }
    throw error;
  }
  if (committed !== text) {
    console.error('check failed: ' + filePath + ' differs from a build of the committed fixtures');
    return false;
  }
  console.error('check ok: ' + label + ' ' + filePath);
  return true;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node scripts/build-creators.mjs [--check] [--out <path>] [--catalog-out <path>]',
    );
    return;
  }
  const { artifact, text } = await buildCreatorArtifact();
  const { artifact: catalog, text: catalogText } = await buildCreatorCatalog();
  if (args.check) {
    let ok = true;
    ok = (await checkCommitted(args.out, text, 'DeepSeek artifact')) && ok;
    ok = (await checkCommitted(args.catalogOut, catalogText, 'creator catalog')) && ok;
    if (!ok) process.exitCode = 1;
    return;
  }
  await mkdir(path.dirname(args.out), { recursive: true });
  await writeFile(args.out, text, 'utf8');
  await mkdir(path.dirname(args.catalogOut), { recursive: true });
  await writeFile(args.catalogOut, catalogText, 'utf8');
  console.error(
    'wrote ' +
      args.out +
      ' (' +
      artifact.audit.artifact.activeModels +
      ' active models, ' +
      artifact.audit.artifact.providers +
      ' provider, ' +
      artifact.audit.artifact.thirdPartyProviders +
      ' third-party providers, ' +
      artifact.audit.artifact.aliasesFolded +
      ' aliases)',
  );
  console.error(
    'wrote ' +
      args.catalogOut +
      ' (' +
      catalog.audit.creators +
      ' creators, ' +
      catalog.audit.creatorsWithActiveModels +
      ' with active models, ' +
      catalog.audit.models +
      ' models, ' +
      catalog.audit.providers +
      ' official providers, ' +
      catalog.audit.dropped.otherCreatorNamespaceRows +
      ' other-creator rows dropped, ' +
      catalog.audit.dropped.deprecatedOnlyGroups +
      ' deprecated-only groups dropped)',
  );
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('creator build failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
