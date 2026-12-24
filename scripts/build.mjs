#!/usr/bin/env node
// Build the public catalog artifacts from documented upstreams.
//
// Determinism: every artifact is a pure function of the fetched upstream
// bytes, this repo's code, the curated mainstream config, and the explicit
// `asOf` date (default UTC today). There are no hidden wall-clock timestamps:
// the full snapshot carries none (freshness is the git commit date plus the
// per-source sha256 in `sources`), while the lite snapshot records its
// explicit `asOf`/selection metadata so a fixed date reproduces byte-identical
// output.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODELS_DEV_PRICE_FIELDS,
  priceLineFromFields,
  priceLineFromOpenRouter,
} from './lib/price.mjs';
import {
  DEFAULT_CONFIG_PATH,
  buildLiteCatalog,
  isValidIsoDate,
  loadMainstreamConfig,
} from './lib/lite.mjs';
import {
  serializeColumnsSidecar,
  serializeCsvForCatalog,
} from './lib/csv.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DIR = path.join(ROOT, 'dist');
const DEFAULT_OUT = path.join(DEFAULT_DIR, 'models.json');
const DEFAULT_CONFIG = path.join(ROOT, DEFAULT_CONFIG_PATH);
const ARTIFACT_NAMES = {
  lite: 'models.lite.json',
  csv: 'models.csv',
  liteCsv: 'models.lite.csv',
  columns: 'models.csv.columns.json',
};
const SCHEMA_PATH = 'schema/v1/models-catalog.schema.json';
const SCHEMA_VERSION = '1';
const SCHEMA_URL = 'https://raw.githubusercontent.com/jixoai/models-json/main/' + SCHEMA_PATH;

export const KINDS = ['llm', 'realtime', 'image', 'audio', 'embedding', 'systemone', 'video'];
export const SUBCATEGORIES = {
  llm: ['chat', 'reasoning', 'code', 'vision'],
  realtime: ['voice'],
  image: ['t2i', 'i2i'],
  audio: ['asr', 'tts'],
  embedding: ['text'],
  systemone: ['moderation', 'guardrail', 'classification', 'rerank', 'scoring'],
  video: ['t2v', 'i2v'],
};
export const DEFERRED_POLICY =
  'Only first-class subcategory tokens are emitted. Deferred tokens (ocr, omni, inpaint, upscale, ' +
  'voice-clone, music, multimodal, v2v, lip-sync) are vocabulary-only and never appear in a snapshot.';

const SOURCE_MODELS_DEV = {
  id: 'models.dev',
  url: 'https://models.dev/api.json?type=all',
  license: 'MIT',
  licenseUrl: 'https://github.com/anomalyco/models.dev/blob/dev/LICENSE',
};
const SOURCE_OPENROUTER = {
  id: 'openrouter-models-json',
  url: 'https://raw.githubusercontent.com/kj-9/openrouter-models-json/main/models.json',
  // Some networks throttle raw.githubusercontent; the jsDelivr mirror serves the
  // same repository file. sources[].url records the canonical primary endpoint
  // so the snapshot does not vary with network routing; sha256/bytes cover the
  // exact fetched bytes.
  fallbackUrls: ['https://cdn.jsdelivr.net/gh/kj-9/openrouter-models-json@main/models.json'],
  license: null,
  licenseUrl: null,
};

const MODALITY_TOKENS = new Set(['text', 'image', 'audio', 'video', 'pdf']);

