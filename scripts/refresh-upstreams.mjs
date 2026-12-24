#!/usr/bin/env node
// Refresh the committed upstream fixtures used by the creator-only catalog.
//
// The catalog build itself stays deterministic and offline: it reads dated
// fixture files under fixtures/creators/ and never touches the network. This
// script is the network boundary: the daily workflow runs it first, then the
// deterministic builders regenerate dist/ from the refreshed fixtures.
//
// Sources:
//   - models.dev https://models.dev/api.json?type=all (official providers subset,
//     including reasoning_options effort/toggle/budget facts)
//   - OpenRouter public model endpoints + author pages (creator-owned entries,
//     including reasoning effort levels and web-search billing/parameter signals)
//   - DeepSeek official Chinese pricing page (facts-only JSON, no page markup)
//   - Moonshot/Kimi official pricing page + Kimi K3.2 Flash guide (facts-only JSON,
//     including reasoning_effort levels and official web-search support)

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES_DIR = path.join(ROOT, 'fixtures', 'creators');
const DEEPSEEK_DIR = path.join(FIXTURES_DIR, 'deepseek');
const MOONSHOT_DIR = path.join(FIXTURES_DIR, 'moonshot');
const CREATORS_CONFIG_PATH = path.join(ROOT, 'config', 'creators.json');

const MODELS_DEV_URL = 'https://models.dev/api.json?type=all';
const OPENROUTER_API = 'https://openrouter.ai/api/v1';
const OPENROUTER_PAGES = 'https://openrouter.ai';
const DEEPSEEK_PRICING_URL = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing';
const KIMI_PRICING_URL = 'https://platform.kimi.ai/docs/pricing/chat';
const KIMI_K32_GUIDE_URL = 'https://platform.kimi.ai/docs/guide/kimi-k3-2-flash-quickstart';

const OPENROUTER_QUERIES = [
  '',
  '?output_modalities=image',
  '?output_modalities=video',
  '?output_modalities=audio',
  '?output_modalities=rerank',
  '?input_modalities=audio',
];

function isoDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function fetchBufferWith(fetchImpl, url, { attempts = 3, timeoutMs = 60000 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { 'user-agent': 'jixoai-models-json-refresh/1' },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status + ' from ' + url);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }
  }
  throw lastError;
}

async function fetchBuffer(url, options) {
  return fetchBufferWith(globalThis.fetch, url, options);
}

async function fetchJson(url, options) {
  const buffer = await fetchBuffer(url, options);
  let payload;
  try {
    payload = JSON.parse(buffer.toString('utf8'));
  } catch (error) {
    throw new Error('invalid JSON from ' + url + ': ' + error.message);
  }
  return { buffer, payload, sha256: sha256(buffer), bytes: buffer.length };
}

async function latestFixture(directory, prefix, suffix = '.json') {
  let names = [];
  try {
    names = await readdir(directory);
  } catch {
    return null;
  }
  const matching = names
    .filter((name) => name.startsWith(prefix) && name.endsWith(suffix))
    .map((name) => {
      const date = name.slice(prefix.length, name.length - suffix.length);
      return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { name, date } : null;
    })
    .filter(Boolean)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (matching.length === 0) return null;
  return path.join(directory, matching[0].name);
}

async function readJsonOrNull(filePath) {
  if (!filePath) return null;
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function removeOlderFixtures(directory, prefix, keepName, suffix = '.json') {
  let names = [];
  try {
    names = await readdir(directory);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === keepName) continue;
    if (!name.startsWith(prefix) || !name.endsWith(suffix)) continue;
    const date = name.slice(prefix.length, name.length - suffix.length);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      await unlink(path.join(directory, name));
    }
  }
}

function sortedKeys(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.keys(value).sort()
    : [];
}

/**
 * Build the official-provider subset fixture from a full models.dev payload.
 * Creator-owned realtime/speech/transcription rows are often published only
 * through mirror providers; those rows are merged onto the creator's official
 * provider id by canonical_model_id.
 */
