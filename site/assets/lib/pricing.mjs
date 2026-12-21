// Price-calculation kernel for the models-json site.
//
// This is a direct implementation of the Owner-supplied price chart
// `models-price-chart.html` (functions getEffectivePrices, calcMetrics and
// toDisplayCurrency). Do not "improve" the arithmetic: the attachment's
// conventions are the contract.
//
// Units, exactly as in the attachment:
//   - prices are money per 1,000,000 tokens;
//   - contextK and outPerTurnK are in thousands of tokens (1000 = 1M);
//   - a context-size tier applies when context is strictly greater than the
//     threshold in multiplier mode (attachment `useLongCtx`), while catalog
//     tiers apply at or above their minContextTokens (catalog schema).
//
// The site adds two things on top of the attachment:
//   1. catalog pricing `tiers` (explicit price lines, highest applicable tier
//      wins, missing fields inherit from the tier below and finally baseline);
//   2. import/normalization of catalog or custom model JSON.
// The turn-cost formula itself is untouched.

import { RATES_DATE, RATES_SOURCE, RATES_UPDATED_AT, FX_RATES } from './rates.mjs';

export const PRICE_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite'];
export const DISPLAY_CURRENCIES = ['USD', 'CNY', 'TWD', 'JPY', 'KRW', 'EUR', 'RUB', 'SAR', 'AED', 'BRL', 'GBP', 'HKD', 'INR', 'CAD', 'AUD', 'SGD', 'CHF'];
export const DEFAULT_FX_RATE = 7.2;
export { FX_RATES, RATES_SOURCE, RATES_UPDATED_AT, RATES_DATE };

function finiteNonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function finitePositive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function firstPrice(...values) {
  for (const value of values) {
    const price = finiteNonNegative(value);
    if (price !== null) return price;
  }
  return null;
}

function pickPrice(sources, keys) {
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      const price = finiteNonNegative(source[key]);
      if (price !== null) return price;
    }
  }
  return null;
}

export function clampHitRate(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, number));
}

export function clampMultiplier(value, fallback = 1) {
  // Attachment: Math.max(1, Number(value) || 1).
  const number = Number(value);
  if (!Number.isFinite(number) || number === 0) return fallback;
  return Math.max(1, number);
}

/**
 * Attachment getGlobalSettings(): Math.max(0.0001, Number(fx) || 7.2).
 * Zero/empty/invalid fx falls back to 7.2; nonzero values below 0.0001 clamp.
 */
export function normalizeFxRate(value, fallback = DEFAULT_FX_RATE) {
  const number = Number(value);
  if (!Number.isFinite(number) || number === 0) return fallback;
  return Math.max(0.0001, number);
}

export function currencySymbol(currency) {
  const symbols = {
    USD: '$',
    CNY: '¥',
    TWD: 'NT$',
    JPY: 'JP¥',
    KRW: '₩',
    EUR: '€',
    RUB: '₽',
    SAR: 'SAR ',
    AED: 'AED ',
    BRL: 'R$',
    GBP: '£',
    HKD: 'HK$',
    INR: '₹',
    CAD: 'C$',
    AUD: 'A$',
    SGD: 'S$',
    CHF: 'CHF ',
  };
  return symbols[currency] ?? (currency ? currency + ' ' : '');
}

/** Daily snapshot rate: units of `toCurrency` per 1 unit of `fromCurrency`. */
export function rateBetween(fromCurrency, toCurrency, rates = FX_RATES) {
  if (fromCurrency === toCurrency) return 1;
  const fromRate = rates[fromCurrency];
  const toRate = rates[toCurrency];
  if (!(typeof fromRate === 'number' && fromRate > 0 && typeof toRate === 'number' && toRate > 0)) return 1;
  return toRate / fromRate;
}

export function convertCurrency(value, fromCurrency, toCurrency, rates = FX_RATES) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  if (fromCurrency === toCurrency) return value;
  const fromRate = rates[fromCurrency];
  const toRate = rates[toCurrency];
  if (!(typeof fromRate === 'number' && fromRate > 0 && typeof toRate === 'number' && toRate > 0)) return value;
  return (value / fromRate) * toRate;
}

/**
 * Display conversion. With a `rates` table (the committed daily snapshot), any
 * two supported currencies cross-convert through USD. Without it, the legacy
 * Owner attachment USD <-> CNY fx pair is preserved exactly for callers/tests.
 */
