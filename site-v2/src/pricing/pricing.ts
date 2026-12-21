// Port of site/assets/lib/pricing.mjs. Do not change the arithmetic: the
// functions below mirror the Owner price chart and the current site kernel.
// Units: prices per 1,000,000 tokens; contextK/outPerTurnK in thousands.

import ratesData from "./rates.json";

export const PRICE_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;
export const DISPLAY_CURRENCIES = [
  "USD",
  "CNY",
  "TWD",
  "JPY",
  "KRW",
  "EUR",
  "RUB",
  "SAR",
  "AED",
  "BRL",
  "GBP",
  "HKD",
  "INR",
  "CAD",
  "AUD",
  "SGD",
  "CHF",
] as const;
export const DEFAULT_FX_RATE = 7.2;
export const FX_RATES: Record<string, number> = ratesData.rates;
export const RATES_SOURCE = ratesData.providerUrl;
export const RATES_UPDATED_AT = ratesData.updatedAt;
export const RATES_DATE = ratesData.updatedAt.slice(0, 10);

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  CNY: "¥",
  TWD: "NT$",
  JPY: "JP¥",
  KRW: "₩",
  EUR: "€",
  RUB: "₽",
  SAR: "﷼",
  AED: "د.إ",
  BRL: "R$",
  GBP: "£",
  HKD: "HK$",
  INR: "₹",
  CAD: "C$",
  AUD: "A$",
  SGD: "S$",
  CHF: "Fr.",
};

export type PriceKey = (typeof PRICE_KEYS)[number];
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number];
export type PricingMode = "auto" | "tiers" | "multiplier" | "base";
export type CurveMetric = "step" | "session";

export interface PriceLine {
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
}

export interface NormalizedTier extends PriceLine {
  minContextTokens: number;
}

export interface TimeTierWindow {
  timezone: string;
  days: string[];
  ranges: Array<{ start: string; end: string }>;
  excludes: string;
}

export interface NormalizedTimeTier extends PriceLine {
  id: string;
  default: boolean;
  multiplier: number;
  window?: TimeTierWindow;
}

export interface AppliedTimeTier {
  id: string;
  default: boolean;
  multiplier: number;
  line: PriceLine;
  window?: TimeTierWindow;
}

export interface ModelMultiplier {
  enabled: boolean;
  thresholdTokens: number;
  inputMultiplier: number;
  outputMultiplier: number;
}

export interface NormalizedModel {
  key: string;
  id: string;
  provider: string;
  displayName: string;
  kind: string;
  family: string | null;
  currency: string;
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  tiers: NormalizedTier[];
  timeTiers?: NormalizedTimeTier[];
  multiplier: ModelMultiplier;
  contextWindow: number | null;
  maxContextTokens: number | null;
  defaultContextK: number | null;
  /** Estimated typical cache hit ratio (%) from catalog metadata, when known. */
  avgCacheHitRatePct?: number | null;
  custom: boolean;
  sourceLabel: string;
  /** Creator identity metadata, carried through the calculator/model UI for ModelIcon. */
  vendor?: string | null;
  iconName?: string | null;
}

export interface NormalizeOptions {
  id?: string;
  provider?: string;
  currency?: string;
  kind?: string;
  custom?: boolean;
  sourceLabel?: string;
}

export interface NormalizeResult {
  model: NormalizedModel | null;
  errors: string[];
  warnings: string[];
}

export interface ImportResult {
  models: NormalizedModel[];
  errors: string[];
  warnings: string[];
}

export interface AppliedTier {
  kind: "catalog-tier" | "multiplier";
  minContextTokens: number;
  line: PriceLine;
  explicit?: Record<string, number | null | undefined>;
  inputMultiplier?: number;
  outputMultiplier?: number;
}

export interface EffectivePrices {
  hit: number;
  miss: number;
  out: number;
  cacheHitFellBack: boolean;
  missing: {
    input: boolean;
    output: boolean;
    cacheRead: boolean;
  };
  line: PriceLine;
  appliedTier: AppliedTier | null;
  appliedTimeTier?: AppliedTimeTier;
  mode: PricingMode;
  warnings: string[];
}

export interface TurnCostInput {
  hit: number;
  miss: number;
  out: number;
  contextK: number;
  hitRatePct: number;
  outPerTurnK: number;
}

