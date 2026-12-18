// Lite catalog selection.
//
// Two deterministic policies are supported:
//   - mainstream-or-recent: the curated mainstream providers OR an effective
//     date inside the trailing window. This is the historical policy.
//   - top-per-provider: at most N newest models per provider, ranked by the
//     effective date (releaseDate, falling back to lastUpdated) and then by
//     model id. Every provider is represented; models without a usable date
//     are excluded explicitly.
//
// Everything here is a pure function of its inputs so a fixed asOf produces
// byte-identical output.

import { readFile } from 'node:fs/promises';

export const DEFAULT_CONFIG_PATH = 'config/mainstream-providers.json';

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function daysInMonth(year, month) {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/**
 * True when value is a complete, real calendar date in YYYY-MM-DD form.
 * Partial dates such as "2026-07" and epoch sentinels are not accepted.
 */
export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

/**
 * Subtract whole calendar months from a YYYY-MM-DD date, clamping the day to
 * the last day of the target month (2024-02-29 minus 12 months -> 2023-02-28).
 */
export function subtractMonthsIsoDate(isoDate, months) {
  if (!isValidIsoDate(isoDate)) throw new Error('invalid ISO date: ' + JSON.stringify(isoDate));
  if (!Number.isInteger(months) || months < 0) {
    throw new Error('months must be a non-negative integer');
  }
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const total = year * 12 + (month - 1) - months;
  if (total < 0) throw new Error('date underflow: ' + isoDate + ' - ' + months + ' months');
  const targetYear = Math.floor(total / 12);
  const targetMonth = (total % 12) + 1;
  const targetDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  const pad = (number, width) => String(number).padStart(width, '0');
  return pad(targetYear, 4) + '-' + pad(targetMonth, 2) + '-' + pad(targetDay, 2);
}

/**
 * Effective lite-window date for a model.
 * releaseDate wins when it is a complete valid date; otherwise lastUpdated is
 * tried. Missing, partial, or malformed values yield null.
 */
export function modelFreshnessDate(model) {
  const capabilities = model && model.capabilities;
  if (!capabilities || typeof capabilities !== 'object') return null;
  if (isValidIsoDate(capabilities.releaseDate)) return capabilities.releaseDate;
  if (isValidIsoDate(capabilities.lastUpdated)) return capabilities.lastUpdated;
  return null;
}

export function isWithinWindow(date, asOf, windowMonths) {
  if (!isValidIsoDate(date) || !isValidIsoDate(asOf)) return false;
  const cutoffDate = subtractMonthsIsoDate(asOf, windowMonths);
  return date >= cutoffDate && date <= asOf;
}

/**
 * Parse and validate config/mainstream-providers.json.
 * Returns a normalized view; unknown extra keys are ignored so the config can
 * carry human-audit metadata without coupling the build to prose fields.
 */
export function parseMainstreamConfig(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('mainstream config must be a JSON object');
  }
  if (raw.configVersion !== '1') {
    throw new Error('mainstream config configVersion must be "1"');
  }
  const policy = raw.policy;
  if (policy === null || typeof policy !== 'object' || Array.isArray(policy)) {
    throw new Error('mainstream config policy must be an object');
  }
  if (typeof policy.name !== 'string' || policy.name === '') {
    throw new Error('mainstream config policy.name is required');
  }
  if (policy.name === 'mainstream-or-recent') {
    if (!Number.isInteger(policy.windowMonths) || policy.windowMonths <= 0) {
      throw new Error('mainstream config policy.windowMonths must be a positive integer');
    }
  } else if (policy.name === 'top-per-provider') {
    if (!Number.isInteger(policy.topPerProvider) || policy.topPerProvider <= 0) {
      throw new Error('mainstream config policy.topPerProvider must be a positive integer');
    }
    if (policy.windowMonths !== undefined && (!Number.isInteger(policy.windowMonths) || policy.windowMonths <= 0)) {
      throw new Error('mainstream config policy.windowMonths must be a positive integer when present');
    }
  } else {
    throw new Error('unsupported mainstream config policy: ' + policy.name);
  }
  if (!Array.isArray(raw.providers) || raw.providers.length === 0) {
    throw new Error('mainstream config providers must be a non-empty array');
  }
  const seen = new Set();
  const providers = [];
  for (const entry of raw.providers) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('mainstream config provider entries must be objects');
    }
    if (typeof entry.id !== 'string' || entry.id.trim() === '') {
      throw new Error('mainstream config provider entry has no id');
    }
    if (seen.has(entry.id)) throw new Error('duplicate mainstream provider id: ' + entry.id);
    seen.add(entry.id);
    providers.push({
      id: entry.id,
      vendor: typeof entry.vendor === 'string' ? entry.vendor : null,
      group: typeof entry.group === 'string' ? entry.group : null,
      note: typeof entry.note === 'string' ? entry.note : null,
    });
  }
  const ids = providers.map((entry) => entry.id).sort(compareStrings);
  return {
    configVersion: raw.configVersion,
    policy: {
      name: policy.name,
      windowMonths: Number.isInteger(policy.windowMonths) ? policy.windowMonths : null,
      topPerProvider: Number.isInteger(policy.topPerProvider) ? policy.topPerProvider : null,
      ranking:
        policy.name === 'top-per-provider'
          ? 'effectiveDate desc, model id asc'
          : null,
    },
    providers,
    ids,
  };
}