/** Return a copy of the USD-based rates table with one pair overridden. */
export function overrideRate(rates, fromCurrency, toCurrency, rate) {
  const next = { ...rates, USD: rates.USD ?? 1 };
  const value = Number(rate);
  if (fromCurrency === toCurrency || !Number.isFinite(value) || value <= 0 || !fromCurrency || !toCurrency) {
    return next;
  }
  if (toCurrency === 'USD') {
    next[fromCurrency] = 1 / Math.max(0.0001, value);
  } else {
    const fromRate = next[fromCurrency] ?? 1;
    next[toCurrency] = fromRate * value;
  }
  return next;
}

export function fxPairFor(sourceCurrency, displayCurrency) {
  if (sourceCurrency !== displayCurrency) {
    return { from: sourceCurrency || 'USD', to: displayCurrency || 'USD' };
  }
  if (displayCurrency !== 'USD') return { from: 'USD', to: displayCurrency || 'USD' };
  return { from: 'USD', to: 'CNY' };
}

export function toDisplayCurrency(value, fromCurrency, toCurrency, fxRate = DEFAULT_FX_RATE, rates) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  if (fromCurrency === toCurrency) return value;
  if (rates) {
    const fromRate = rates[fromCurrency];
    const toRate = rates[toCurrency];
    if (typeof fromRate === 'number' && fromRate > 0 && typeof toRate === 'number' && toRate > 0) {
      return (value / fromRate) * toRate;
    }
  }
  const fx = normalizeFxRate(fxRate);
  if (fromCurrency === 'USD' && toCurrency === 'CNY') return value * fx;
  if (fromCurrency === 'CNY' && toCurrency === 'USD') return value / fx;
  return value;
}

/**
 * Merge a tier's explicit fields over the baseline line. Tier fields that are
 * absent (or null) fall back to the top-level baseline, per the catalog schema
 * and the attachment's per-context price model. (A tier does not inherit from
 * the previous tier.)
 */
export function resolveTierLines(model) {
  const baseline = {
    input: model.input ?? null,
    output: model.output ?? null,
    cacheRead: model.cacheRead ?? null,
    cacheWrite: model.cacheWrite ?? null,
  };
  const lines = [];
  const tiers = [...(model.tiers || [])].sort((a, b) => a.minContextTokens - b.minContextTokens);
  for (const tier of tiers) {
    const line = { ...baseline };
    let changed = false;
    for (const key of PRICE_KEYS) {
      if (tier[key] !== null && tier[key] !== undefined) {
        line[key] = tier[key];
        changed = true;
      }
    }
    lines.push({
      minContextTokens: tier.minContextTokens,
      line,
      changed,
      explicit: { ...tier },
    });
  }
  return lines;
}

/**
 * Effective per-1M price line for a context size.
 *
 * mode:
 *   'auto'       -> catalog tiers when present, otherwise multiplier, else base
 *   'tiers'      -> catalog semantics (context >= minContextTokens)
 *   'multiplier' -> attachment semantics (contextK > thresholdK, scaled)
 *   'base'       -> baseline only
 */