// models.dev `type` values (present via ?type=all). Missing type falls back to
// modality facts; unknown types are not turned into guesses.
const MODEL_TYPE_TO_KIND = {
  chat: 'llm',
  image: 'image',
  video: 'video',
  transcription: 'audio',
  speech: 'audio',
  embedding: 'embedding',
  reranking: 'systemone',
  realtime: 'realtime',
  decision: 'systemone',
};

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function fetchText(source, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const attempts = options.attempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 60000;
  const log = options.log ?? (() => {});
  const urls = [source.url, ...(source.fallbackUrls ?? [])];
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    for (const url of urls) {
      try {
        const response = await fetchImpl(url, {
          headers: { 'user-agent': 'jixoai-models-json/1' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) throw new Error('HTTP ' + response.status + ' from ' + url);
        const buffer = Buffer.from(await response.arrayBuffer());
        return {
          text: buffer.toString('utf8'),
          sha256: createHash('sha256').update(buffer).digest('hex'),
          bytes: buffer.length,
          url,
        };
      } catch (error) {
        lastError = error;
        log('fetch attempt ' + attempt + ' failed for ' + url + ': ' + error.message);
      }
    }
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastError;
}

async function loadSource(source, options = {}) {
  if (options.file) {
    const buffer = await readFile(options.file);
    return {
      text: buffer.toString('utf8'),
      sha256: createHash('sha256').update(buffer).digest('hex'),
      bytes: buffer.length,
      url: source.url,
    };
  }
  return fetchText(source, options);
}

function assertObject(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(label + ' must be a JSON object');
  }
  return value;
}

function loadModelsDev(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch (error) {
    throw new Error('models.dev payload is not valid JSON: ' + error.message);
  }
  assertObject(payload, 'models.dev payload');
  const entries = Object.entries(payload);
  if (entries.length === 0) throw new Error('models.dev payload contains no providers');
  for (const [providerId, provider] of entries) {
    assertObject(provider, 'models.dev provider ' + providerId);
    if (provider.models === null || typeof provider.models !== 'object' || Array.isArray(provider.models)) {
      throw new Error('models.dev provider ' + providerId + ' has no models object');
    }
  }
  return payload;
}

function loadOpenRouter(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch (error) {
    throw new Error('openrouter payload is not valid JSON: ' + error.message);
  }
  if (!Array.isArray(payload)) throw new Error('openrouter payload must be a JSON array');
  const byId = new Map();
  for (const record of payload) {
    assertObject(record, 'openrouter record');
    if (typeof record.id !== 'string' || record.id === '') {
      throw new Error('openrouter record has no stable id');
    }
    if (byId.has(record.id)) throw new Error('duplicate openrouter model id: ' + record.id);
    byId.set(record.id, record);
  }
  return byId;
}

function normalizeModalityList(list, label) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(label + ' must be a non-empty array');
  }
  const tokens = [];
  const seen = new Set();
  for (const raw of list) {
    // OpenRouter calls documents "file"; the Keel vocabulary uses pdf.
    const token = raw === 'file' ? 'pdf' : raw;
    if (!MODALITY_TOKENS.has(token)) {
      throw new Error(label + ' contains unsupported modality ' + JSON.stringify(raw));
    }
    if (!seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }
  return tokens;
}

export function modalitiesFromRecord(modalities, label) {
  assertObject(modalities, label);
  return {
    input: normalizeModalityList(modalities.input, label + '.input'),
    output: normalizeModalityList(modalities.output, label + '.output'),
  };
}

function modalitiesFromArchitecture(architecture, label) {
  assertObject(architecture, label);
  if (Array.isArray(architecture.input_modalities) && Array.isArray(architecture.output_modalities)) {
    return {
      input: normalizeModalityList(architecture.input_modalities, label + '.input_modalities'),
      output: normalizeModalityList(architecture.output_modalities, label + '.output_modalities'),
    };
  }
  const raw = typeof architecture.modality === 'string' ? architecture.modality : '';
  const parts = raw.split('->');
  if (parts.length !== 2) throw new Error(label + ' has no usable modality description');
  return {
    input: normalizeModalityList(parts[0].split('+'), label + '.modality input'),
    output: normalizeModalityList(parts[1].split('+'), label + '.modality output'),
  };
}

export function kindFromModelsDevType(type, modalities, label) {
  if (typeof type === 'string' && Object.prototype.hasOwnProperty.call(MODEL_TYPE_TO_KIND, type)) {
    return MODEL_TYPE_TO_KIND[type];
  }
  if (type !== undefined && type !== null && typeof type !== 'string') {
    throw new Error(label + ' has a non-string type');
  }
  const output = new Set(modalities.output);
  if (output.has('video')) return 'video';
  if (output.has('image') && !output.has('text') && !output.has('audio')) return 'image';
  if (output.has('audio') && !output.has('text')) return 'audio';
  return 'llm';
}

function kindFromOpenRouterModalities(modalities) {
  const input = new Set(modalities.input);
  const output = new Set(modalities.output);
  if (output.has('video')) return 'video';
  // Image-output chat models (e.g. image generation/editing) normally accept
  // text/image input only; routers that advertise every modality stay llm.
  if (output.has('image') && !(input.has('audio') || input.has('video') || input.has('pdf'))) return 'image';
  if (output.has('audio') && !output.has('text')) return 'audio';
  return 'llm';
}