export async function loadMainstreamConfig(filePath) {
  const text = await readFile(filePath, 'utf8');
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error('mainstream config is not valid JSON: ' + error.message);
  }
  return parseMainstreamConfig(raw);
}

/**
 * Return mainstream provider ids that are absent from the catalog providers.
 * This is the audit hook that makes a typo'd mainstream id fail validation
 * and tests instead of silently shrinking the lite catalog.
 */
export function findMissingMainstreamProviders(config, catalog) {
  const declared = new Set((catalog.providers || []).map((provider) => provider.id));
  return config.ids.filter((id) => !declared.has(id));
}

/**
 * Build the lite catalog from a full catalog. The full catalog is never
 * mutated. Models and providers keep the full catalog's order; a provider is
 * included when at least one of its models is included.
 */
export function buildLiteCatalog(catalog, options) {
  const { asOf, config, configPath = DEFAULT_CONFIG_PATH } = options || {};
  if (!isValidIsoDate(asOf)) {
    throw new Error('asOf must be a complete YYYY-MM-DD date, got ' + JSON.stringify(asOf));
  }
  if (!config || !Array.isArray(config.ids) || !config.policy) {
    throw new Error('buildLiteCatalog requires a parsed mainstream config');
  }
  if (!Array.isArray(catalog.models) || !Array.isArray(catalog.providers)) {
    throw new Error('buildLiteCatalog requires a catalog with models and providers');
  }
  const missing = findMissingMainstreamProviders(config, catalog);
  if (missing.length > 0) {
    throw new Error('mainstream config lists provider id(s) missing from catalog: ' + missing.join(', '));
  }

  const windowMonths = config.policy.windowMonths;
  const topPerProvider = config.policy.topPerProvider;
  const mainstream = new Set(config.ids);
  const includedProviders = new Set();
  const models = [];
  let selection;

  if (config.policy.name === 'top-per-provider') {
    const buckets = new Map();
    let excludedNoDate = 0;
    let excludedFuture = 0;
    for (const model of catalog.models) {
      const effectiveDate = modelFreshnessDate(model);
      if (effectiveDate === null) {
        excludedNoDate += 1;
        continue;
      }
      if (effectiveDate > asOf) {
        excludedFuture += 1;
        continue;
      }
      const bucket = buckets.get(model.provider) || [];
      bucket.push({ model, effectiveDate });
      buckets.set(model.provider, bucket);
    }
    const includedKeys = new Set();
    let excludedBeyondTop = 0;
    for (const [provider, bucket] of buckets) {
      bucket.sort(
        (a, b) =>
          compareStrings(b.effectiveDate, a.effectiveDate) ||
          compareStrings(a.model.id, b.model.id),
      );
      for (let index = 0; index < bucket.length; index += 1) {
        if (index < topPerProvider) {
          includedKeys.add(provider + '/' + bucket[index].model.id);
        } else {
          excludedBeyondTop += 1;
        }
      }
    }
    for (const model of catalog.models) {
      if (!includedKeys.has(model.provider + '/' + model.id)) continue;
      includedProviders.add(model.provider);
      models.push(structuredClone(model));
    }
    selection = {
      policy: 'top-per-provider',
      windowMonths: null,
      cutoffDate: null,
      topPerProvider,
      ranking: config.policy.ranking,
      mainstreamConfig: configPath,
      mainstreamProviders: config.ids.slice(),
      counts: {
        candidates: catalog.models.length,
        included: models.length,
        excludedNoDate,
        excludedFuture,
        excludedBeyondTop,
      },
    };
  } else {
    const cutoffDate = subtractMonthsIsoDate(asOf, windowMonths);
    for (const model of catalog.models) {
      const viaProvider = mainstream.has(model.provider);
      const effectiveDate = modelFreshnessDate(model);
      const viaDate = effectiveDate !== null && isWithinWindow(effectiveDate, asOf, windowMonths);
      if (!viaProvider && !viaDate) continue;
      includedProviders.add(model.provider);
      models.push(structuredClone(model));
    }
    selection = {
      policy: config.policy.name,
      windowMonths,
      cutoffDate,
      mainstreamConfig: configPath,
      mainstreamProviders: config.ids.slice(),
    };
  }

  const providers = catalog.providers
    .filter((provider) => includedProviders.has(provider.id))
    .map((provider) => structuredClone(provider));

  const lite = {};
  if (Object.prototype.hasOwnProperty.call(catalog, '$schema')) lite.$schema = catalog.$schema;
  lite.schemaVersion = catalog.schemaVersion;
  lite.asOf = asOf;
  lite.selection = selection;
  lite.sources = structuredClone(catalog.sources);
  lite.taxonomy = structuredClone(catalog.taxonomy);
  lite.providers = providers;
  lite.models = models;
  return lite;
}