export function effectivePriceLine(model, contextK, mode = 'auto', timeTierId) {
  const context = Number.isFinite(Number(contextK)) ? Math.max(0, Number(contextK)) : 0;
  const contextTokens = context * 1000;
  let line = {
    input: model.input ?? null,
    output: model.output ?? null,
    cacheRead: model.cacheRead ?? null,
    cacheWrite: model.cacheWrite ?? null,
  };
  let appliedTier = null;
  let usedMode = mode;

  if (usedMode === 'auto') {
    if (Array.isArray(model.tiers) && model.tiers.length > 0) usedMode = 'tiers';
    else if (model.multiplier && model.multiplier.enabled) usedMode = 'multiplier';
    else usedMode = 'base';
  }

  if (usedMode === 'tiers' && Array.isArray(model.tiers) && model.tiers.length > 0) {
    for (const tier of resolveTierLines(model)) {
      if (contextTokens >= tier.minContextTokens) {
        line = tier.line;
        appliedTier = {
          kind: 'catalog-tier',
          minContextTokens: tier.minContextTokens,
          line: tier.line,
          explicit: tier.explicit,
        };
      }
    }
  } else if (usedMode === 'multiplier' && model.multiplier && model.multiplier.enabled) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    if (context > thresholdK) {
      line = {
        ...line,
        input: line.input === null ? null : line.input * model.multiplier.inputMultiplier,
        cacheRead: line.cacheRead === null ? null : line.cacheRead * model.multiplier.inputMultiplier,
        output: line.output === null ? null : line.output * model.multiplier.outputMultiplier,
      };
      appliedTier = {
        kind: 'multiplier',
        minContextTokens: model.multiplier.thresholdTokens,
        line,
        inputMultiplier: model.multiplier.inputMultiplier,
        outputMultiplier: model.multiplier.outputMultiplier,
      };
    }
  }

  let appliedTimeTier = null;
  if (Array.isArray(model.timeTiers) && model.timeTiers.length > 0) {
    const tier =
      model.timeTiers.find((entry) => entry.id === timeTierId) ||
      model.timeTiers.find((entry) => entry.default) ||
      model.timeTiers[0];
    if (tier) {
      const next = { ...line };
      for (const key of PRICE_KEYS) {
        const explicit = tier[key];
        if (explicit !== null && explicit !== undefined) next[key] = explicit;
        else if (tier.multiplier !== 1 && next[key] !== null) next[key] = next[key] * tier.multiplier;
      }
      line = next;
      appliedTimeTier = {
        id: tier.id,
        default: tier.default,
        multiplier: tier.multiplier,
        line: { ...next },
        ...(tier.window ? { window: tier.window } : {}),
      };
    }
  }

  return {
    line,
    appliedTier,
    mode: usedMode,
    ...(appliedTimeTier ? { appliedTimeTier } : {}),
  };
}

/**
 * Effective hit/miss/output prices. Missing cacheRead falls back to the
 * uncached input price (no fabricated cache discount); missing input/output
 * are treated as 0 with explicit warnings so the UI can stay useful.
 */
export function effectivePrices(model, contextK, mode = 'auto', timeTierId) {
  const resolved = effectivePriceLine(model, contextK, mode, timeTierId);
  const input = finiteNonNegative(resolved.line.input);
  const output = finiteNonNegative(resolved.line.output);
  const cacheRead = finiteNonNegative(resolved.line.cacheRead);
  const warnings = [];
  if (input === null) warnings.push('input-missing');
  if (output === null) warnings.push('output-missing');
  if (cacheRead === null) warnings.push('cache-missing');

  return {
    hit: cacheRead !== null ? cacheRead : input !== null ? input : 0,
    miss: input !== null ? input : 0,
    out: output !== null ? output : 0,
    cacheHitFellBack: cacheRead === null,
    missing: {
      input: input === null,
      output: output === null,
      cacheRead: cacheRead === null,
    },
    line: resolved.line,
    appliedTier: resolved.appliedTier,
    ...(resolved.appliedTimeTier ? { appliedTimeTier: resolved.appliedTimeTier } : {}),
    mode: resolved.mode,
    warnings,
  };
}

/**
 * Attachment calcMetrics() with effective prices already resolved.
 * contextK / outPerTurnK are in K tokens; prices are per 1M tokens.
 */
export function calcTurnCost({ hit, miss, out, contextK, hitRatePct, outPerTurnK }) {
  const h = clampHitRate(hitRatePct) / 100;
  const context = Number.isFinite(Number(contextK)) ? Math.max(0, Number(contextK)) : 0;
  const outputK = Number.isFinite(Number(outPerTurnK)) ? Math.max(0, Number(outPerTurnK)) : 0;
  const hitPrice = finiteNonNegative(hit) ?? 0;
  const missPrice = finiteNonNegative(miss) ?? 0;
  const outPrice = finiteNonNegative(out) ?? 0;

  const mixedInputPricePer1M = h * hitPrice + (1 - h) * missPrice;
  const inputCost = (context / 1000) * mixedInputPricePer1M;
  const outputCost = (outputK / 1000) * outPrice;
  const totalCost = inputCost + outputCost;
  const per1mEquivalent = context > 0
    ? mixedInputPricePer1M + (outputK / context) * outPrice
    : mixedInputPricePer1M;

  return {
    mixedInputPricePer1M,
    inputCost,
    outputCost,
    totalCost,
    per1mEquivalent,
    hitRate: h,
  };
}

/**
 * Full single-turn calculation for a normalized model.
 * All money in the result is in displayCurrency.
 */