export function deriveSubcategories(kind, facts) {
  const input = new Set(facts.modalities.input);
  const output = new Set(facts.modalities.output);
  const derived = new Set();
  if (kind === 'llm') {
    derived.add('chat');
    if (facts.reasoning === true) derived.add('reasoning');
    if (input.has('image') || input.has('video')) derived.add('vision');
  } else if (kind === 'realtime') {
    if (input.has('audio') || output.has('audio')) derived.add('voice');
  } else if (kind === 'image') {
    if (input.has('text')) derived.add('t2i');
    if (input.has('image')) derived.add('i2i');
  } else if (kind === 'audio') {
    // Only explicit upstream type is evidence for asr/tts; music-ish audio
    // output stays unsubcategorized instead of being mislabeled as TTS.
    if (facts.type === 'transcription') derived.add('asr');
    if (facts.type === 'speech') derived.add('tts');
  } else if (kind === 'embedding') {
    if (input.size > 0 && [...input].every((token) => token === 'text')) derived.add('text');
    // multimodal embeddings are a deferred subcategory: not emitted.
  } else if (kind === 'systemone') {
    if (facts.type === 'reranking') derived.add('rerank');
    // decision models do not name a first-class subcategory; leave empty.
  } else if (kind === 'video') {
    if (input.has('text')) derived.add('t2v');
    if (input.has('image')) derived.add('i2v');
  }
  return SUBCATEGORIES[kind].filter((token) => derived.has(token));
}

function nonNegativeIntegerOrNull(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function nullableString(value) {
  return typeof value === 'string' && value !== '' ? value : null;
}

function unixSecondsToDate(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value * 1000).toISOString().slice(0, 10);
}

function capabilitiesFromModelsDev(model, modalities) {
  const limit = model.limit && typeof model.limit === 'object' ? model.limit : {};
  const capabilities = {
    modalities,
    contextWindow: nonNegativeIntegerOrNull(limit.context),
    maxOutput: nonNegativeIntegerOrNull(limit.output),
  };
  const booleanFields = [
    ['reasoning', 'reasoning'],
    ['tool_call', 'toolCall'],
    ['structured_output', 'structuredOutput'],
    ['attachment', 'attachment'],
    ['temperature', 'temperature'],
    ['open_weights', 'openWeights'],
  ];
  for (const [sourceKey, targetKey] of booleanFields) {
    if (typeof model[sourceKey] === 'boolean') capabilities[targetKey] = model[sourceKey];
  }
  const reasoning = reasoningControlsFromOptions(model.reasoning_options);
  if (reasoning.reasoningModes.length > 0) capabilities.reasoningModes = reasoning.reasoningModes;
  if (reasoning.reasoningEffortLevels.length > 0) capabilities.reasoningEffort = { values: reasoning.reasoningEffortLevels };
  if (reasoning.reasoningBudget) capabilities.reasoningBudget = reasoning.reasoningBudget;
  capabilities.knowledgeCutoff = nullableString(model.knowledge);
  capabilities.releaseDate = nullableString(model.release_date);
  capabilities.lastUpdated = nullableString(model.last_updated);
  capabilities.status = nullableString(model.status);
  return capabilities;
}

const REASONING_EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

function reasoningControlsFromOptions(options) {
  const modes = new Set();
  let levels = [];
  let budget = null;
  for (const option of Array.isArray(options) ? options : []) {
    if (!option || typeof option !== 'object') continue;
    if (option.type === 'toggle') modes.add('toggle');
    if (option.type === 'effort') {
      const values = new Set(
        (Array.isArray(option.values) ? option.values : [])
          .filter((value) => typeof value === 'string')
          .map((value) => value.toLowerCase()),
      );
      levels = REASONING_EFFORT_ORDER.filter((value) => values.has(value));
      if (levels.length > 0) modes.add('effort');
    }
    if (option.type === 'budget_tokens') {
      modes.add('budget_tokens');
      budget = { ...(budget || {}) };
      if (Number.isInteger(option.min) && option.min >= 0) budget.min = option.min;
      if (Number.isInteger(option.max) && option.max >= 0) budget.max = option.max;
      if (Object.keys(budget).length === 0) budget = null;
    }
  }
  return {
    reasoningModes: ['toggle', 'effort', 'budget_tokens'].filter((mode) => modes.has(mode)),
    reasoningEffortLevels: levels,
    reasoningBudget: budget,
  };
}