export interface TurnMetrics {
  mixedInputPricePer1M: number;
  inputCost: number;
  outputCost: number;
  totalCost: number;
  per1mEquivalent: number;
  hitRate: number;
}

export interface CostOptions {
  contextK?: number;
  hitRatePct?: number;
  outPerTurnK?: number;
  displayCurrency?: string;
  fxRate?: number;
  /** USD-based daily rates overflow table; when present it takes precedence over the legacy fxRate pair. */
  rates?: Record<string, number>;
  mode?: PricingMode;
  timeTierId?: string;
  /** Session start context. Omitted means auto (0, or derived from contextK - steps*outPerTurnK). */
  startContextK?: number;
  /** Explicit session step count; omitted means auto from the context span. */
  steps?: number;
}

export interface SessionCost {
  /** End context after the final step (post-output). */
  contextK: number;
  startContextK: number;
  endContextK: number;
  averageContextK: number;
  outPerTurnK: number;
  steps: number;
  inputCost: number;
  outputCost: number;
  totalCost: number;
  averagePerStep: number;
  finalStepCost: number;
}

export interface ModelCost {
  model: NormalizedModel;
  contextK: number;
  hitRatePct: number;
  outPerTurnK: number;
  displayCurrency: string;
  fxRate: number;
  sourceCurrency: string;
  mode: PricingMode;
  prices: EffectivePrices;
  timeTier?: AppliedTimeTier;
  money: {
    hit: number;
    miss: number;
    out: number;
  };
  metrics: TurnMetrics;
  warnings: string[];
}

export interface TierBoundaryRow {
  contextK: number;
  label: string;
  metrics: TurnMetrics;
  prices: {
    hit: number;
    miss: number;
    out: number;
  };
  appliedTier: AppliedTier | null;
  sourceCurrency: string;
  displayCurrency: string;
}

function finiteNonNegative(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function firstPrice(...values: unknown[]): number | null {
  for (const value of values) {
    const price = finiteNonNegative(value);
    if (price !== null) return price;
  }
  return null;
}

function pickPrice(sources: unknown[], keys: string[]): number | null {
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const key of keys) {
      const price = finiteNonNegative((source as Record<string, unknown>)[key]);
      if (price !== null) return price;
    }
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function clampHitRate(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, number));
}

export function clampMultiplier(value: unknown, fallback = 1): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number === 0) return fallback;
  return Math.max(1, number);
}

export function normalizeFxRate(value: unknown, fallback = DEFAULT_FX_RATE): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number === 0) return fallback;
  return Math.max(0.0001, number);
}

export function currencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] ?? (currency ? currency + " " : "");
}

/** Daily snapshot rate: units of `toCurrency` per 1 unit of `fromCurrency`. */
export function rateBetween(
  fromCurrency: string,
  toCurrency: string,
  rates: Record<string, number> = FX_RATES,
): number {
  if (fromCurrency === toCurrency) return 1;
  const fromRate = rates[fromCurrency];
  const toRate = rates[toCurrency];
  if (!(typeof fromRate === "number" && fromRate > 0 && typeof toRate === "number" && toRate > 0)) {
    return 1;
  }
  return toRate / fromRate;
}

export function convertCurrency(
  value: number,
  fromCurrency: string,
  toCurrency: string,
  rates: Record<string, number> = FX_RATES,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  if (fromCurrency === toCurrency) return value;
  const fromRate = rates[fromCurrency];
  const toRate = rates[toCurrency];
  if (!(typeof fromRate === "number" && fromRate > 0 && typeof toRate === "number" && toRate > 0)) {
    return value;
  }
  return (value / fromRate) * toRate;
}

/** Return a copy of the USD-based rates table with one pair overridden. */
export function overrideRate(
  rates: Record<string, number>,
  fromCurrency: string,
  toCurrency: string,
  rate: number,
): Record<string, number> {
  const next: Record<string, number> = { ...rates, USD: rates.USD ?? 1 };
  const value = Number(rate);
  if (
    fromCurrency === toCurrency ||
    !Number.isFinite(value) ||
    value <= 0 ||
    typeof fromCurrency !== "string" ||
    typeof toCurrency !== "string" ||
    !fromCurrency ||
    !toCurrency
  ) {
    return next;
  }
  if (toCurrency === "USD") {
    next[fromCurrency] = 1 / Math.max(0.0001, value);
  } else {
    const fromRate = next[fromCurrency] ?? 1;
    next[toCurrency] = fromRate * value;
  }
  return next;
}