export function calcModelCost(model, options = {}) {
  const contextK = options.contextK ?? model.defaultContextK ?? 0;
  const hitRatePct = clampHitRate(options.hitRatePct ?? model.avgCacheHitRatePct ?? 98);
  const outPerTurnK = Number.isFinite(Number(options.outPerTurnK))
    ? Math.max(0, Number(options.outPerTurnK))
    : 4;
  const displayCurrency = options.displayCurrency || 'USD';
  const fxRate = normalizeFxRate(options.fxRate, DEFAULT_FX_RATE);
  const mode = options.mode || 'auto';
  const fromCurrency = model.currency || 'USD';

  const prices = effectivePrices(model, contextK, mode, options.timeTierId);
  const rates = options.rates ?? (options.fxRate === undefined ? FX_RATES : undefined);
  const money = {
    hit: toDisplayCurrency(prices.hit, fromCurrency, displayCurrency, fxRate, rates),
    miss: toDisplayCurrency(prices.miss, fromCurrency, displayCurrency, fxRate, rates),
    out: toDisplayCurrency(prices.out, fromCurrency, displayCurrency, fxRate, rates),
  };
  const metrics = calcTurnCost({
    ...money,
    contextK,
    hitRatePct,
    outPerTurnK,
  });

  return {
    model,
    contextK,
    hitRatePct,
    outPerTurnK,
    displayCurrency,
    fxRate,
    sourceCurrency: fromCurrency,
    mode: prices.mode,
    prices,
    ...(prices.appliedTimeTier ? { timeTier: prices.appliedTimeTier } : {}),
    money,
    metrics,
    warnings: prices.warnings,
  };
}

/**
 * Rows for the tier step table. Catalog tiers are evaluated at their exact
 * threshold (>= semantics). Multiplier mode gets just-below / threshold /
 * just-above rows so the attachment's strict-> jump is visible.
 */