function capabilitiesFromOpenRouter(record, modalities) {
  const supported = Array.isArray(record.supported_parameters)
    ? record.supported_parameters.filter((value) => typeof value === 'string')
    : [];
  const supportedSet = new Set(supported);
  const top = record.top_provider && typeof record.top_provider === 'object' ? record.top_provider : {};
  const capabilities = {
    modalities,
    contextWindow: nonNegativeIntegerOrNull(top.context_length ?? record.context_length),
    maxOutput: nonNegativeIntegerOrNull(top.max_completion_tokens),
  };
  // Positive facts only: missing advertising bits stay unknown (omitted).
  if (supportedSet.has('reasoning') || supportedSet.has('include_reasoning') || supportedSet.has('reasoning_effort')) {
    capabilities.reasoning = true;
  }
  if (supportedSet.has('tools') || supportedSet.has('tool_choice')) capabilities.toolCall = true;
  if (supportedSet.has('structured_outputs') || supportedSet.has('response_format')) {
    capabilities.structuredOutput = true;
  }
  if (modalities.input.includes('image') || modalities.input.includes('pdf')) {
    capabilities.attachment = true;
  }
  if (supportedSet.has('temperature')) capabilities.temperature = true;
  if (typeof record.is_open_weight === 'boolean') capabilities.openWeights = record.is_open_weight;
  capabilities.knowledgeCutoff = nullableString(record.knowledge_cutoff);
  capabilities.releaseDate = unixSecondsToDate(record.created);
  capabilities.lastUpdated = null;
  capabilities.status = null;
  const reasoningObject = record.reasoning && typeof record.reasoning === 'object' && !Array.isArray(record.reasoning)
    ? record.reasoning
    : null;
  const effortValues = new Set(
    Array.isArray(reasoningObject?.supported_efforts)
      ? reasoningObject.supported_efforts.filter((value) => typeof value === 'string').map((value) => value.toLowerCase())
      : [],
  );
  const effortLevels = REASONING_EFFORT_ORDER.filter((value) => effortValues.has(value));
  if (effortLevels.length > 0) {
    capabilities.reasoningModes = ['effort'];
    capabilities.reasoningEffort = {
      values: effortLevels,
      ...(typeof reasoningObject.default_effort === 'string' && effortValues.has(reasoningObject.default_effort.toLowerCase())
        ? { default: reasoningObject.default_effort.toLowerCase() }
        : {}),
    };
  } else if (supportedSet.has('reasoning_effort')) {
    capabilities.reasoningModes = ['effort'];
  }
  if (record.webSearch === true || (record.pricing && record.pricing.web_search !== undefined) || supportedSet.has('web_search_options')) {
    capabilities.webSearch = true;
  }
  if (record.systemMessages === true) capabilities.systemMessages = true;
  if (record.midConversationSystemMessages === true) capabilities.midConversationSystemMessages = true;
  if (supported.length > 0) {
    capabilities.supportedParameters = supported.slice().sort(compareStrings);
  }
  return capabilities;
}

function mergeTier(map, threshold, line) {
  map.set(threshold, { ...(map.get(threshold) || {}), ...line });
}

function tiersFromModelsDev(cost) {
  if (cost === null || typeof cost !== 'object' || Array.isArray(cost)) return [];
  const byThreshold = new Map();
  if (Array.isArray(cost.tiers)) {
    for (const tier of cost.tiers) {
      if (tier === null || typeof tier !== 'object' || Array.isArray(tier)) continue;
      const meta = tier.tier;
      if (!meta || meta.type !== 'context') continue;
      if (!Number.isInteger(meta.size) || meta.size < 0) continue;
      const line = priceLineFromFields(tier, MODELS_DEV_PRICE_FIELDS);
      if (line) mergeTier(byThreshold, meta.size, line);
    }
  }
  // Legacy duplicate of a 200k context tier; only used when no tiers exist.
  if (byThreshold.size === 0 && cost.context_over_200k && typeof cost.context_over_200k === 'object') {
    const line = priceLineFromFields(cost.context_over_200k, MODELS_DEV_PRICE_FIELDS);
    if (line) mergeTier(byThreshold, 200000, line);
  }
  return [...byThreshold.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([minContextTokens, baseline]) => ({ minContextTokens, baseline, source: 'models.dev' }));
}

