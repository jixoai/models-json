// Custom calculator models: localStorage persistence and JSON import/export.
// The exported shape is intentionally compatible with normalizeModelConfig().

import { normalizeModelConfig, normalizeImport } from './pricing.mjs';

export const CUSTOM_STORAGE_KEY = 'models-json.calculator.custom.v1';
export const CUSTOM_FORMAT = 'models-json-calculator-model';

export function customModelToExport(model) {
  return {
    format: CUSTOM_FORMAT,
    version: 1,
    id: model.id,
    provider: model.provider,
    displayName: model.displayName,
    kind: model.kind || 'llm',
    family: model.family ?? null,
    currency: model.currency || 'USD',
    sourceLabel: model.sourceLabel || 'Custom',
    input: model.input,
    output: model.output,
    cacheRead: model.cacheRead,
    cacheWrite: model.cacheWrite,
    tiers: (model.tiers || []).map((tier) => ({
      minContextTokens: tier.minContextTokens,
      input: tier.input,
      output: tier.output,
      cacheRead: tier.cacheRead,
      cacheWrite: tier.cacheWrite,
    })),
    ...(model.timeTiers && model.timeTiers.length > 0
      ? { timeTiers: model.timeTiers.map((tier) => ({ ...tier })) }
      : {}),
    multiplier: {
      enabled: Boolean(model.multiplier?.enabled),
      thresholdTokens: model.multiplier?.thresholdTokens ?? 272000,
      inputMultiplier: model.multiplier?.inputMultiplier ?? 1,
      outputMultiplier: model.multiplier?.outputMultiplier ?? 1,
    },
    contextWindow: model.contextWindow ?? null,
    maxContextTokens: model.maxContextTokens ?? null,
    ...(typeof model.avgCacheHitRatePct === 'number' && Number.isFinite(model.avgCacheHitRatePct)
      ? { avgCacheHitRatePct: model.avgCacheHitRatePct }
      : {}),
  };
}

export function customSetToExport(models) {
  return {
    format: 'models-json-calculator-custom-set',
    version: 1,
    models: models.map(customModelToExport),
  };
}

export function normalizeStoredModel(raw) {
  const normalized = normalizeModelConfig(raw, { custom: true, sourceLabel: 'Custom' });
  return normalized.model || null;
}

export function loadCustomModels() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const text = localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (!text) return [];
    const parsed = JSON.parse(text);
    const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.models) ? parsed.models : [];
    const models = [];
    for (const entry of entries) {
      const model = normalizeStoredModel(entry);
      if (model && !models.some((existing) => existing.key === model.key)) models.push(model);
    }
    return models;
  } catch {
    return [];
  }
}

export function saveCustomModels(models) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(customSetToExport(models)));
  } catch {
    // Storage can be unavailable (private browsing/quota); in-memory state still works.
  }
}

export function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function makeCustomId(displayName, existing = []) {
  const base = slugify(displayName) || 'custom-model';
  const used = new Set(existing.map((model) => model.id));
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(base + '-' + index)) index += 1;
  return base + '-' + index;
}

export function newCustomModel(overrides = {}, existing = []) {
  const displayName = overrides.displayName || 'New custom model';
  const id = overrides.id || makeCustomId(displayName, existing);
  const normalized = normalizeModelConfig({
    format: CUSTOM_FORMAT,
    version: 1,
    provider: 'custom',
    displayName,
    currency: 'USD',
    input: 1,
    output: 4,
    cacheRead: 0.2,
    cacheWrite: null,
    contextWindow: 1_000_000,
    maxContextTokens: 1_000_000,
    multiplier: {
      enabled: true,
      thresholdTokens: 272_000,
      inputMultiplier: 2,
      outputMultiplier: 1.5,
    },
    ...overrides,
    id,
  }, { custom: true, sourceLabel: 'Custom' });
  return normalized.model;
}

export function upsertCustomModel(models, model) {
  const next = models.filter((existing) => existing.key !== model.key);
  next.push(model);
  next.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return next;
}

export function removeCustomModel(models, key) {
  return models.filter((model) => model.key !== key);
}

export function importCustomModels(raw, existing = []) {
  const result = normalizeImport(raw, { custom: true, sourceLabel: 'Imported' });
  let models = existing;
  for (const model of result.models) {
    models = upsertCustomModel(models, model);
  }
  return { models, imported: result.models, errors: result.errors, warnings: result.warnings };
}