export function calcSessionCost(model, options = {}) {
  const targetContextK = Number.isFinite(Number(options.contextK ?? model.defaultContextK ?? 0))
    ? Math.max(0, Number(options.contextK ?? model.defaultContextK ?? 0))
    : 0;
  const hitRatePct = clampHitRate(options.hitRatePct ?? model.avgCacheHitRatePct ?? 98);
  const outPerTurnK = Number.isFinite(Number(options.outPerTurnK))
    ? Math.max(0, Number(options.outPerTurnK))
    : 4;
  const displayCurrency = options.displayCurrency || 'USD';
  const fxRate = normalizeFxRate(options.fxRate, DEFAULT_FX_RATE);
  const mode = options.mode || 'auto';
  const fromCurrency = model.currency || 'USD';

  const hasStart =
    options.startContextK !== undefined &&
    options.startContextK !== null &&
    Number.isFinite(Number(options.startContextK));
  const requestedStart = hasStart ? Math.max(0, Number(options.startContextK)) : null;
  const requestedSteps =
    options.steps !== undefined && options.steps !== null && Number.isFinite(Number(options.steps))
      ? Math.max(0, Number(options.steps))
      : null;

  let startContextK = 0;
  let endContextK = targetContextK;
  let steps = 0;
  if (outPerTurnK <= 0) {
    startContextK = requestedStart ?? 0;
    endContextK = startContextK;
    steps = 0;
  } else if (requestedStart !== null && requestedSteps !== null && requestedSteps > 0) {
    startContextK = requestedStart;
    steps = requestedSteps;
    endContextK = startContextK + steps * outPerTurnK;
  } else if (requestedSteps !== null && requestedSteps > 0) {
    endContextK = targetContextK;
    const impliedStart = endContextK - requestedSteps * outPerTurnK;
    if (impliedStart >= 0) {
      startContextK = impliedStart;
      steps = requestedSteps;
    } else {
      startContextK = 0;
      steps = endContextK / outPerTurnK;
    }
  } else if (requestedStart !== null) {
    startContextK = Math.min(requestedStart, targetContextK);
    endContextK = targetContextK;
    steps = (endContextK - startContextK) / outPerTurnK;
  } else {
    startContextK = 0;
    endContextK = targetContextK;
    steps = endContextK / outPerTurnK;
  }

  const lastStepInputK =
    steps > 0
      ? startContextK + Math.floor(Math.max(0, steps - 1e-12)) * outPerTurnK
      : startContextK;
  const finalStepCost = calcModelCost(model, {
    ...options,
    contextK: Math.min(endContextK, lastStepInputK),
    outPerTurnK,
    hitRatePct,
  }).metrics.totalCost;
  if (steps <= 0) {
    return {
      contextK: endContextK,
      startContextK,
      endContextK,
      averageContextK: startContextK,
      outPerTurnK,
      steps: 0,
      inputCost: 0,
      outputCost: 0,
      totalCost: 0,
      averagePerStep: 0,
      finalStepCost,
    };
  }
  const h = hitRatePct / 100;
  const rates = options.rates ?? (options.fxRate === undefined ? FX_RATES : undefined);
  const lineAt = (context) => {
    const prices = effectivePrices(model, context, mode, options.timeTierId);
    const hit = toDisplayCurrency(prices.hit, fromCurrency, displayCurrency, fxRate, rates);
    const miss = toDisplayCurrency(prices.miss, fromCurrency, displayCurrency, fxRate, rates);
    const out = toDisplayCurrency(prices.out, fromCurrency, displayCurrency, fxRate, rates);
    return { mixed: h * hit + (1 - h) * miss, out };
  };
  const unitTokens = outPerTurnK * 1000;
  const nInt = Math.floor(steps + 1e-12);
  const frac = Math.max(0, steps - nInt);
  let inputCost = 0;
  let outputCost = 0;
  let contextSumK = 0;
  const boundaries = new Set([0, nInt]);
  const addBoundary = (value) => {
    if (!Number.isFinite(value)) return;
    boundaries.add(Math.max(0, Math.min(nInt, Math.ceil(value - 1e-9))));
  };
  for (const tier of model.tiers || []) {
    if (tier.minContextTokens <= 0) continue;
    addBoundary((tier.minContextTokens / 1000 - startContextK) / outPerTurnK);
  }
  if (model.multiplier?.enabled) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    const raw = (thresholdK - startContextK) / outPerTurnK;
    if (Number.isFinite(raw)) {
      boundaries.add(Math.max(0, Math.min(nInt, Math.floor(raw + 1e-9) + 1)));
    }
  }
  const sorted = [...boundaries].sort((a, b) => a - b);
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const startIndex = sorted[index];
    const endIndex = sorted[index + 1];
    const count = endIndex - startIndex;
    if (count <= 0) continue;
    const line = lineAt(startContextK + startIndex * outPerTurnK);
    const indexSum = ((startIndex + endIndex - 1) * count) / 2;
    const segmentContextSumK = count * startContextK + outPerTurnK * indexSum;
    contextSumK += segmentContextSumK;
    inputCost += (segmentContextSumK / 1000) * line.mixed;
    outputCost += ((count * outPerTurnK) / 1000) * line.out;
  }
  if (frac > 0) {
    const context = startContextK + nInt * outPerTurnK;
    const line = lineAt(context);
    contextSumK += frac * context;
    inputCost += ((frac * context) / 1000) * line.mixed;
    outputCost += ((frac * outPerTurnK) / 1000) * line.out;
  }
  const totalCost = inputCost + outputCost;
  return {
    contextK: endContextK,
    startContextK,
    endContextK,
    averageContextK: contextSumK / steps,
    outPerTurnK,
    steps,
    inputCost,
    outputCost,
    totalCost,
    averagePerStep: totalCost / steps,
    finalStepCost,
  };
}

export function sampleSessionCurve(model, options = {}, sampleCount = 64) {
  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : 1000;
  const points = new Map();
  const add = (x) => {
    if (!Number.isFinite(x) || x < 0) return;
    const contextK = Math.min(maxContextK, x);
    const result = calcSessionCost(model, { ...options, steps: undefined, contextK });
    points.set(contextK.toFixed(6), { x: contextK, y: result.totalCost });
  };
  const count = Math.max(8, Math.min(256, Math.floor(sampleCount)));
  for (let index = 0; index <= count; index += 1) add((maxContextK * index) / count);
  if (Array.isArray(model.tiers)) {
    for (const tier of model.tiers) {
      const thresholdK = tier.minContextTokens / 1000;
      add(thresholdK);
      add(Math.max(0, thresholdK - 0.001));
    }
  }
  if (model.multiplier && model.multiplier.enabled) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    add(thresholdK);
    add(Math.max(0, thresholdK - 0.001));
    add(thresholdK + 0.001);
  }
  return Array.from(points.values()).sort((a, b) => a.x - b.x);
}