function tiersFromOpenRouter(pricing) {
  if (pricing === null || typeof pricing !== 'object' || Array.isArray(pricing)) return [];
  if (!Array.isArray(pricing.overrides)) return [];
  const byThreshold = new Map();
  for (const override of pricing.overrides) {
    if (override === null || typeof override !== 'object' || Array.isArray(override)) continue;
    const threshold = override.min_prompt_tokens;
    if (!Number.isInteger(threshold) || threshold < 0) continue;
    // Time-window overrides are not context tiers; they stay in raw pricing.
    if (override.utc_start !== undefined || override.utc_end !== undefined || override.utc_days !== undefined) continue;
    const line = priceLineFromOpenRouter(pricing, override);
    if (line) mergeTier(byThreshold, threshold, line);
  }
  return [...byThreshold.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([minContextTokens, baseline]) => ({ minContextTokens, baseline, source: 'openrouter-models-json' }));
}

function buildPricing(modelsDevCost, openRouterPricing) {
  const modelsDevLine = priceLineFromFields(modelsDevCost, MODELS_DEV_PRICE_FIELDS);
  const modelsDevTiers = tiersFromModelsDev(modelsDevCost);
  const openRouterLine = priceLineFromOpenRouter(openRouterPricing);
  const openRouterTiers = tiersFromOpenRouter(openRouterPricing);

  let baseline = null;
  let tiers = [];
  let source = null;
  if (modelsDevLine) {
    baseline = modelsDevLine;
    source = 'models.dev';
    tiers = modelsDevTiers.length > 0 ? modelsDevTiers : openRouterTiers;
  } else if (openRouterLine) {
    baseline = openRouterLine;
    source = 'openrouter-models-json';
    tiers = openRouterTiers;
  }
  if (baseline === null) tiers = [];

  const pricing = {
    currency: 'USD',
    unit: 'per_1m_tokens',
    baseline,
    tiers,
    source,
  };
  const raw = {};
  if (modelsDevCost !== null && typeof modelsDevCost === 'object' && !Array.isArray(modelsDevCost)) {
    raw.modelsDev = modelsDevCost;
  }
  if (openRouterPricing !== null && typeof openRouterPricing === 'object' && !Array.isArray(openRouterPricing)) {
    raw.openrouter = openRouterPricing;
  }
  if (Object.keys(raw).length > 0) pricing.raw = raw;
  return pricing;
}

function buildProvider(providerId, provider) {
  const result = {
    id: providerId,
    name: nullableString(provider.name) || providerId,
  };
  if (nullableString(provider.api)) result.api = provider.api;
  if (nullableString(provider.doc)) result.doc = provider.doc;
  if (Array.isArray(provider.env) && provider.env.length > 0) {
    result.env = provider.env.filter((value) => typeof value === 'string');
  }
  if (nullableString(provider.npm)) result.npm = provider.npm;
  return result;
}

function buildModelFromModelsDev(providerId, modelId, model, openRouterRecord) {
  const label = 'models.dev ' + providerId + '/' + modelId;
  assertObject(model, label);
  const modalities = modalitiesFromRecord(model.modalities, label + '.modalities');
  const kind = kindFromModelsDevType(model.type, modalities, label);
  const capabilities = capabilitiesFromModelsDev(model, modalities);
  const sources = ['models.dev'];
  if (openRouterRecord) {
    sources.push('openrouter-models-json');
    const supported = Array.isArray(openRouterRecord.supported_parameters)
      ? openRouterRecord.supported_parameters.filter((value) => typeof value === 'string')
      : [];
    if (supported.length > 0) capabilities.supportedParameters = supported.slice().sort(compareStrings);
  }
  return {
    provider: providerId,
    id: modelId,
    displayName: nullableString(model.name) || modelId,
    family: nullableString(model.family),
    kind,
    subcategories: deriveSubcategories(kind, {
      type: model.type,
      modalities,
      reasoning: model.reasoning === true,
    }),
    capabilities,
    pricing: buildPricing(model.cost, openRouterRecord ? openRouterRecord.pricing : null),
    sources,
  };
}