/**
 * Recompute the expected lite catalog for a full catalog and compare key
 * membership. Returns a list of human-readable differences (empty when the
 * lite catalog is exactly the deterministic selection of the full catalog).
 */
export function diffLiteSelection(fullCatalog, liteCatalog, config, configPath = DEFAULT_CONFIG_PATH) {
  const differences = [];
  if (!liteCatalog || typeof liteCatalog !== 'object') {
    return ['lite catalog must be an object'];
  }
  if (!isValidIsoDate(liteCatalog.asOf)) {
    return ['lite catalog has no valid asOf date'];
  }
  const expected = buildLiteCatalog(fullCatalog, {
    asOf: liteCatalog.asOf,
    config,
    configPath,
  });
  if (expected.selection.policy !== (liteCatalog.selection && liteCatalog.selection.policy)) {
    differences.push('selection.policy differs from expected ' + expected.selection.policy);
  }
  if (expected.selection.windowMonths !== (liteCatalog.selection && liteCatalog.selection.windowMonths)) {
    differences.push('selection.windowMonths differs from expected ' + expected.selection.windowMonths);
  }
  if (expected.selection.cutoffDate !== (liteCatalog.selection && liteCatalog.selection.cutoffDate)) {
    differences.push('selection.cutoffDate differs from expected ' + expected.selection.cutoffDate);
  }
  if (expected.selection.topPerProvider !== (liteCatalog.selection && liteCatalog.selection.topPerProvider)) {
    differences.push(
      'selection.topPerProvider differs from expected ' + expected.selection.topPerProvider,
    );
  }
  if (expected.selection.ranking !== (liteCatalog.selection && liteCatalog.selection.ranking)) {
    differences.push('selection.ranking differs from expected ' + expected.selection.ranking);
  }
  if (JSON.stringify(expected.selection.counts) !== JSON.stringify(liteCatalog.selection && liteCatalog.selection.counts)) {
    differences.push('selection.counts differs from the deterministic selection counts');
  }
  if (expected.selection.mainstreamConfig !== (liteCatalog.selection && liteCatalog.selection.mainstreamConfig)) {
    differences.push(
      'selection.mainstreamConfig differs from the loaded config path ' + configPath,
    );
  }
  if (
    JSON.stringify(expected.selection.mainstreamProviders) !==
    JSON.stringify(liteCatalog.selection && liteCatalog.selection.mainstreamProviders)
  ) {
    differences.push('selection.mainstreamProviders differs from config/mainstream-providers.json');
  }
  const eKeys = expected.models.map((model) => model.provider + '/' + model.id);
  const aKeys = (liteCatalog.models || []).map((model) => model.provider + '/' + model.id);
  const expectedSet = new Set(eKeys);
  const actualSet = new Set(aKeys);
  for (const key of aKeys) {
    if (!expectedSet.has(key)) differences.push('lite contains unexpected model ' + key);
  }
  for (const key of eKeys) {
    if (!actualSet.has(key)) differences.push('lite is missing expected model ' + key);
  }
  if (JSON.stringify(eKeys) !== JSON.stringify(aKeys)) {
    differences.push('lite models are not in the expected deterministic order');
  }
  if (JSON.stringify(expected) !== JSON.stringify(liteCatalog)) {
    differences.push('lite catalog content differs from the deterministic projection of the full catalog');
  }
  return differences.slice(0, 50);
}