export function tierBoundaryRows(model, options = {}) {
  const rows = [];
  const mode = options.mode || 'auto';
  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : null;
  const seen = new Set();

  const push = (contextK, label) => {
    if (!Number.isFinite(contextK) || contextK < 0) return;
    const key = contextK.toFixed(6) + '|' + label;
    if (seen.has(key)) return;
    seen.add(key);
    const result = calcModelCost(model, { ...options, contextK, mode });
    rows.push({
      contextK,
      label,
      metrics: result.metrics,
      prices: result.money,
      appliedTier: result.prices.appliedTier,
      sourceCurrency: result.sourceCurrency,
      displayCurrency: result.displayCurrency,
    });
  };

  push(0, 'Baseline (0)');
  if (mode === 'multiplier' || (mode === 'auto' && !model.tiers.length && model.multiplier.enabled)) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    push(Math.max(0, thresholdK - 0.001), 'Just below step');
    push(thresholdK, 'At threshold (not multiplied)');
    push(thresholdK + 0.001, 'Above step (multiplied)');
  } else {
    for (const tier of resolveTierLines(model)) {
      push(tier.minContextTokens / 1000, '>= ' + formatTokens(tier.minContextTokens));
    }
  }
  if (maxContextK !== null && maxContextK > 0) push(maxContextK, 'Max context');
  return rows;
}

/** Samples for the SVG cost curve; includes points either side of a step. */
export function sampleCostCurve(model, options = {}, sampleCount = 64) {
  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : 1000;
  const points = new Map();
  const add = (x) => {
    if (!Number.isFinite(x) || x < 0) return;
    const contextK = Math.min(maxContextK, x);
    const result = calcModelCost(model, { ...options, contextK });
    points.set(contextK.toFixed(6), { x: contextK, y: result.metrics.totalCost });
  };
  const count = Math.max(8, Math.min(256, Math.floor(sampleCount)));
  for (let index = 0; index <= count; index += 1) add((maxContextK * index) / count);

  if (Array.isArray(model.tiers)) {
    for (const tier of model.tiers) {
      const thresholdK = tier.minContextTokens / 1000;
      add(thresholdK);
      add(Math.max(0, thresholdK - 0.001));
    }
  }
  if (model.multiplier && model.multiplier.enabled) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    add(thresholdK);
    add(Math.max(0, thresholdK - 0.001));
    add(thresholdK + 0.001);
  }

  return Array.from(points.values()).sort((a, b) => a.x - b.x);
}

export function formatTokens(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return (Number.isInteger(millions) ? millions.toFixed(0) : millions.toFixed(millions < 10 ? 1 : 0)) + 'M';
  }
  if (value >= 1000) {
    const thousands = value / 1000;
    return (Number.isInteger(thousands) ? thousands.toFixed(0) : thousands.toFixed(1)) + 'K';
  }
  return String(Math.round(value));
}

/**
 * Normalize any of:
 *   - a catalog model (pricing.baseline + pricing.tiers),
 *   - a calculator custom model (flat prices + multiplier),
 *   - an attachment-style curve ({hitPrice, missPrice, outPrice, longThresholdK}),
 *   - a full catalog ({models:[...]}) or custom set ({models:[...]}) via normalizeImport.
 */