function buildModelFromOpenRouter(record) {
  const label = 'openrouter ' + record.id;
  const modalities = modalitiesFromArchitecture(record.architecture, label + '.architecture');
  const supported = Array.isArray(record.supported_parameters)
    ? record.supported_parameters.filter((value) => typeof value === 'string')
    : [];
  const reasoning = supported.some(
    (value) => value === 'reasoning' || value === 'include_reasoning' || value === 'reasoning_effort',
  );
  const kind = kindFromOpenRouterModalities(modalities);
  return {
    provider: 'openrouter',
    id: record.id,
    displayName: nullableString(record.name) || record.id,
    family: null,
    kind,
    subcategories: deriveSubcategories(kind, { type: null, modalities, reasoning }),
    capabilities: capabilitiesFromOpenRouter(record, modalities),
    pricing: buildPricing(null, record.pricing),
    sources: ['openrouter-models-json'],
  };
}

function buildSources(modelsDevSource, openRouterSource) {
  const sources = [
    {
      id: SOURCE_MODELS_DEV.id,
      url: modelsDevSource.url,
      status: 'available',
      sha256: modelsDevSource.sha256,
      bytes: modelsDevSource.bytes,
      license: SOURCE_MODELS_DEV.license,
      licenseUrl: SOURCE_MODELS_DEV.licenseUrl,
    },
  ];
  if (openRouterSource) {
    sources.push({
      id: SOURCE_OPENROUTER.id,
      // Record the canonical upstream endpoint, not the mirror that happened
      // to answer: the bytes (and their sha256) are identical across the raw
      // and jsDelivr mirrors, and a network-dependent URL would make a fixed
      // upstream snapshot differ between CI runners and local builds.
      url: SOURCE_OPENROUTER.url,
      status: 'available',
      sha256: openRouterSource.sha256,
      bytes: openRouterSource.bytes,
      license: SOURCE_OPENROUTER.license,
      licenseUrl: SOURCE_OPENROUTER.licenseUrl,
    });
  } else {
    sources.push({
      id: SOURCE_OPENROUTER.id,
      url: SOURCE_OPENROUTER.url,
      status: 'unavailable',
      license: SOURCE_OPENROUTER.license,
      licenseUrl: SOURCE_OPENROUTER.licenseUrl,
      note: 'Upstream fetch or parse failed; this build contains models.dev data only. No values were fabricated.',
    });
  }
  return sources;
}

function summarize(catalog, extra) {
  const kinds = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
  let baselineMissing = 0;
  let tiered = 0;
  for (const model of catalog.models) {
    kinds[model.kind] += 1;
    if (model.pricing.baseline === null) baselineMissing += 1;
    if (model.pricing.tiers.length > 0) tiered += 1;
  }
  return {
    providers: catalog.providers.length,
    models: catalog.models.length,
    kinds,
    baselineMissing,
    tiered,
    ...extra,
  };
}