export function buildModelsDevOfficialFixture(live, previous, config, retrievedAt, meta) {
  const officialIds = new Set();
  const namespaceToCreator = new Map();
  for (const creator of config.creators || []) {
    for (const providerId of creator.officialProviders || []) officialIds.add(providerId);
    for (const namespace of creator.canonicalNamespaces || []) {
      namespaceToCreator.set(namespace, creator.id);
    }
  }

  const previousProviders = previous?.providers || {};
  const providers = {};
  const supplemental = [];

  for (const providerId of [...officialIds].sort()) {
    const liveProvider = live[providerId];
    const previousProvider = previousProviders[providerId];
    if (!liveProvider) {
      // Preserve a previously published official provider row when models.dev
      // temporarily omits it, so the deterministic builder never fails on a
      // missing configured provider after an upstream reshuffle.
      if (previousProvider) {
        providers[providerId] = {
          ...previousProvider,
          models: { ...(previousProvider.models || {}) },
        };
        supplemental.push({ providerId, preservedFromPrevious: true });
      }
      continue;
    }
    const models = {};
    for (const [modelId, model] of Object.entries(liveProvider.models || {})) {
      models[modelId] = { ...model, id: modelId };
    }
    // Preserve rows the primary provider stopped publishing but are still
    // creator-owned realtime/audio catalog entries in the previous fixture.
    const previousModels = previousProviders[providerId]?.models || {};
    for (const [modelId, model] of Object.entries(previousModels)) {
      if (models[modelId]) continue;
      if (!['realtime', 'speech', 'transcription'].includes(model.type)) continue;
      models[modelId] = model;
      supplemental.push({ providerId, modelId, canonical: model.canonical_model_id });
    }
    providers[providerId] = {
      id: providerId,
      name: liveProvider.name,
      api: liveProvider.api ?? null,
      doc: liveProvider.doc ?? null,
      npm: liveProvider.npm ?? null,
      env: Array.isArray(liveProvider.env) ? liveProvider.env : [],
      models,
    };
  }

  // Add creator-owned realtime/speech/transcription rows from mirror providers
  // when the official provider does not publish them yet.
  const allByCanonical = new Map();
  for (const [providerId, provider] of Object.entries(live)) {
    for (const [modelId, model] of Object.entries(provider.models || {})) {
      const canonical = model?.canonical_model_id;
      if (!canonical || typeof canonical !== 'string') continue;
      const namespace = canonical.split('/')[0];
      if (!namespaceToCreator.has(namespace)) continue;
      if (!['realtime', 'speech', 'transcription'].includes(model.type)) continue;
      if (!allByCanonical.has(canonical)) allByCanonical.set(canonical, []);
      allByCanonical.get(canonical).push({ providerId, modelId, model });
    }
  }
  const existingCanonical = new Set();
  for (const provider of Object.values(providers)) {
    for (const model of Object.values(provider.models)) {
      if (model.canonical_model_id) existingCanonical.add(model.canonical_model_id);
    }
  }
  for (const creator of config.creators || []) {
    const primaryProviderId = (creator.officialProviders || []).find((id) => providers[id]);
    if (!primaryProviderId) continue;
    for (const [canonical, rows] of allByCanonical) {
      if (existingCanonical.has(canonical)) continue;
      const namespace = canonical.split('/')[0];
      if (namespaceToCreator.get(namespace) !== creator.id) continue;
      const modelId = canonical.split('/').slice(1).join('/');
      if (providers[primaryProviderId].models[modelId]) continue;
      // Prefer the official provider row when it exists; otherwise use a mirror row.
      const chosen = rows.find((row) => row.providerId === primaryProviderId) || rows[0];
      providers[primaryProviderId].models[modelId] = {
        ...chosen.model,
        id: modelId,
      };
      existingCanonical.add(canonical);
      supplemental.push({ providerId: primaryProviderId, modelId, canonical, mirror: chosen.providerId + '/' + chosen.modelId });
    }
  }

  return {
    source: 'models.dev',
    sourceUrl: MODELS_DEV_URL,
    apiType: 'all',
    retrievedAt,
    sourceSha256: meta.sha256,
    sourceBytes: meta.bytes,
    license: previous?.license || 'MIT',
    licenseUrl: previous?.licenseUrl || 'https://github.com/anomalyco/models.dev/blob/dev/LICENSE',
    note: previous?.note ||
      'Official-provider subset of the models.dev API used for creator-only identity, parameters and the official provider row baseline price.',
    providers,
    supplemental,
  };
}