export function normalizeModelConfig(raw, options = {}) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { model: null, errors: ['Model config must be a JSON object.'], warnings: [] };
  }

  const pricing = raw.pricing && typeof raw.pricing === 'object' && !Array.isArray(raw.pricing) ? raw.pricing : {};
  const baseline = pricing.baseline && typeof pricing.baseline === 'object' && !Array.isArray(pricing.baseline)
    ? pricing.baseline
    : {};
  const topBaseline = raw.baseline && typeof raw.baseline === 'object' && !Array.isArray(raw.baseline)
    ? raw.baseline
    : {};
  const sources = [baseline, topBaseline, pricing, raw];

  const input = pickPrice(sources, ['input', 'inputPrice', 'missPrice', 'input_price', 'prompt']);
  const output = pickPrice(sources, ['output', 'outputPrice', 'outPrice', 'output_price', 'completion']);
  let cacheRead = pickPrice(sources, ['cacheRead', 'cacheReadPrice', 'cache_read', 'hitPrice', 'input_cache_read']);
  const cacheWrite = pickPrice(sources, ['cacheWrite', 'cacheWritePrice', 'cache_write', 'input_cache_write']);

  const tiersSource = Array.isArray(pricing.tiers) ? pricing.tiers : Array.isArray(raw.tiers) ? raw.tiers : [];
  const tiers = [];
  for (let index = 0; index < tiersSource.length; index += 1) {
    const entry = tiersSource[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push('Tier ' + (index + 1) + ' is not an object and was skipped.');
      continue;
    }
    const line = entry.baseline && typeof entry.baseline === 'object' ? entry.baseline : entry;
    const minContextTokens = firstPrice(
      entry.minContextTokens,
      entry.min_context_tokens,
      entry.thresholdTokens,
      entry.threshold_tokens,
      entry.size,
    );
    if (minContextTokens === null) {
      errors.push('Tier ' + (index + 1) + ' has no minContextTokens and was skipped.');
      continue;
    }
    tiers.push({
      minContextTokens: Math.round(minContextTokens),
      input: finiteNonNegative(line.input),
      output: finiteNonNegative(line.output),
      cacheRead: finiteNonNegative(line.cacheRead ?? line.cache_read),
      cacheWrite: finiteNonNegative(line.cacheWrite ?? line.cache_write),
    });
  }
  tiers.sort((a, b) => a.minContextTokens - b.minContextTokens);

  const timeTiersSource = Array.isArray(pricing.timeTiers)
    ? pricing.timeTiers
    : Array.isArray(raw.timeTiers)
      ? raw.timeTiers
      : [];
  const timeTiers = [];
  for (let index = 0; index < timeTiersSource.length; index += 1) {
    const entry = timeTiersSource[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push('Time tier ' + (index + 1) + ' is not an object and was skipped.');
      continue;
    }
    const id = String(entry.id ?? 'time-tier-' + (index + 1)).trim() || 'time-tier-' + (index + 1);
    const priceSource = entry.prices && typeof entry.prices === 'object'
      ? entry.prices
      : entry.baseline && typeof entry.baseline === 'object'
        ? entry.baseline
        : entry;
    const windowSource = entry.window && typeof entry.window === 'object' ? entry.window : null;
    const ranges = windowSource && Array.isArray(windowSource.ranges)
      ? windowSource.ranges.filter((range) => range && typeof range === 'object').map((range) => ({
          start: String(range.start ?? ''),
          end: String(range.end ?? ''),
        }))
      : [];
    const window = windowSource
      ? {
          timezone: String(windowSource.timezone ?? ''),
          days: Array.isArray(windowSource.days)
            ? windowSource.days.filter((day) => typeof day === 'string')
            : [],
          ranges,
          excludes: String(windowSource.excludes ?? ''),
        }
      : undefined;
    timeTiers.push({
      id,
      default: entry.default === true,
      multiplier: finiteNonNegative(entry.multiplier) ?? 1,
      input: finiteNonNegative(priceSource.input),
      output: finiteNonNegative(priceSource.output),
      cacheRead: finiteNonNegative(priceSource.cacheRead ?? priceSource.cache_read),
      cacheWrite: finiteNonNegative(priceSource.cacheWrite ?? priceSource.cache_write),
      ...(window ? { window } : {}),
    });
  }

  const multiplierSource = raw.multiplier && typeof raw.multiplier === 'object' ? raw.multiplier : {};
  const attachmentThresholdK = firstPrice(raw.longThreshold, raw.longThresholdK);
  const thresholdTokens = firstPrice(
    multiplierSource.thresholdTokens,
    multiplierSource.threshold_tokens,
    raw.longThresholdTokens,
    raw.longThresholdK ? raw.longThresholdK * 1000 : null,
    attachmentThresholdK !== null ? attachmentThresholdK * 1000 : null,
  ) ?? 272000;
  const multiplier = {
    enabled: Boolean(
      multiplierSource.enabled
      ?? raw.useLongCtx
      ?? raw.longContextEnabled
      ?? false,
    ),
    thresholdTokens,
    inputMultiplier: clampMultiplier(
      multiplierSource.inputMultiplier ?? raw.longInMul ?? raw.inputMultiplier,
      1,
    ),
    outputMultiplier: clampMultiplier(
      multiplierSource.outputMultiplier ?? raw.longOutMul ?? raw.outputMultiplier,
      1,
    ),
  };

  const capabilities = raw.capabilities && typeof raw.capabilities === 'object' ? raw.capabilities : {};
  const contextWindow = firstPrice(
    capabilities.contextWindow,
    raw.contextWindow,
    pricing.maxContextTokens,
    raw.maxContextTokens,
    raw.maxContext ? raw.maxContext * 1000 : null,
  );
  const maxContextTokens = firstPrice(
    pricing.maxContextTokens,
    raw.maxContextTokens,
    capabilities.contextWindow,
    raw.contextWindow,
    raw.maxContext ? raw.maxContext * 1000 : null,
  );

  const id = String(raw.id ?? raw.model ?? raw.name ?? options.id ?? 'custom-model').trim() || 'custom-model';
  const provider = String(raw.provider ?? raw.providerId ?? options.provider ?? 'custom').trim() || 'custom';
  const displayName = String(raw.displayName ?? raw.name ?? id).trim() || id;
  const currency = String(raw.currency ?? pricing.currency ?? options.currency ?? 'USD').trim().toUpperCase() || 'USD';

  if (input === null && output === null && cacheRead === null) {
    errors.push('No token prices found. The calculator will start at 0 until you add prices.');
  }
  const defaultCacheHitRaw = raw.avgCacheHitRatePct ?? pricing.avgCacheHitRatePct;
  const defaultCacheHitNumber =
    typeof defaultCacheHitRaw === 'number' && Number.isFinite(defaultCacheHitRaw)
      ? Math.max(0, Math.min(100, defaultCacheHitRaw))
      : null;

  const model = {
    key: provider + '/' + id,
    id,
    provider,
    displayName,
    kind: String(raw.kind ?? options.kind ?? 'llm'),
    family: raw.family ?? null,
    currency,
    input,
    output,
    cacheRead,
    cacheWrite,
    tiers,
    ...(timeTiers.length > 0 ? { timeTiers } : {}),
    multiplier,
    contextWindow,
    maxContextTokens,
    defaultContextK: raw.defaultContextK ?? null,
    ...(defaultCacheHitNumber !== null ? { avgCacheHitRatePct: defaultCacheHitNumber } : {}),
    custom: options.custom ?? Boolean(raw.custom),
    sourceLabel: String(
      raw.sourceLabel
      ?? options.sourceLabel
      ?? (raw.provider ? 'Catalog · ' + raw.provider : 'Custom'),
    ),
  };

  const warnings = [];
  if (input === null) warnings.push('Input price is missing; treated as 0 until one is entered.');
  if (output === null) warnings.push('Output price is missing; treated as 0 until one is entered.');
  if (cacheRead === null) warnings.push('Cache-read price is missing; cache hits are priced as uncached input.');
  if (multiplier.enabled && multiplier.thresholdTokens === null) {
    warnings.push('Long-context multiplier has no threshold; it will not apply.');
  }

  return { model, errors, warnings };
}