/** Rate pair shown/edited in the UI for a model's native and display currencies. */
export function fxPairFor(sourceCurrency: string, displayCurrency: string): { from: string; to: string } {
  if (sourceCurrency !== displayCurrency) {
    return { from: sourceCurrency || "USD", to: displayCurrency || "USD" };
  }
  if (displayCurrency !== "USD") return { from: "USD", to: displayCurrency || "USD" };
  return { from: "USD", to: "CNY" };
}

export function toDisplayCurrency(
  value: number,
  fromCurrency: string,
  toCurrency: string,
  fxRate = DEFAULT_FX_RATE,
  rates?: Record<string, number>,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  if (fromCurrency === toCurrency) return value;
  if (rates) {
    const fromRate = rates[fromCurrency];
    const toRate = rates[toCurrency];
    if (typeof fromRate === "number" && fromRate > 0 && typeof toRate === "number" && toRate > 0) {
      return (value / fromRate) * toRate;
    }
  }
  const fx = normalizeFxRate(fxRate);
  if (fromCurrency === "USD" && toCurrency === "CNY") return value * fx;
  if (fromCurrency === "CNY" && toCurrency === "USD") return value / fx;
  return value;
}

export function resolveTierLines(model: Pick<NormalizedModel, "input" | "output" | "cacheRead" | "cacheWrite" | "tiers">) {
  const baseline: PriceLine = {
    input: model.input ?? null,
    output: model.output ?? null,
    cacheRead: model.cacheRead ?? null,
    cacheWrite: model.cacheWrite ?? null,
  };
  const lines: Array<{
    minContextTokens: number;
    line: PriceLine;
    changed: boolean;
    explicit: Record<string, number | null | undefined>;
  }> = [];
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

export function effectivePriceLine(
  model: Pick<
    NormalizedModel,
    "input" | "output" | "cacheRead" | "cacheWrite" | "tiers" | "multiplier" | "timeTiers"
  >,
  contextK: number,
  mode: PricingMode = "auto",
  timeTierId?: string,
) {
  const context = Number.isFinite(Number(contextK)) ? Math.max(0, Number(contextK)) : 0;
  const contextTokens = context * 1000;
  let line: PriceLine = {
    input: model.input ?? null,
    output: model.output ?? null,
    cacheRead: model.cacheRead ?? null,
    cacheWrite: model.cacheWrite ?? null,
  };
  let appliedTier: AppliedTier | null = null;
  let usedMode: PricingMode = mode;

  if (usedMode === "auto") {
    if (Array.isArray(model.tiers) && model.tiers.length > 0) usedMode = "tiers";
    else if (model.multiplier && model.multiplier.enabled) usedMode = "multiplier";
    else usedMode = "base";
  }

  if (usedMode === "tiers" && Array.isArray(model.tiers) && model.tiers.length > 0) {
    for (const tier of resolveTierLines(model)) {
      if (contextTokens >= tier.minContextTokens) {
        line = tier.line;
        appliedTier = {
          kind: "catalog-tier",
          minContextTokens: tier.minContextTokens,
          line: tier.line,
          explicit: tier.explicit,
        };
      }
    }
  } else if (usedMode === "multiplier" && model.multiplier && model.multiplier.enabled) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    if (context > thresholdK) {
      line = {
        ...line,
        input: line.input === null ? null : line.input * model.multiplier.inputMultiplier,
        cacheRead: line.cacheRead === null ? null : line.cacheRead * model.multiplier.inputMultiplier,
        output: line.output === null ? null : line.output * model.multiplier.outputMultiplier,
      };
      appliedTier = {
        kind: "multiplier",
        minContextTokens: model.multiplier.thresholdTokens,
        line,
        inputMultiplier: model.multiplier.inputMultiplier,
        outputMultiplier: model.multiplier.outputMultiplier,
      };
    }
  }

  // Time-of-day pricing is layered after context tiers and the long-context
  // multiplier: an explicit time-tier price replaces the resolved line for
  // that key; a time-tier without explicit prices scales the resolved line by
  // its multiplier. Missing/unknown timeTierId falls back to the default tier.
  let appliedTimeTier: AppliedTimeTier | null = null;
  if (Array.isArray(model.timeTiers) && model.timeTiers.length > 0) {
    const tier =
      model.timeTiers.find((entry) => entry.id === timeTierId) ??
      model.timeTiers.find((entry) => entry.default) ??
      model.timeTiers[0];
    if (tier) {
      const next: PriceLine = { ...line };
      for (const key of PRICE_KEYS) {
        const explicit = tier[key];
        if (explicit !== null && explicit !== undefined) next[key] = explicit;
        else if (tier.multiplier !== 1 && next[key] !== null) {
          next[key] = (next[key] as number) * tier.multiplier;
        }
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

export function effectivePrices(
  model: Pick<
    NormalizedModel,
    "input" | "output" | "cacheRead" | "cacheWrite" | "tiers" | "multiplier" | "timeTiers"
  >,
  contextK: number,
  mode: PricingMode = "auto",
  timeTierId?: string,
): EffectivePrices {
  const resolved = effectivePriceLine(model, contextK, mode, timeTierId);
  const input = finiteNonNegative(resolved.line.input);
  const output = finiteNonNegative(resolved.line.output);
  const cacheRead = finiteNonNegative(resolved.line.cacheRead);
  const warnings: string[] = [];
  if (input === null) warnings.push("input-missing");
  if (output === null) warnings.push("output-missing");
  if (cacheRead === null) warnings.push("cache-missing");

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

export function calcTurnCost({ hit, miss, out, contextK, hitRatePct, outPerTurnK }: TurnCostInput): TurnMetrics {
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
  const per1mEquivalent =
    context > 0 ? mixedInputPricePer1M + (outputK / context) * outPrice : mixedInputPricePer1M;

  return {
    mixedInputPricePer1M,
    inputCost,
    outputCost,
    totalCost,
    per1mEquivalent,
    hitRate: h,
  };
}

export function calcModelCost(model: NormalizedModel, options: CostOptions = {}): ModelCost {
  const contextK = options.contextK ?? model.defaultContextK ?? 0;
  const hitRatePct = clampHitRate(options.hitRatePct ?? model.avgCacheHitRatePct ?? 98);
  const outPerTurnK = Number.isFinite(Number(options.outPerTurnK))
    ? Math.max(0, Number(options.outPerTurnK))
    : 4;
  const displayCurrency = options.displayCurrency || "USD";
  const fxRate = normalizeFxRate(options.fxRate, DEFAULT_FX_RATE);
  const mode = options.mode || "auto";
  const fromCurrency = model.currency || "USD";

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
 * Session model: output tokens accumulate into context. With a fixed output
 * per step, filling contextK takes contextK / outPerTurnK steps; step i reads
 * a context of i * outPerTurnK, so later steps pay cache/input on a larger
 * context. Cumulative cost is therefore convex in context (quadratic when the
 * price line is constant) rather than a straight line.
 */
export function calcSessionCost(model: NormalizedModel, options: CostOptions = {}): SessionCost {
  const targetContextK = Number.isFinite(Number(options.contextK ?? model.defaultContextK ?? 0))
    ? Math.max(0, Number(options.contextK ?? model.defaultContextK ?? 0))
    : 0;
  const hitRatePct = clampHitRate(options.hitRatePct ?? model.avgCacheHitRatePct ?? 98);
  const outPerTurnK = Number.isFinite(Number(options.outPerTurnK))
    ? Math.max(0, Number(options.outPerTurnK))
    : 4;
  const displayCurrency = options.displayCurrency || "USD";
  const fxRate = normalizeFxRate(options.fxRate, DEFAULT_FX_RATE);
  const mode = options.mode || "auto";
  const fromCurrency = model.currency || "USD";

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
    // Explicit span: start + run steps. contextK is derived (post-output end).
    startContextK = requestedStart;
    steps = requestedSteps;
    endContextK = startContextK + steps * outPerTurnK;
  } else if (requestedSteps !== null && requestedSteps > 0) {
    // Steps with a target end context: walk backwards to the implied start.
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
    // Start with a target end context: fill the span with auto steps.
    startContextK = Math.min(requestedStart, targetContextK);
    endContextK = targetContextK;
    steps = (endContextK - startContextK) / outPerTurnK;
  } else {
    // Auto fill from 0 to the target context.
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
  const lineAt = (context: number) => {
    const prices = effectivePrices(model, context, mode, options.timeTierId);
    const hit = toDisplayCurrency(prices.hit, fromCurrency, displayCurrency, fxRate, rates);
    const miss = toDisplayCurrency(prices.miss, fromCurrency, displayCurrency, fxRate, rates);
    const out = toDisplayCurrency(prices.out, fromCurrency, displayCurrency, fxRate, rates);
    return { mixed: h * hit + (1 - h) * miss, out };
  };
  const nInt = Math.floor(steps + 1e-12);
  const frac = Math.max(0, steps - nInt);
  let inputCost = 0;
  let outputCost = 0;
  let contextSumK = 0;

  // Each step reads the context accumulated before it: start + i * outPerTurnK
  // (0 <= i < steps), then emits outPerTurnK output. Effective prices are
  // piecewise constant in context (baseline, catalog tiers, long-context
  // multiplier, then a fixed time tier). Partition the integer steps at those
  // thresholds and sum each segment analytically:
  // sum_{i=a..b} context(i) = count*start + out * (a+b)*count/2.
  const boundaries = new Set<number>([0, nInt]);
  const addBoundary = (value: number) => {
    if (!Number.isFinite(value)) return;
    const clamped = Math.max(0, Math.min(nInt, Math.ceil(value - 1e-9)));
    boundaries.add(clamped);
  };
  for (const tier of model.tiers || []) {
    if (tier.minContextTokens <= 0) continue;
    addBoundary((tier.minContextTokens / 1000 - startContextK) / outPerTurnK);
  }
  if (model.multiplier?.enabled) {
    // Multiplier applies strictly above the threshold: first step with context > thresholdK.
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    const raw = (thresholdK - startContextK) / outPerTurnK;
    if (Number.isFinite(raw)) {
      const boundary = Math.max(0, Math.min(nInt, Math.floor(raw + 1e-9) + 1));
      boundaries.add(boundary);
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
    inputCost += (frac * context / 1000) * line.mixed;
    outputCost += (frac * outPerTurnK / 1000) * line.out;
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

/** Cumulative session cost curve: y = cost of the span from startContextK to context x. */
export function sampleSessionCurve(
  model: NormalizedModel,
  options: CostOptions = {},
  sampleCount = 64,
): Array<{ x: number; y: number }> {
  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : 1000;
  const points = new Map<string, { x: number; y: number }>();
  const add = (x: number) => {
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

export function tierBoundaryRows(model: NormalizedModel, options: CostOptions = {}): TierBoundaryRow[] {
  const rows: TierBoundaryRow[] = [];
  const mode = options.mode || "auto";
  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : null;
  const seen = new Set<string>();

  const push = (contextK: number, label: string) => {
    if (!Number.isFinite(contextK) || contextK < 0) return;
    const key = contextK.toFixed(6) + "|" + label;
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

  push(0, "Baseline (0)");
  if (mode === "multiplier" || (mode === "auto" && !model.tiers.length && model.multiplier.enabled)) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    push(Math.max(0, thresholdK - 0.001), "Just below step");
    push(thresholdK, "At threshold (not multiplied)");
    push(thresholdK + 0.001, "Above step (multiplied)");
  } else {
    for (const tier of resolveTierLines(model)) {
      push(tier.minContextTokens / 1000, ">= " + formatTokens(tier.minContextTokens));
    }
  }
  if (maxContextK !== null && maxContextK > 0) push(maxContextK, "Max context");
  return rows;
}

export function sampleCostCurve(
  model: NormalizedModel,
  options: CostOptions = {},
  sampleCount = 64,
): Array<{ x: number; y: number }> {
  const maxContextK = model.maxContextTokens ? model.maxContextTokens / 1000 : 1000;
  const points = new Map<string, { x: number; y: number }>();
  const add = (x: number) => {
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

export function formatTokens(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return (
      (Number.isInteger(millions) ? millions.toFixed(0) : millions.toFixed(millions < 10 ? 1 : 0)) + "M"
    );
  }
  if (value >= 1000) {
    const thousands = value / 1000;
    return (Number.isInteger(thousands) ? thousands.toFixed(0) : thousands.toFixed(1)) + "K";
  }
  return String(Math.round(value));
}

export function normalizeModelConfig(raw: unknown, options: NormalizeOptions = {}): NormalizeResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { model: null, errors: ["Model config must be a JSON object."], warnings: [] };
  }
  const record = raw as Record<string, unknown>;
  const pricing = asRecord(record.pricing);
  const baseline = asRecord(pricing.baseline);
  const topBaseline = asRecord(record.baseline);
  const sources = [baseline, topBaseline, pricing, record];

  const input = pickPrice(sources, ["input", "inputPrice", "missPrice", "input_price", "prompt"]);
  const output = pickPrice(sources, ["output", "outputPrice", "outPrice", "output_price", "completion"]);
  const cacheRead = pickPrice(sources, ["cacheRead", "cacheReadPrice", "cache_read", "hitPrice", "input_cache_read"]);
  const cacheWrite = pickPrice(sources, ["cacheWrite", "cacheWritePrice", "cache_write", "input_cache_write"]);

  const tiersSource = Array.isArray(pricing.tiers)
    ? pricing.tiers
    : Array.isArray(record.tiers)
      ? record.tiers
      : [];
  const tiers: NormalizedTier[] = [];
  for (let index = 0; index < tiersSource.length; index += 1) {
    const entry = tiersSource[index];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push("Tier " + (index + 1) + " is not an object and was skipped.");
      continue;
    }
    const tierRecord = entry as Record<string, unknown>;
    const line = tierRecord.baseline && typeof tierRecord.baseline === "object"
      ? asRecord(tierRecord.baseline)
      : tierRecord;
    const minContextTokens = firstPrice(
      tierRecord.minContextTokens,
      tierRecord.min_context_tokens,
      tierRecord.thresholdTokens,
      tierRecord.threshold_tokens,
      tierRecord.size,
    );
    if (minContextTokens === null) {
      errors.push("Tier " + (index + 1) + " has no minContextTokens and was skipped.");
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
    : Array.isArray(record.timeTiers)
      ? record.timeTiers
      : [];
  const timeTiers: NormalizedTimeTier[] = [];
  for (let index = 0; index < timeTiersSource.length; index += 1) {
    const entry = timeTiersSource[index];
    if (!isRecord(entry)) {
      errors.push("Time tier " + (index + 1) + " is not an object and was skipped.");
      continue;
    }
    const id = String(entry.id ?? "time-tier-" + (index + 1)).trim() || "time-tier-" + (index + 1);
    const priceSource = isRecord(entry.prices)
      ? entry.prices
      : isRecord(entry.baseline)
        ? entry.baseline
        : entry;
    const windowRecord = isRecord(entry.window) ? entry.window : null;
    const ranges = windowRecord && Array.isArray(windowRecord.ranges)
      ? windowRecord.ranges
          .filter(isRecord)
          .map((range) => ({ start: String(range.start ?? ""), end: String(range.end ?? "") }))
      : [];
    const window: TimeTierWindow | undefined = windowRecord
      ? {
          timezone: String(windowRecord.timezone ?? ""),
          days: Array.isArray(windowRecord.days)
            ? windowRecord.days.filter((day): day is string => typeof day === "string")
            : [],
          ranges,
          excludes: String(windowRecord.excludes ?? ""),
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

  const multiplierSource = asRecord(record.multiplier);
  const attachmentThresholdK = firstPrice(record.longThreshold, record.longThresholdK);
  const thresholdTokens =
    firstPrice(
      multiplierSource.thresholdTokens,
      multiplierSource.threshold_tokens,
      record.longThresholdTokens,
      record.longThresholdK ? Number(record.longThresholdK) * 1000 : null,
      attachmentThresholdK !== null ? attachmentThresholdK * 1000 : null,
    ) ?? 272000;
  const multiplier: ModelMultiplier = {
    enabled: Boolean(
      multiplierSource.enabled ?? record.useLongCtx ?? record.longContextEnabled ?? false,
    ),
    thresholdTokens,
    inputMultiplier: clampMultiplier(
      multiplierSource.inputMultiplier ?? record.longInMul ?? record.inputMultiplier,
      1,
    ),
    outputMultiplier: clampMultiplier(
      multiplierSource.outputMultiplier ?? record.longOutMul ?? record.outputMultiplier,
      1,
    ),
  };

  const capabilities = asRecord(record.capabilities);
  const contextWindow = firstPrice(
    capabilities.contextWindow,
    record.contextWindow,
    pricing.maxContextTokens,
    record.maxContextTokens,
    record.maxContext ? Number(record.maxContext) * 1000 : null,
  );
  const maxContextTokens = firstPrice(
    pricing.maxContextTokens,
    record.maxContextTokens,
    capabilities.contextWindow,
    record.contextWindow,
    record.maxContext ? Number(record.maxContext) * 1000 : null,
  );

  const id = String(record.id ?? record.model ?? record.name ?? options.id ?? "custom-model").trim() || "custom-model";
  const provider = String(record.provider ?? record.providerId ?? options.provider ?? "custom").trim() || "custom";
  const displayName = String(record.displayName ?? record.name ?? id).trim() || id;
  const currency = String(record.currency ?? pricing.currency ?? options.currency ?? "USD").trim().toUpperCase() || "USD";
  const vendor = typeof record.vendor === "string" && record.vendor.trim() ? record.vendor.trim() : null;
  const iconName = typeof record.iconName === "string" && record.iconName.trim() ? record.iconName.trim() : null;

  if (input === null && output === null && cacheRead === null) {
    errors.push("No token prices found. The calculator will start at 0 until you add prices.");
  }
  const defaultCacheHitRaw = record.avgCacheHitRatePct ?? pricing.avgCacheHitRatePct;
  const defaultCacheHitNumber =
    typeof defaultCacheHitRaw === "number" && Number.isFinite(defaultCacheHitRaw)
      ? Math.max(0, Math.min(100, defaultCacheHitRaw))
      : null;

  const model: NormalizedModel = {
    key: provider + "/" + id,
    id,
    provider,
    displayName,
    kind: String(record.kind ?? options.kind ?? "llm"),
    // Keep the v1 normalization exactly: a non-string family or
    // defaultContextK is passed through rather than silently dropped.
    family: (record.family ?? null) as string | null,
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
    defaultContextK: (record.defaultContextK ?? null) as number | null,
    ...(defaultCacheHitNumber !== null ? { avgCacheHitRatePct: defaultCacheHitNumber } : {}),
    custom: options.custom ?? Boolean(record.custom),
    sourceLabel: String(
      record.sourceLabel ?? options.sourceLabel ?? (record.provider ? "Catalog · " + record.provider : "Custom"),
    ),
    ...(vendor ? { vendor } : {}),
    ...(iconName ? { iconName } : {}),
  };

  const warnings: string[] = [];
  if (input === null) warnings.push("Input price is missing; treated as 0 until one is entered.");
  if (output === null) warnings.push("Output price is missing; treated as 0 until one is entered.");
  if (cacheRead === null) warnings.push("Cache-read price is missing; cache hits are priced as uncached input.");
  if (multiplier.enabled && multiplier.thresholdTokens === null) {
    warnings.push("Long-context multiplier has no threshold; it will not apply.");
  }

  return { model, errors, warnings };
}

export function normalizeImport(raw: unknown, options: NormalizeOptions = {}): ImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const candidates: unknown[] = [];
  if (!raw || typeof raw !== "object") {
    return { models: [], errors: ["Imported JSON must be an object."], warnings };
  }
  const record = raw as Record<string, unknown>;
  if (Array.isArray(record.models)) {
    for (const entry of record.models) candidates.push(entry);
  } else if (Array.isArray(raw)) {
    for (const entry of raw) candidates.push(entry);
  } else {
    const looksLikeModel = Boolean(
      record.id ||
        record.name ||
        record.model ||
        record.pricing ||
        record.baseline ||
        record.input !== undefined ||
        record.missPrice !== undefined ||
        record.hitPrice !== undefined ||
        record.outPrice !== undefined,
    );
    if (!looksLikeModel) {
      return { models: [], errors: ["No model fields found in the imported JSON."], warnings };
    }
    candidates.push(raw);
  }

  const models: NormalizedModel[] = [];
  for (const entry of candidates) {
    const normalized = normalizeModelConfig(entry, { ...options, custom: true });
    if (normalized.model) {
      if (models.some((model) => model.key === normalized.model?.key)) {
        warnings.push("Duplicate model " + normalized.model.key + " in import; the last one wins.");
        const index = models.findIndex((model) => model.key === normalized.model?.key);
        models[index] = normalized.model;
      } else {
        models.push(normalized.model);
      }
    }
    errors.push(...normalized.errors);
    warnings.push(...normalized.warnings);
  }

  if (models.length === 0) {
    errors.push("No models found in the imported JSON.");
  }
  return { models, errors, warnings };
}