export async function buildCatalog(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const log = options.log ?? (() => {});

  const modelsDevSource = await loadSource(SOURCE_MODELS_DEV, {
    fetchImpl,
    log,
    file: options.modelsDevFile,
  });
  const modelsDev = loadModelsDev(modelsDevSource.text);

  let openRouterById = null;
  let openRouterSource = null;
  let openRouterError = null;
  try {
    const source = await loadSource(SOURCE_OPENROUTER, {
      fetchImpl,
      log,
      file: options.openRouterFile,
    });
    openRouterById = loadOpenRouter(source.text);
    openRouterSource = source;
  } catch (error) {
    openRouterError = error;
    log('openrouter-models-json unavailable; building from models.dev only: ' + error.message);
  }

  const providers = [];
  const models = [];
  const matchedOpenRouterIds = new Set();
  const providerIds = Object.keys(modelsDev).sort(compareStrings);
  for (const providerId of providerIds) {
    const provider = modelsDev[providerId];
    providers.push(buildProvider(providerId, provider));
    const modelIds = Object.keys(provider.models).sort(compareStrings);
    for (const modelId of modelIds) {
      const record = providerId === 'openrouter' && openRouterById ? openRouterById.get(modelId) : null;
      if (record) matchedOpenRouterIds.add(modelId);
      models.push(buildModelFromModelsDev(providerId, modelId, provider.models[modelId], record));
    }
  }

  let openRouterOnly = 0;
  if (openRouterById) {
    if (!providers.some((provider) => provider.id === 'openrouter')) {
      throw new Error('models.dev no longer publishes the "openrouter" provider, but openrouter-only models need it');
    }
    const unmatched = [...openRouterById.keys()].filter((id) => !matchedOpenRouterIds.has(id)).sort(compareStrings);
    openRouterOnly = unmatched.length;
    for (const id of unmatched) models.push(buildModelFromOpenRouter(openRouterById.get(id)));
  }

  models.sort((a, b) => compareStrings(a.provider, b.provider) || compareStrings(a.id, b.id));
  providers.sort((a, b) => compareStrings(a.id, b.id));

  const catalog = {
    $schema: SCHEMA_URL,
    schemaVersion: SCHEMA_VERSION,
    sources: buildSources(modelsDevSource, openRouterSource),
    taxonomy: {
      kinds: KINDS.map((kind) => ({ kind, subcategories: SUBCATEGORIES[kind].slice() })),
      deferredPolicy: DEFERRED_POLICY,
    },
    providers,
    models,
  };

  return {
    catalog,
    stats: summarize(catalog, {
      openRouterOnly,
      openRouterMatched: matchedOpenRouterIds.size,
      openRouterError: openRouterError ? String(openRouterError.message) : null,
    }),
  };
}

/**
 * Render every artifact as exact bytes. Pure function of the full catalog,
 * parsed mainstream config, explicit asOf date, and config path; no wall-clock
 * state. The full models.json serialization is unchanged from schema v1.
 */
export function renderArtifacts(catalog, options = {}) {
  const { asOf, mainstreamConfig, configPath = DEFAULT_CONFIG_PATH } = options;
  if (!isValidIsoDate(asOf)) {
    throw new Error('renderArtifacts requires a valid YYYY-MM-DD asOf date');
  }
  if (!mainstreamConfig) throw new Error('renderArtifacts requires a parsed mainstream config');
  const liteCatalog = buildLiteCatalog(catalog, {
    asOf,
    config: mainstreamConfig,
    configPath,
  });
  return {
    artifacts: {
      full: JSON.stringify(catalog, null, 2) + '\n',
      lite: JSON.stringify(liteCatalog, null, 2) + '\n',
      csv: serializeCsvForCatalog(catalog),
      liteCsv: serializeCsvForCatalog(liteCatalog),
      columns: serializeColumnsSidecar(),
    },
    liteCatalog,
  };
}