/**
 * Normalize a JSON import that may be a catalog, a calculator export, a
 * single model, or an attachment-style curve. Returns normalized models.
 */
export function normalizeImport(raw, options = {}) {
  const errors = [];
  const warnings = [];
  const candidates = [];
  if (!raw || typeof raw !== 'object') {
    return { models: [], errors: ['Imported JSON must be an object.'], warnings };
  }
  if (Array.isArray(raw.models)) {
    for (const entry of raw.models) candidates.push(entry);
  } else if (Array.isArray(raw)) {
    for (const entry of raw) candidates.push(entry);
  } else {
    const looksLikeModel = Boolean(
      raw.id
      || raw.name
      || raw.model
      || raw.pricing
      || raw.baseline
      || raw.input !== undefined
      || raw.missPrice !== undefined
      || raw.hitPrice !== undefined
      || raw.outPrice !== undefined,
    );
    if (!looksLikeModel) {
      return { models: [], errors: ['No model fields found in the imported JSON.'], warnings };
    }
    candidates.push(raw);
  }

  const models = [];
  for (const entry of candidates) {
    const normalized = normalizeModelConfig(entry, { ...options, custom: true });
    if (normalized.model) {
      if (models.some((model) => model.key === normalized.model.key)) {
        warnings.push('Duplicate model ' + normalized.model.key + ' in import; the last one wins.');
        const index = models.findIndex((model) => model.key === normalized.model.key);
        models[index] = normalized.model;
      } else {
        models.push(normalized.model);
      }
    }
    errors.push(...normalized.errors);
    warnings.push(...normalized.warnings);
  }

  if (models.length === 0) {
    errors.push('No models found in the imported JSON.');
  }
  return { models, errors, warnings };
}