function parseDeepSeekFacts(htmlText, retrievedAt, meta, previous) {
  const tables = [...htmlText.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)].map((match) => match[1]);
  const mainTable = tables.find((table) => table.includes('模型版本') && table.includes('百万tokens输出'));
  if (!mainTable) throw new Error('DeepSeek pricing page table was not found');

  const rows = [...mainTable.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((match) =>
    [...match[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((cell) =>
      cell[1]
        .replace(/<sup[\s\S]*?<\/sup>/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&nbsp;/g, ' ')
        .trim(),
    ),
  );
  const cleanModelId = (value) => value.replace(/\(.*?\)/g, '').trim();
  const headerRow = rows.find((cells) => cells.some((cell) => /^deepseek-[a-z0-9.-]+$/i.test(cleanModelId(cell))));
  if (!headerRow) throw new Error('DeepSeek model header row was not found');
  const modelIds = [];
  for (let index = 0; index < headerRow.length; index += 1) {
    const text = cleanModelId(headerRow[index]);
    if (/^deepseek-[a-z0-9.-]+$/i.test(text)) modelIds.push({ index, id: text });
  }
  if (modelIds.length === 0) throw new Error('DeepSeek model ids were not found');
  const modelIndexes = modelIds.map((entry) => entry.index);

  const findRow = (predicate) => rows.find((cells) => predicate(cells));
  const valueAcross = (row, startIndex) => modelIndexes.map((index) => row[row.length - modelIndexes.length + modelIndexes.indexOf(index)] ?? row[index]);

  const versionRow = findRow((cells) => cells.includes('模型版本'));
  if (!versionRow) throw new Error('DeepSeek model version row was not found');
  const contextRow = findRow((cells) => cells.includes('上下文长度'));
  const outputRow = findRow((cells) => cells.includes('输出长度'));
  const visionRow = findRow((cells) => cells.includes('图像理解'));
  const jsonRow = findRow((cells) => cells.includes('Json Output'));
  const toolRow = findRow((cells) => cells.includes('Tool Calls'));
  if (!contextRow || !outputRow || !visionRow || !jsonRow || !toolRow) {
    throw new Error('DeepSeek facts rows were not found');
  }

  const valuesFor = (row) => {
    const labelIndex = row.findIndex((cell) =>
      ['模型版本', '上下文长度', '输出长度', '图像理解', 'Json Output', 'Tool Calls'].includes(cell),
    );
    if (labelIndex < 0) return [];
    const values = row.slice(labelIndex + 1);
    // Some rows have a leading mirrored label or colspan; use the last N cells.
    return values.slice(values.length - modelIds.length);
  };

  const parseContext = (label) => {
    const match = /^(\d+(?:\.\d+)?)\s*M$/i.exec(label.trim());
    if (!match) throw new Error('unsupported context label: ' + JSON.stringify(label));
    return Math.round(Number(match[1]) * 1024 * 1024);
  };
  const parseOutput = (label) => {
    const match = /(\d+(?:\.\d+)?)\s*K/i.exec(label);
    if (!match) throw new Error('unsupported output label: ' + JSON.stringify(label));
    return Math.round(Number(match[1]) * 1024);
  };
  const contextWindow = parseContext(valuesFor(contextRow)[0]);
  const maxOutput = parseOutput(valuesFor(outputRow)[0]);
  const contextLabel = valuesFor(contextRow)[0].trim();
  const outputLabel = valuesFor(outputRow)[0].trim();

  const versions = valuesFor(versionRow);
  const vision = valuesFor(visionRow).map((value) => value.includes('支持') && !value.includes('不支持'));
  const jsonOutput = valuesFor(jsonRow).map((value) => value.includes('支持') && !value.includes('不支持'));
  const toolCalls = valuesFor(toolRow).map((value) => value.includes('支持') && !value.includes('不支持'));

  const prices = modelIds.map(() => ({ cacheHit: {}, input: {}, output: {} }));
  let currentCategory = null;
  for (const cells of rows) {
    const text = cells.join(' | ');
    if (text.includes('缓存命中')) currentCategory = 'cacheHit';
    else if (text.includes('缓存未命中')) currentCategory = 'input';
    else if (cells.some((cell) => cell.startsWith('百万tokens输出'))) currentCategory = 'output';
    if (!currentCategory) continue;
    const period = cells.some((cell) => cell.includes('空闲时段'))
      ? 'offPeak'
      : cells.some((cell) => cell.includes('高峰时段'))
        ? 'peak'
        : null;
    if (!period) continue;
    const numericCells = cells
      .filter((cell) => !cell.includes('时段') && !cell.startsWith('百万tokens') && !cell.includes('价格'))
      .map((cell) => /([\d.]+)\s*元/.exec(cell))
      .filter(Boolean)
      .map((match) => Number(match[1]));
    const tail = numericCells.slice(numericCells.length - modelIds.length);
    if (tail.length !== modelIds.length) {
      throw new Error('DeepSeek price row does not match model column count: ' + JSON.stringify(cells));
    }
    for (let index = 0; index < modelIds.length; index += 1) {
      prices[index][currentCategory][period] = tail[index];
    }
  }

  const peakPolicy = parseDeepSeekPeakPolicy(htmlText) || previous?.peakPolicy;
  if (!peakPolicy) throw new Error('DeepSeek peak policy was not found');

  const models = modelIds.map((entry, index) => {
    if (!versions[index]) throw new Error('DeepSeek version missing for ' + entry.id);
    for (const category of ['cacheHit', 'input', 'output']) {
      for (const period of ['offPeak', 'peak']) {
        const value = prices[index][category][period];
        if (!Number.isFinite(value) || value < 0) {
          throw new Error('DeepSeek price missing for ' + entry.id + ' ' + category + ' ' + period);
        }
      }
    }
    return {
      id: entry.id,
      version: versions[index],
      vision: vision[index],
      jsonOutput: jsonOutput[index],
      toolCalls: toolCalls[index],
      prices: prices[index],
    };
  });

  return {
    source: 'DeepSeek official pricing page (Chinese, native CNY)',
    sourceUrl: DEEPSEEK_PRICING_URL,
    retrievedAt,
    officialPageSha256: meta.sha256,
    officialPageBytes: meta.bytes,
    currency: 'CNY',
    currencyAssumption: previous?.currencyAssumption ||
      'DeepSeek Chinese official pricing page lists native CNY amounts; the catalog keeps native CNY and converts at display time.',
    contextWindow,
    maxOutput,
    officialLabels: {
      context: contextLabel,
      maxOutput: outputLabel,
    },
    peakPolicy,
    models,
  };
}

function parseDeepSeekPeakPolicy(htmlText) {
  const text = htmlText.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  const match = /北京时间\s*周一至周五（不含中国法定节假日）\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})、(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*为高峰时段/.exec(text);
  if (!match) return null;
  const toUtc = (hours, minutes) => {
    const total = ((Number(hours) * 60 + Number(minutes) - 8 * 60) % 1440 + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  };
  return {
    timezone: 'UTC',
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    ranges: [
      { start: toUtc(match[1], match[2]), end: toUtc(match[3], match[4]) },
      { start: toUtc(match[5], match[6]), end: toUtc(match[7], match[8]) },
    ],
    excludes: 'Chinese public holidays',
  };
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function htmlToText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|’/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseKimiPriceRow(html, modelId) {
  const escaped = escapeRegExp(modelId);
  const serialized = new RegExp(
    'children:`' + escaped + '`\\}\\),`\\$([0-9.]+) / MTok`,`\\$([0-9.]+) / MTok`,`\\$([0-9.]+) / MTok`,`\\$([0-9.]+) / MTok`,`\\$([0-9.]+) / MTok`',
  ).exec(html);
  if (serialized) {
    return {
      input: Number(serialized[1]),
      output: Number(serialized[2]),
      cacheRead: Number(serialized[3]),
      cacheWrite: Number(serialized[4]),
      cacheWrite1h: Number(serialized[5]),
    };
  }
  const text = htmlToText(html);
  const row = new RegExp(escaped + '\\s*\\$([0-9.]+) / MTok\\s*\\$([0-9.]+) / MTok\\s*\\$([0-9.]+) / MTok\\s*\\$([0-9.]+) / MTok\\s*\\$([0-9.]+) / MTok').exec(text);
  if (!row) throw new Error('Kimi pricing row was not found for ' + modelId);
  return {
    input: Number(row[1]),
    output: Number(row[2]),
    cacheRead: Number(row[3]),
    cacheWrite: Number(row[4]),
    cacheWrite1h: Number(row[5]),
  };
}

export function parseKimiFacts(pricingHtml, guideHtml, retrievedAt, pricingMeta, guideMeta) {
  const pricingText = htmlToText(pricingHtml);
  const guideText = htmlToText(guideHtml);
  const modelId = 'kimi-k3.2-flash';
  const prices = parseKimiPriceRow(pricingHtml, modelId);
  const contextMatch = /K3 series models support a ([\d,]+)-token context window/.exec(pricingText);
  if (!contextMatch) throw new Error('Kimi K3 context window was not found');
  const contextWindow = Number(contextMatch[1].replace(/,/g, ''));
  const maxOutputMatch = /max_completion_tokens defaults to \d+ and can be set up to (\d+)/.exec(guideText);
  if (!maxOutputMatch) throw new Error('Kimi K3.2 Flash max output was not found');
  const maxOutput = Number(maxOutputMatch[1]);
  const videoImage = /native support for image and video inputs/i.test(guideText);
  const reasoning = /always has thinking mode enabled/i.test(guideText);
  const toolCall = /tool calling/i.test(guideText);
  const structuredOutput = /Structured Output/i.test(guideText);
  const webSearch = /web search/i.test(guideText);
  const effortMatch = /Reasoning effort supports five levels:\s*(.+?)\(default\s*([a-z]+)/i.exec(guideText);
  const effortValues = effortMatch
    ? [...effortMatch[1].matchAll(/\b(none|minimal|low|medium|high|xhigh|max)\b/gi)].map((match) => match[1].toLowerCase())
    : [];
  const effortDefault = effortMatch ? effortMatch[2].toLowerCase() : null;
  if (effortValues.length !== 5 || !effortDefault || !effortValues.includes(effortDefault)) {
    throw new Error('Kimi K3.2 Flash reasoning effort levels were not found');
  }
  const temperatureFixed = /temperature=1\.0/.test(guideText) && /are fixed; omit them from requests/i.test(guideText);
  const releaseMatch = /"dateModified":"(\d{4}-\d{2}-\d{2})T/.exec(guideHtml);
  const releaseDate = releaseMatch ? releaseMatch[1] : retrievedAt;
  const availabilityMatch = /`?kimi-k3\.2-flash`? (isn't|is not) available on the Kimi API Platform yet[^.]*\./.exec(pricingText);
  const availabilityNote = availabilityMatch ? availabilityMatch[0].replace(/^`|`$/g, '') : null;

  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'cacheWrite1h']) {
    if (!Number.isFinite(prices[key]) || prices[key] < 0) {
      throw new Error('Kimi price is not a non-negative number: ' + key);
    }
  }
  return {
    source: 'Moonshot AI official pricing and Kimi K3.2 Flash guide',
    sourceUrl: KIMI_PRICING_URL,
    guideUrl: KIMI_K32_GUIDE_URL,
    retrievedAt,
    pricingPageSha256: pricingMeta.sha256,
    pricingPageBytes: pricingMeta.bytes,
    guideSha256: guideMeta.sha256,
    guideBytes: guideMeta.bytes,
    currency: 'USD',
    availabilityNote,
    models: [
      {
        id: modelId,
        displayName: 'Kimi K3.2 Flash',
        family: 'kimi-flash',
        status: availabilityNote ? 'beta' : 'active',
        releaseDate,
        lastUpdated: releaseDate,
        pricing: {
          input: prices.input,
          output: prices.output,
          cacheRead: prices.cacheRead,
          cacheWrite: prices.cacheWrite,
          cacheWrite1h: prices.cacheWrite1h,
        },
        capabilities: {
          modalities: { input: videoImage ? ['text', 'image', 'video'] : ['text'], output: ['text'] },
          contextWindow,
          maxOutput,
          vision: videoImage,
          reasoning,
          toolCall,
          structuredOutput,
          webSearch,
          reasoningModes: ['effort'],
          reasoningEffort: {
            values: effortValues,
            default: effortDefault,
            mandatory: reasoning,
          },
          attachment: videoImage,
          temperature: !temperatureFixed,
          openWeights: false,
        },
      },
    ],
  };
}

function buildDeepSeekSubset(live, retrievedAt, meta, previous) {
  const provider = live.deepseek;
  if (!provider) throw new Error('models.dev payload has no deepseek provider');
  const models = {};
  for (const [modelId, model] of Object.entries(provider.models || {})) {
    models[modelId] = { ...model, id: modelId };
  }
  return {
    source: 'models.dev',
    sourceUrl: MODELS_DEV_URL,
    retrievedAt,
    sourceSha256: meta.sha256,
    sourceBytes: meta.bytes,
    note: previous?.note ||
      'DeepSeek provider subset used for identity, canonical_model_id, parameters and official provider anchor. Cost fields are not used for DeepSeek pricing.',
    provider: {
      id: 'deepseek',
      name: provider.name,
      api: provider.api ?? null,
      doc: provider.doc ?? null,
      npm: provider.npm ?? null,
      env: Array.isArray(provider.env) ? provider.env : [],
    },
    models,
  };
}

function normalizeOpenRouterRecord(record, providerCreators = new Map()) {
  const id = record.id;
  if (typeof id !== 'string' || !id.includes('/')) return null;
  const provider = id.split('/')[0];
  const architecture = record.architecture || {};
  let inputModalities = architecture.input_modalities || record.inputModalities;
  if (!Array.isArray(inputModalities) && Array.isArray(record.input_modalities)) {
    inputModalities = record.input_modalities.map((entry) => (typeof entry === 'string' ? entry : entry?.type)).filter(Boolean);
  }
  let outputModalities = architecture.output_modalities || record.outputModalities;
  if (!Array.isArray(outputModalities) && Array.isArray(record.output_modalities)) {
    outputModalities = record.output_modalities.map((entry) => (typeof entry === 'string' ? entry : entry?.type)).filter(Boolean);
  }
  const supportedRaw = record.supported_parameters ?? record.supportedParameters ?? [];
  const supportedParameters = Array.isArray(supportedRaw)
    ? supportedRaw.filter((entry) => typeof entry === 'string')
    : Object.keys(supportedRaw || {});
  const pricing = record.pricing && typeof record.pricing === 'object' ? record.pricing : {};
  const normalizedPricing = {};
  for (const key of [
    'prompt',
    'completion',
    'input_cache_read',
    'input_cache_write',
    'input_cache_write_1h',
    'internal_reasoning',
    'audio',
    'audio_output',
    'image',
    'image_token',
    'image_output',
    'request',
    'web_search',
    'output',
  ]) {
    const value = pricing[key];
    if (typeof value === 'string' || typeof value === 'number') {
      normalizedPricing[key] = typeof value === 'string' ? value : String(value);
    }
  }
  const created = Number(record.created ?? record.createdAt);
  const topProvider = record.top_provider || {};
  const contextLength = record.context_length ?? record.contextLength ?? topProvider.context_length ?? null;
  const maxOutput = topProvider.max_completion_tokens ?? record.max_output ?? record.maxOutput ?? null;
  const reasoningObject = record.reasoning && typeof record.reasoning === 'object' && !Array.isArray(record.reasoning)
    ? record.reasoning
    : null;
  const supportedEfforts = Array.isArray(reasoningObject?.supported_efforts)
    ? reasoningObject.supported_efforts.filter((value) => typeof value === 'string')
    : [];
  const reasoningOptions = reasoningObject
    ? {
        ...(typeof reasoningObject.mandatory === 'boolean' ? { mandatory: reasoningObject.mandatory } : {}),
        ...(typeof reasoningObject.default_enabled === 'boolean' ? { defaultEnabled: reasoningObject.default_enabled } : {}),
        ...(typeof reasoningObject.persistent === 'boolean' ? { persistent: reasoningObject.persistent } : {}),
        ...(typeof reasoningObject.supports_max_tokens === 'boolean' ? { supportsMaxTokens: reasoningObject.supports_max_tokens } : {}),
        ...(supportedEfforts.length > 0 ? { supportedEfforts } : {}),
        ...(typeof reasoningObject.default_effort === 'string' && reasoningObject.default_effort !== ''
          ? { defaultEffort: reasoningObject.default_effort }
          : {}),
      }
    : null;
  const webSearchPrice = normalizedPricing.web_search;
  const webSearch = (webSearchPrice !== undefined && webSearchPrice !== '' && Number(webSearchPrice) >= 0) ||
    supportedParameters.includes('web_search_options');
  return {
    id,
    provider,
    creator: providerCreators.get(provider) || provider,
    name: record.name ?? id,
    createdAt: Number.isFinite(created) && created > 0 ? created : null,
    canonicalSlug: record.canonical_slug ?? record.canonicalSlug ?? id,
    inputModalities: Array.isArray(inputModalities) ? inputModalities : [],
    outputModalities: Array.isArray(outputModalities) ? outputModalities : [],
    modality: architecture.modality ?? record.modality ?? null,
    contextLength: Number.isFinite(contextLength) && contextLength >= 0 ? contextLength : null,
    maxOutput: Number.isFinite(maxOutput) && maxOutput >= 0 ? maxOutput : null,
    pricing: normalizedPricing,
    supportedParameters,
    reasoning: record.reasoning === true || reasoningObject?.mandatory === true ||
      reasoningObject?.default_enabled === true || supportedEfforts.length > 0 ||
      supportedParameters.includes('reasoning'),
    ...(reasoningOptions && Object.keys(reasoningOptions).length > 0 ? { reasoningOptions } : {}),
    webSearch,
    knowledgeCutoff: record.knowledge_cutoff ?? record.knowledgeCutoff ?? null,
    isOpenWeight: record.is_open_weight === true || record.isOpenWeight === true,
    huggingFaceId: record.hugging_face_id ?? record.huggingFaceId ?? null,
    expirationDate: record.expiration_date ?? record.expirationDate ?? null,
  };
}

function inferAuthorModalities(name, provider) {
  const lower = (name || '').toLowerCase();
  if (/rerank/.test(lower) || /rerank/.test(provider)) {
    return { input: ['text'], output: ['rerank'] };
  }
  if (/transcri|scribe|asr|\bstt\b|whisper|universal-|nova-|voice-stt/.test(lower)) {
    return { input: ['audio'], output: ['text'] };
  }
  if (/tts|speech|voice|v\d\.\d|eleven|scribe|audio/.test(lower) || /audio|voice/.test(provider)) {
    return { input: ['text'], output: ['audio'] };
  }
  return { input: ['text'], output: ['text'] };
}


export async function refreshOpenRouter(previous, config, retrievedAt, fetchImpl = globalThis.fetch) {
  const officialSlugs = new Set();
  const creatorByProvider = new Map();
  for (const creator of config.creators || []) {
    for (const providerId of creator.officialProviders || []) {
      officialSlugs.add(providerId);
      creatorByProvider.set(providerId, creator.id);
    }
  }
  creatorByProvider.set('qwen', 'alibaba');
  creatorByProvider.set('x-ai', 'xai');
  creatorByProvider.set('z-ai', 'zhipu');
  creatorByProvider.set('mistralai', 'mistral');
  for (const slug of Object.keys(previous?.providers || {})) officialSlugs.add(slug);

  const records = new Map();
  const fetchJsonWith = async (url) => {
    const buffer = await fetchBufferWith(fetchImpl, url);
    return { payload: JSON.parse(buffer.toString('utf8')) };
  };
  const fetchAuthorPages = async (slugs) => {
    const listings = new Map();
    for (const slug of slugs) {
      try {
        const response = await fetchImpl(OPENROUTER_PAGES + '/' + encodeURIComponent(slug), {
          headers: { 'user-agent': 'jixoai-models-json-refresh/1' },
          redirect: 'follow',
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const html = Buffer.from(await response.arrayBuffer()).toString('utf8');
        const pageUrl = new URL(response.url || OPENROUTER_PAGES + '/' + slug);
        const canonicalSlug = decodeURIComponent(pageUrl.pathname.split('/').filter(Boolean)[0] || slug);
        const prefix = OPENROUTER_PAGES + '/' + canonicalSlug + '/';
        const entries = [];
        for (const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
          try {
            const parsed = JSON.parse(match[1]);
            const items = parsed?.itemListElement;
            if (Array.isArray(items)) {
              for (const item of items) {
                const url = typeof item?.item === 'string' ? item.item : '';
                if (!url.startsWith(prefix)) continue;
                const modelId = decodeURIComponent(url.slice(prefix.length).split(/[?#]/)[0]);
                if (!modelId) continue;
                entries.push({ id: slug + '/' + modelId, name: item.name || slug + ' ' + modelId });
              }
            }
          } catch {
            // ignore malformed JSON-LD blocks
          }
        }
        listings.set(slug, entries);
      } catch {
        listings.set(slug, []);
      }
    }
    return listings;
  };
  for (const query of OPENROUTER_QUERIES) {
    const url = OPENROUTER_API + '/models' + query;
    const { payload } = await fetchJsonWith(url);
    for (const raw of Array.isArray(payload.data) ? payload.data : []) {
      if (typeof raw.id !== 'string') continue;
      const provider = raw.id.split('/')[0];
      if (!officialSlugs.has(provider)) continue;
      if (provider.startsWith('~')) continue;
      const normalized = normalizeOpenRouterRecord(raw, creatorByProvider);
      if (normalized) records.set(normalized.id, normalized);
    }
  }
  for (const endpoint of ['/images/models', '/videos/models']) {
    const { payload } = await fetchJsonWith(OPENROUTER_API + endpoint);
    for (const raw of Array.isArray(payload.data) ? payload.data : []) {
      if (typeof raw.id !== 'string') continue;
      const provider = raw.id.split('/')[0];
      if (!officialSlugs.has(provider)) continue;
      const normalized = normalizeOpenRouterRecord(raw, creatorByProvider);
      if (normalized) records.set(normalized.id, normalized);
    }
  }

  // Merge author-page listings for audio/realtime/rerank models.
  const slugsWithPages = [...officialSlugs].sort();
  const authorListings = await fetchAuthorPages(slugsWithPages);
  const authorIds = new Set();
  for (const entries of authorListings.values()) {
    for (const entry of entries) authorIds.add(entry.id);
  }
  const previousById = new Map((previous?.models || []).map((model) => [model.id, model]));
  for (const [id, model] of previousById) {
    if (records.has(id)) continue;
    if (!authorIds.has(id)) continue;
    records.set(id, { ...model, provider: model.provider || id.split('/')[0], creator: model.creator || creatorByProvider.get(id.split('/')[0]) || id.split('/')[0] });
  }
  for (const [slug, entries] of authorListings) {
    for (const entry of entries) {
      if (records.has(entry.id)) continue;
      const provider = entry.id.split('/')[0];
      const modalities = inferAuthorModalities(entry.name, provider);
      records.set(entry.id, {
        id: entry.id,
        provider,
        creator: creatorByProvider.get(provider) || provider,
        name: entry.name,
        createdAt: null,
        canonicalSlug: entry.id,
        inputModalities: modalities.input,
        outputModalities: modalities.output,
        modality: modalities.input.join('+') + '->' + modalities.output.join('+'),
        contextLength: null,
        maxOutput: null,
        pricing: {},
        supportedParameters: [],
        reasoning: false,
        knowledgeCutoff: null,
        isOpenWeight: false,
        huggingFaceId: null,
        expirationDate: null,
      });
    }
  }

  // Preserve previous creator models when an upstream author page or endpoint
  // temporarily stops listing a provider, so the catalog never loses a creator
  // and the deterministic builder never fails on a missing official provider.
  for (const [id, model] of previousById) {
    if (records.has(id)) continue;
    const provider = model.provider || id.split('/')[0];
    if (!officialSlugs.has(provider)) continue;
    records.set(id, {
      ...model,
      provider,
      creator: model.creator || creatorByProvider.get(provider) || provider,
    });
  }

  // Keep only providers that still have at least one record.
  const models = [...records.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const providerSlugs = [...new Set(models.map((model) => model.id.split('/')[0]))].sort();
  const providers = {};
  for (const slug of providerSlugs) {
    providers[slug] = {
      id: slug,
      name: previous?.providers?.[slug]?.name || slug,
      doc: OPENROUTER_PAGES + '/' + slug,
    };
  }
  return {
    $schema: previous?.$schema || undefined,
    source: 'openrouter',
    sourceUrl: previous?.sourceUrl || OPENROUTER_PAGES + '/api/v1/models',
    retrievedAt,
    license: previous?.license,
    licenseUrl: previous?.licenseUrl,
    note: previous?.note,
    providers,
    models,
  };
}

function asOfFromArgs(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--as-of' && argv[index + 1]) return argv[index + 1];
    if (arg.startsWith('--as-of=')) return arg.slice('--as-of='.length);
  }
  return isoDate();
}

async function main() {
  const today = asOfFromArgs(process.argv.slice(2));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    throw new Error('--as-of must be a YYYY-MM-DD date');
  }
  const [configRaw, previousOfficial, previousOr, previousFacts, previousKimiFacts] = await Promise.all([
    readFile(CREATORS_CONFIG_PATH, 'utf8'),
    latestFixture(FIXTURES_DIR, 'models-dev-official-').then(readJsonOrNull),
    latestFixture(FIXTURES_DIR, 'openrouter-').then(readJsonOrNull),
    latestFixture(DEEPSEEK_DIR, 'deepseek-pricing-facts-').then(readJsonOrNull),
    latestFixture(MOONSHOT_DIR, 'moonshot-official-models-').then(readJsonOrNull),
  ]);
  const config = JSON.parse(configRaw);
  const previousOfficialJson = await readJsonOrNull(await latestFixture(FIXTURES_DIR, 'models-dev-official-'));
  const previousOrJson = await readJsonOrNull(await latestFixture(FIXTURES_DIR, 'openrouter-'));
  const previousFactsJson = await readJsonOrNull(await latestFixture(DEEPSEEK_DIR, 'deepseek-pricing-facts-'));
  void previousOfficial;
  void previousOr;
  void previousFacts;
  void previousKimiFacts;

  process.stdout.write('Fetching models.dev\u2026\n');
  const modelsDev = await fetchJson(MODELS_DEV_URL);
  process.stdout.write('Fetching DeepSeek pricing page\u2026\n');
  const deepseekPage = await fetchBuffer(DEEPSEEK_PRICING_URL);
  const deepseekMeta = { sha256: sha256(deepseekPage), bytes: deepseekPage.length };
  process.stdout.write('Fetching Kimi pricing page and K3.2 Flash guide\u2026\n');
  let kimiFacts;
  let kimiFactsNote = null;
  try {
    const [kimiPricingPage, kimiGuidePage] = await Promise.all([
      fetchBuffer(KIMI_PRICING_URL),
      fetchBuffer(KIMI_K32_GUIDE_URL),
    ]);
    const kimiPricingMeta = { sha256: sha256(kimiPricingPage), bytes: kimiPricingPage.length };
    const kimiGuideMeta = { sha256: sha256(kimiGuidePage), bytes: kimiGuidePage.length };
    kimiFacts = parseKimiFacts(
      kimiPricingPage.toString('utf8'),
      kimiGuidePage.toString('utf8'),
      today,
      kimiPricingMeta,
      kimiGuideMeta,
    );
  } catch (error) {
    const fallback = previousKimiFacts;
    if (!fallback || !Array.isArray(fallback.models) || fallback.models.length === 0) throw error;
    kimiFacts = { ...fallback, retrievedAt: today };
    kimiFactsNote = 'Kimi official page fetch failed; preserved previous facts: ' + (error instanceof Error ? error.message : String(error));
  }

  await mkdir(FIXTURES_DIR, { recursive: true });
  await mkdir(DEEPSEEK_DIR, { recursive: true });
  await mkdir(MOONSHOT_DIR, { recursive: true });

  const official = buildModelsDevOfficialFixture(
    modelsDev.payload,
    previousOfficialJson,
    config,
    today,
    { sha256: modelsDev.sha256, bytes: modelsDev.bytes },
  );
  const officialName = 'models-dev-official-' + today + '.json';
  await writeFile(path.join(FIXTURES_DIR, officialName), JSON.stringify(official, null, 2) + '\n', 'utf8');
  await removeOlderFixtures(FIXTURES_DIR, 'models-dev-official-', officialName);

  const deepseekModelsDev = buildDeepSeekSubset(modelsDev.payload, today, { sha256: modelsDev.sha256, bytes: modelsDev.bytes }, await readJsonOrNull(await latestFixture(DEEPSEEK_DIR, 'models-dev-deepseek-')));
  const deepseekSubsetName = 'models-dev-deepseek-' + today + '.json';
  await writeFile(path.join(DEEPSEEK_DIR, deepseekSubsetName), JSON.stringify(deepseekModelsDev, null, 2) + '\n', 'utf8');
  await removeOlderFixtures(DEEPSEEK_DIR, 'models-dev-deepseek-', deepseekSubsetName);

  const facts = parseDeepSeekFacts(deepseekPage.toString('utf8'), today, deepseekMeta, previousFactsJson);
  const factsName = 'deepseek-pricing-facts-' + today + '.json';
  await writeFile(path.join(DEEPSEEK_DIR, factsName), JSON.stringify(facts, null, 2) + '\n', 'utf8');
  await removeOlderFixtures(DEEPSEEK_DIR, 'deepseek-pricing-facts-', factsName);

  const kimiFactsName = 'moonshot-official-models-' + today + '.json';
  await writeFile(path.join(MOONSHOT_DIR, kimiFactsName), JSON.stringify(kimiFacts, null, 2) + '\n', 'utf8');
  await removeOlderFixtures(MOONSHOT_DIR, 'moonshot-official-models-', kimiFactsName);

  const pricingFactsPath = 'fixtures/creators/deepseek/' + factsName;
  const kimiFactsPath = 'fixtures/creators/moonshot/' + kimiFactsName;
  const nextConfig = {
    ...config,
    creators: config.creators.map((creator) =>
      creator.id === 'deepseek'
        ? { ...creator, pricingFacts: pricingFactsPath }
        : creator.id === 'moonshot'
          ? { ...creator, officialModels: kimiFactsPath }
          : creator,
    ),
  };
  await writeFile(CREATORS_CONFIG_PATH, JSON.stringify(nextConfig, null, 2) + '\n', 'utf8');

  process.stdout.write('Fetching OpenRouter endpoints and author pages\u2026\n');
  const openrouter = await refreshOpenRouter(previousOrJson, config, today);
  const openrouterName = 'openrouter-' + today + '.json';
  await writeFile(path.join(FIXTURES_DIR, openrouterName), JSON.stringify(openrouter, null, 2) + '\n', 'utf8');
  await removeOlderFixtures(FIXTURES_DIR, 'openrouter-', openrouterName);

  console.log(JSON.stringify({
    retrievedAt: today,
    modelsDev: { providers: Object.keys(official.providers).length, models: Object.values(official.providers).reduce((sum, provider) => sum + Object.keys(provider.models).length, 0) },
    deepseek: { models: facts.models.map((model) => model.id), pricingFacts: pricingFactsPath },
    moonshot: { models: kimiFacts.models.map((model) => model.id), officialModels: kimiFactsPath, availabilityNote: kimiFacts.availabilityNote, note: kimiFactsNote },
    openrouter: { providers: Object.keys(openrouter.providers).length, models: openrouter.models.length },
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
  });
}