function parseArgs(argv) {
  const args = {
    check: false,
    out: null,
    outDir: null,
    asOf: null,
    config: DEFAULT_CONFIG,
    help: false,
    modelsDevFile: null,
    openRouterFile: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--check') {
      args.check = true;
    } else if (arg === '--out') {
      index += 1;
      if (!argv[index]) throw new Error('--out requires a path');
      args.out = path.resolve(argv[index]);
    } else if (arg === '--out-dir') {
      index += 1;
      if (!argv[index]) throw new Error('--out-dir requires a path');
      args.outDir = path.resolve(argv[index]);
    } else if (arg === '--as-of') {
      index += 1;
      if (!argv[index]) throw new Error('--as-of requires YYYY-MM-DD');
      args.asOf = argv[index];
    } else if (arg.startsWith('--as-of=')) {
      args.asOf = arg.slice('--as-of='.length);
      if (!args.asOf) throw new Error('--as-of requires YYYY-MM-DD');
    } else if (arg === '--config') {
      index += 1;
      if (!argv[index]) throw new Error('--config requires a path');
      args.config = path.resolve(argv[index]);
    } else if (arg === '--models-dev-file') {
      index += 1;
      if (!argv[index]) throw new Error('--models-dev-file requires a path');
      args.modelsDevFile = path.resolve(argv[index]);
    } else if (arg === '--openrouter-file') {
      index += 1;
      if (!argv[index]) throw new Error('--openrouter-file requires a path');
      args.openRouterFile = path.resolve(argv[index]);
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  if (args.out && args.outDir) throw new Error('use either --out or --out-dir, not both');
  if (args.asOf !== null && !isValidIsoDate(args.asOf)) {
    throw new Error('--as-of must be a real calendar date in YYYY-MM-DD form, got ' + JSON.stringify(args.asOf));
  }
  return args;
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

async function resolveCheckAsOf(args, outDir) {
  if (args.asOf !== null) return args.asOf;
  // A committed lite catalog records the asOf it was built with; --check uses
  // that pinned date by default so PR checks stay deterministic across days.
  try {
    const committed = JSON.parse(await readFile(path.join(outDir, ARTIFACT_NAMES.lite), 'utf8'));
    if (committed && isValidIsoDate(committed.asOf)) return committed.asOf;
  } catch {
    // Missing/invalid lite file will be reported by the byte comparison.
  }
  return todayUtc();
}

function displayConfigPath(configPath) {
  const relative = path.relative(ROOT, configPath);
  if (relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/');
  }
  return configPath;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node scripts/build.mjs [--check] [--as-of=YYYY-MM-DD] ' +
      '[--out <path> | --out-dir <dir>] [--config <path>] ' +
      '[--models-dev-file <path>] [--openrouter-file <path>]',
    );
    return;
  }
  const outPath = args.out ?? path.join(args.outDir ?? DEFAULT_DIR, 'models.json');
  const outDir = path.dirname(outPath);
  const asOf = args.check ? await resolveCheckAsOf(args, outDir) : (args.asOf ?? todayUtc());
  const mainstreamConfig = await loadMainstreamConfig(args.config);
  const { catalog, stats } = await buildCatalog({
    log: (message) => console.error(message),
    modelsDevFile: args.modelsDevFile,
    openRouterFile: args.openRouterFile,
  });
  const rendered = renderArtifacts(catalog, {
    asOf,
    mainstreamConfig,
    configPath: displayConfigPath(args.config),
  });
  const lite = rendered.liteCatalog;
  const liteKinds = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
  for (const model of lite.models) liteKinds[model.kind] += 1;
  console.error(
    'built ' + stats.providers + ' providers, ' + stats.models + ' models; kinds ' +
    JSON.stringify(stats.kinds) + '; baseline missing ' + stats.baselineMissing +
    '; tiered ' + stats.tiered + '; openrouter matched/only ' + stats.openRouterMatched + '/' + stats.openRouterOnly +
    '; asOf ' + asOf + '; lite ' + lite.providers.length + ' providers/' + lite.models.length +
    ' models (cutoff ' + lite.selection.cutoffDate + '); lite kinds ' + JSON.stringify(liteKinds),
  );

  const outputs = [
    { path: outPath, label: 'models.json', text: rendered.artifacts.full },
    {
      path: path.join(outDir, ARTIFACT_NAMES.lite),
      label: ARTIFACT_NAMES.lite,
      text: rendered.artifacts.lite,
    },
    {
      path: path.join(outDir, ARTIFACT_NAMES.csv),
      label: ARTIFACT_NAMES.csv,
      text: rendered.artifacts.csv,
    },
    {
      path: path.join(outDir, ARTIFACT_NAMES.liteCsv),
      label: ARTIFACT_NAMES.liteCsv,
      text: rendered.artifacts.liteCsv,
    },
    {
      path: path.join(outDir, ARTIFACT_NAMES.columns),
      label: ARTIFACT_NAMES.columns,
      text: rendered.artifacts.columns,
    },
  ];

  if (args.check) {
    let failed = false;
    for (const output of outputs) {
      let committed;
      try {
        committed = await readFile(output.path, 'utf8');
      } catch (error) {
        if (error && error.code === 'ENOENT') {
          console.error('check failed: ' + output.path + ' does not exist');
          failed = true;
          continue;
        }
        throw error;
      }
      if (committed === output.text) {
        console.error('check ok: ' + output.path + ' matches a fresh build (asOf ' + asOf + ')');
      } else {
        console.error('check failed: ' + output.path + ' differs from a fresh build (asOf ' + asOf + ')');
        failed = true;
      }
    }
    if (failed) process.exitCode = 1;
    return;
  }

  await mkdir(outDir, { recursive: true });
  for (const output of outputs) {
    await writeFile(output.path, output.text, 'utf8');
    console.error('wrote ' + output.path);
  }
}

const invokedDirectly = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('build failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
