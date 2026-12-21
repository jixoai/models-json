import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as oraclePricing from "@oracle-pricing";
import {
  calcModelCost,
  calcSessionCost,
  calcTurnCost,
  clampMultiplier,
  convertCurrency,
  DISPLAY_CURRENCIES,
  effectivePrices,
  formatTokens,
  FX_RATES,
  normalizeFxRate,
  normalizeImport,
  normalizeModelConfig,
  RATES_DATE,
  rateBetween,
  fxPairFor,
  overrideRate,
  resolveTierLines,
  sampleSessionCurve,
  tierBoundaryRows,
  toDisplayCurrency,
  type NormalizedModel,
} from "./pricing";

const catalogPath = [
  resolve(process.cwd(), "../dist/models.json"),
  resolve(process.cwd(), "dist/models.json"),
  resolve(process.cwd(), "../../dist/models.json"),
].find((candidate) => existsSync(candidate));
if (!catalogPath) throw new Error("dist/models.json not found");
const catalog = JSON.parse(readFileSync(catalogPath, "utf8")) as {
  models: Array<Record<string, unknown>>;
};

const oracle = oraclePricing as unknown as {
  calcModelCost: (model: unknown, options?: Record<string, unknown>) => unknown;
  calcTurnCost: (input: Record<string, unknown>) => unknown;
  effectivePrices: (model: unknown, contextK: number, mode?: string) => unknown;
  normalizeModelConfig: (raw: unknown, options?: Record<string, unknown>) => unknown;
  normalizeImport: (raw: unknown, options?: Record<string, unknown>) => unknown;
  tierBoundaryRows: (model: unknown, options?: Record<string, unknown>) => unknown;
  resolveTierLines: (model: unknown) => unknown;
  sampleCostCurve: (model: unknown, options?: Record<string, unknown>, count?: number) => unknown;
  toDisplayCurrency: (value: number, from: string, to: string, fx?: number) => number;
  normalizeFxRate: (value: unknown, fallback?: number) => number;
  clampMultiplier: (value: unknown, fallback?: number) => number;
};

function close(a: number, b: number, digits = 10) {
  expect(a).toBeCloseTo(b, digits);
}

function pickModels(): Array<Record<string, unknown>> {
  const wanted = [
    catalog.models.find((model) => model.provider === "alibaba" && model.id === "qwen3.7-flash"),
    catalog.models.find((model) => model.provider === "302ai" && model.id === "claude-sonnet-4-5-20250929"),
    catalog.models.find((model) => model.provider === "302ai" && model.id === "MiniMax-M1"),
    catalog.models.find((model) => model.pricing && (model.pricing as { baseline?: unknown }).baseline === null),
    catalog.models.find((model) => model.provider === "abacus" && model.id === "MiniMaxAI/MiniMax-M3"),
  ].filter((model): model is Record<string, unknown> => Boolean(model));
  const sampled = catalog.models.filter((_, index) => index % 131 === 0).slice(0, 80);
  return [...wanted, ...sampled];
}

describe("pricing port matches the current site kernel", () => {
  it("matches normalizeModelConfig and calcModelCost on catalog samples", () => {
    for (const raw of pickModels()) {
      const ours = normalizeModelConfig(raw, { custom: false });
      const theirs = oracle.normalizeModelConfig(raw, { custom: false });
      expect(ours).toEqual(theirs);
      const model = ours.model as NormalizedModel;
      expect(model).not.toBeNull();

      const contexts = [0, 1, 31.999, 32, 128, 272, 272.001, model.maxContextTokens ? model.maxContextTokens / 1000 : 1000];
      for (const contextK of contexts) {
        for (const mode of ["auto", "tiers", "multiplier", "base"] as const) {
          const options = {
            contextK,
            hitRatePct: 98,
            outPerTurnK: 4,
            displayCurrency: "USD",
            mode,
          };
          expect(calcModelCost(model, options)).toEqual(oracle.calcModelCost(model, options));
          expect(effectivePrices(model, contextK, mode)).toEqual(
            oracle.effectivePrices(model, contextK, mode),
          );
        }
      }
    }
  });

  it("applies official time-of-day tiers and never silently uses the off-peak line", () => {
    const raw = {
      id: "deepseek-time-tier-test",
      provider: "deepseek",
      displayName: "DeepSeek time tier test",
      pricing: {
        currency: "USD",
        baseline: { input: 0.15, output: 0.6, cacheRead: 0.003 },
        timeTiers: [
          {
            id: "off-peak",
            default: true,
            multiplier: 1,
            prices: { input: 0.15, output: 0.6, cacheRead: 0.003 },
          },
          {
            id: "peak",
            default: false,
            multiplier: 2,
            prices: { input: 0.3, output: 1.2, cacheRead: 0.006 },
            window: {
              timezone: "UTC",
              days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
              ranges: [
                { start: "01:00", end: "04:00" },
                { start: "06:00", end: "10:00" },
              ],
              excludes: "Chinese public holidays",
            },
          },
        ],
        source: "deepseek-official",
        status: "official-time-tiers",
      },
    };
    const model = normalizeModelConfig(raw).model as NormalizedModel;
    expect(model.timeTiers).toHaveLength(2);
    expect(model.timeTiers?.map((tier) => tier.id)).toEqual(["off-peak", "peak"]);

    const options = { contextK: 200, hitRatePct: 98, outPerTurnK: 4, displayCurrency: "USD" };
    const offPeak = calcModelCost(model, options);
    expect(offPeak.prices.appliedTimeTier?.id).toBe("off-peak");
    close(offPeak.money.miss, 0.15);
    close(offPeak.money.out, 0.6);
    close(offPeak.money.hit, 0.003);

    const peak = calcModelCost(model, { ...options, timeTierId: "peak" });
    expect(peak.prices.appliedTimeTier?.id).toBe("peak");
    expect(peak.prices.appliedTimeTier?.window?.timezone).toBe("UTC");
    expect(peak.prices.appliedTimeTier?.window?.excludes).toBe("Chinese public holidays");
    close(peak.money.miss, 0.3);
    close(peak.money.out, 1.2);
    close(peak.money.hit, 0.006);
    close(peak.metrics.totalCost, offPeak.metrics.totalCost * 2);

    const explicitOffPeak = effectivePrices(model, 200, "auto", "off-peak");
    expect(explicitOffPeak.appliedTimeTier?.id).toBe("off-peak");
    const unknownTier = effectivePrices(model, 200, "auto", "not-a-tier");
    expect(unknownTier.appliedTimeTier?.id).toBe("off-peak");
  });

  it("defines time-tier stacking over context tiers (explicit override, multiplier scales)", () => {
    const raw = {
      id: "combo-time-context",
      provider: "test",
      displayName: "Combo",
      input: 1,
      output: 2,
      cacheRead: 0.1,
      maxContextTokens: 1_000_000,
      tiers: [{ minContextTokens: 128_000, input: 3, output: 6 }],
      timeTiers: [
        { id: "off-peak", default: true, multiplier: 1 },
        { id: "peak-scale", multiplier: 2 },
        { id: "peak-explicit", multiplier: 2, prices: { input: 8, output: 16, cacheRead: 0.8 } },
      ],
    };
    const model = normalizeModelConfig(raw, { custom: true }).model as NormalizedModel;

    // Below the context threshold the base line is used; the multiplier-only
    // time tier scales that line, while explicit time prices replace it.
    const base = effectivePrices(model, 10, "auto", "off-peak");
    expect(base.line).toMatchObject({ input: 1, output: 2, cacheRead: 0.1 });
    const scaledBase = effectivePrices(model, 10, "auto", "peak-scale");
    expect(scaledBase.line).toMatchObject({ input: 2, output: 4, cacheRead: 0.2 });
    const explicitBase = effectivePrices(model, 10, "auto", "peak-explicit");
    expect(explicitBase.line).toMatchObject({ input: 8, output: 16, cacheRead: 0.8 });

    // At/above the context threshold the context tier resolves first; a
    // multiplier-only time tier scales the tiered line, and explicit time
    // prices are authoritative for that time window (documented semantic).
    const tiered = effectivePrices(model, 200, "auto", "off-peak");
    expect(tiered.appliedTier?.kind).toBe("catalog-tier");
    expect(tiered.line).toMatchObject({ input: 3, output: 6, cacheRead: 0.1 });
    const scaledTiered = effectivePrices(model, 200, "auto", "peak-scale");
    expect(scaledTiered.line).toMatchObject({ input: 6, output: 12, cacheRead: 0.2 });
    const explicitTiered = effectivePrices(model, 200, "auto", "peak-explicit");
    expect(explicitTiered.line).toMatchObject({ input: 8, output: 16, cacheRead: 0.8 });
    expect(explicitTiered.appliedTimeTier?.id).toBe("peak-explicit");
  });

  it("matches the oracle on randomized models and options", () => {
    let seed = 0x5eed;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let index = 0; index < 250; index += 1) {
      const hasTiers = random() > 0.45;
      const hasMultiplier = random() > 0.55;
      const raw = {
        id: "model-" + index,
        provider: "test",
        displayName: "Model " + index,
        currency: random() > 0.2 ? "USD" : "CNY",
        input: random() > 0.1 ? Number((random() * 10).toFixed(6)) : null,
        output: random() > 0.1 ? Number((random() * 30).toFixed(6)) : null,
        cacheRead: random() > 0.3 ? Number((random() * 2).toFixed(6)) : null,
        cacheWrite: random() > 0.5 ? Number((random() * 3).toFixed(6)) : null,
        maxContextTokens: 1_000_000,
        useLongCtx: hasMultiplier,
        longThreshold: 128 + random() * 200,
        longInMul: 1 + random() * 3,
        longOutMul: 1 + random() * 3,
        tiers: hasTiers
          ? [
              {
                minContextTokens: 32_000,
                input: random() > 0.3 ? Number((random() * 5).toFixed(6)) : null,
                output: random() > 0.3 ? Number((random() * 8).toFixed(6)) : null,
              },
              {
                minContextTokens: 128_000,
                input: random() > 0.5 ? Number((random() * 6).toFixed(6)) : null,
                output: random() > 0.5 ? Number((random() * 9).toFixed(6)) : null,
              },
            ]
          : [],
      };
      const ours = normalizeModelConfig(raw, { custom: true });
      expect(ours).toEqual(oracle.normalizeModelConfig(raw, { custom: true }));
      const model = ours.model as NormalizedModel;

      const options = {
        contextK: random() * 1100,
        hitRatePct: random() * 120 - 10,
        outPerTurnK: random() * 80,
        displayCurrency: random() > 0.5 ? "USD" : "CNY",
        fxRate: random() > 0.15 ? 5 + random() * 5 : 0,
        mode: (["auto", "tiers", "multiplier", "base"] as const)[Math.floor(random() * 4)],
      };
      expect(calcModelCost(model, options)).toEqual(oracle.calcModelCost(model, options));
      expect(tierBoundaryRows(model, options)).toEqual(oracle.tierBoundaryRows(model, options));
    }
  });

  it("keeps the attachment's fixed vectors", () => {
    const deepseek = calcTurnCost({
      hit: 0.02,
      miss: 1,
      out: 4,
      contextK: 1000,
      hitRatePct: 98,
      outPerTurnK: 4,
    });
    close(deepseek.mixedInputPricePer1M, 0.0396);
    close(deepseek.inputCost, 0.0396);
    close(deepseek.outputCost, 0.016);
    close(deepseek.totalCost, 0.0556);

    const peak = calcTurnCost({
      hit: 0.04,
      miss: 2,
      out: 8,
      contextK: 1000,
      hitRatePct: 98,
      outPerTurnK: 4,
    });
    close(peak.totalCost, 0.1112);
    close(calcTurnCost({ hit: 0.02, miss: 1, out: 4, contextK: 0, hitRatePct: 98, outPerTurnK: 4 }).per1mEquivalent, 0.0396);
    close(calcTurnCost({ hit: 0, miss: 1, out: 0, contextK: 10, hitRatePct: -5, outPerTurnK: 0 }).mixedInputPricePer1M, 1);
    close(calcTurnCost({ hit: 0, miss: 1, out: 0, contextK: 10, hitRatePct: 150, outPerTurnK: 0 }).mixedInputPricePer1M, 0);
  });

  it("uses a strict > multiplier boundary and catalog >= tiers", () => {
    const normalized = normalizeModelConfig(
      {
        id: "gpt-luna",
        provider: "paper",
        displayName: "GPT Luna",
        currency: "USD",
        hitPrice: 0.01,
        missPrice: 0.1,
        outPrice: 0.5,
        maxContext: 1000,
        useLongCtx: true,
        longThreshold: 272,
        longInMul: 2,
        longOutMul: 1.5,
      },
      { custom: true },
    ).model as NormalizedModel;
    expect(normalized.multiplier.thresholdTokens).toBe(272_000);
    expect(calcModelCost(normalized, { contextK: 272 }).prices.appliedTier).toBeNull();
    const above = calcModelCost(normalized, { contextK: 272.001 });
    expect(above.prices.appliedTier?.kind).toBe("multiplier");
    close(above.money.hit, 0.02);
    close(above.money.miss, 0.2);
    close(above.money.out, 0.75);
    close(above.metrics.totalCost, 0.272001 * 0.0236 + 0.003);

    const tierRaw = catalog.models.find((model) => model.provider === "alibaba" && model.id === "qwen3.7-flash");
    const tierModel = normalizeModelConfig(tierRaw, { custom: false }).model as NormalizedModel;
    expect(effectivePrices(tierModel, 31.999, "tiers").miss).toBe(0.03);
    expect(effectivePrices(tierModel, 32, "tiers").miss).toBe(0.1);
    expect(effectivePrices(tierModel, 128, "tiers").miss).toBe(0.1);
    expect(effectivePrices(tierModel, 256, "tiers").miss).toBe(0.2);
  });

  it("degrades missing prices with explicit warnings", () => {
    const unpricedRaw = catalog.models.find(
      (model) => model.pricing && (model.pricing as { baseline?: unknown }).baseline === null,
    );
    const unpriced = normalizeModelConfig(unpricedRaw, { custom: false }).model as NormalizedModel;
    const result = calcModelCost(unpriced, { contextK: 10 });
    expect(unpriced.input).toBeNull();
    expect(result.metrics.totalCost).toBe(0);
    expect(result.warnings).toContain("input-missing");
    expect(result.warnings).toContain("output-missing");
    expect(result.warnings).toContain("cache-missing");
  });

  it("handles non-numeric and null boundary inputs like the oracle", () => {
    const cases = [
      {
        id: "non-numeric",
        provider: "test",
        input: "1.5",
        output: null,
        cacheRead: Infinity,
        cacheWrite: NaN,
        tiers: [{ minContextTokens: "32000", input: "3", output: null }],
        multiplier: { enabled: "yes", thresholdTokens: "128000", inputMultiplier: "2", outputMultiplier: 0 },
        maxContext: "1000",
        longThresholdK: "272",
      },
      {
        id: "negative",
        provider: "test",
        input: -1,
        output: 0,
        cacheRead: -0,
        cacheWrite: "nope",
        maxContextTokens: 0,
        multiplier: { enabled: true, thresholdTokens: 0, inputMultiplier: -1, outputMultiplier: 0.5 },
      },
      {
        id: "arrays",
        provider: "test",
        input: [1],
        pricing: { baseline: { input: 2, output: 3 }, tiers: [null, { baseline: { input: 4 } }] },
      },
    ];
    for (const raw of cases) {
      expect(normalizeModelConfig(raw, { custom: true })).toEqual(
        oracle.normalizeModelConfig(raw, { custom: true }),
      );
    }
    expect(normalizeModelConfig(null).model).toBeNull();
    expect(normalizeModelConfig([]).model).toBeNull();
    expect(normalizeModelConfig({ nope: true }).errors.length).toBeGreaterThan(0);
  });

  it("formats token counts and currencies like the site", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(1000)).toBe("1K");
    expect(formatTokens(128_000)).toBe("128K");
    expect(formatTokens(1_000_000)).toBe("1M");
    expect(formatTokens(1_048_576)).toBe("1.0M");
  });
});

describe("custom-model differential against the v1 kernel", () => {
  it("matches v1 on 30,000 randomized custom configs across tiers, multipliers and FX", { timeout: 30_000 }, () => {
    let seed = 0xc0ffee;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const maybePrice = (scale: number) =>
      random() > 0.22 ? Number((random() * scale).toFixed(6)) : null;
    const modes = ["auto", "tiers", "multiplier", "base"] as const;
    const modeCount = 30_000;

    for (let index = 0; index < modeCount; index += 1) {
      const tierCount = Math.floor(random() * 4);
      const tiers = Array.from({ length: tierCount }, () => ({
        minContextTokens: Math.floor(random() * 400_000) + 1,
        input: maybePrice(8),
        output: maybePrice(20),
        cacheRead: maybePrice(4),
        cacheWrite: maybePrice(5),
      }));
      const raw = {
        id: "custom-" + index,
        provider: index % 7 === 0 ? "paper" : "custom",
        displayName: "Custom " + index,
        currency: random() > 0.25 ? "USD" : "CNY",
        family: random() > 0.9 ? 42 : null,
        kind: "llm",
        input: maybePrice(10),
        output: maybePrice(30),
        cacheRead: maybePrice(5),
        cacheWrite: maybePrice(6),
        defaultContextK: random() > 0.85 ? Math.floor(random() * 300) : null,
        contextWindow: index % 5 === 0 ? 1_048_576 : null,
        maxContextTokens: random() > 0.1 ? Math.floor(random() * 2_000_000) : null,
        tiers,
        multiplier: {
          enabled: random() > 0.5,
          thresholdTokens: Math.floor(random() * 500_000),
          inputMultiplier: random() > 0.2 ? 1 + random() * 3 : 0.5,
          outputMultiplier: random() > 0.2 ? 1 + random() * 3 : 0,
        },
      };

      const ours = normalizeModelConfig(raw, { custom: true });
      const theirs = oracle.normalizeModelConfig(raw, { custom: true });
      expect(ours).toEqual(theirs);
      const model = ours.model as NormalizedModel;
      expect(model).not.toBeNull();

      const options = {
        contextK: random() * 1_200,
        hitRatePct: random() * 130 - 15,
        outPerTurnK: random() * 80,
        displayCurrency: random() > 0.5 ? "USD" : "CNY",
        fxRate: random() > 0.1 ? 0.5 + random() * 10 : random() > 0.5 ? 0 : 0.00001,
        mode: modes[Math.floor(random() * modes.length)],
      };
      expect(calcModelCost(model, options)).toEqual(oracle.calcModelCost(model, options));
      expect(effectivePrices(model, options.contextK, options.mode)).toEqual(
        oracle.effectivePrices(model, options.contextK, options.mode),
      );
      expect(resolveTierLines(model)).toEqual(oracle.resolveTierLines(model));

      if (index % 20 === 0) {
        expect(tierBoundaryRows(model, options)).toEqual(oracle.tierBoundaryRows(model, options));
      }
      if (index % 50 === 0) {
        expect(normalizeImport({ models: [raw] }, { custom: true })).toEqual(
          oracle.normalizeImport({ models: [raw] }, { custom: true }),
        );
      }
    }
  });

  it("keeps the v1 clamp and FX floor semantics", () => {
    for (const value of [0.5, 0, -2, 0.0001, "nope"]) {
      expect(clampMultiplier(value)).toBe(oracle.clampMultiplier(value));
      expect(clampMultiplier(value)).toBe(1);
    }
    expect(clampMultiplier(1)).toBe(1);
    expect(clampMultiplier(2.5)).toBe(2.5);
    expect(clampMultiplier(-1, 2)).toBe(1);

    for (const value of [0.00001, 0.0001, 0, -1, "nope", "7.2"]) {
      expect(normalizeFxRate(value)).toBe(oracle.normalizeFxRate(value));
    }
    expect(normalizeFxRate(0)).toBe(7.2);
    expect(normalizeFxRate(0.00001)).toBe(0.0001);
    expect(normalizeFxRate(-1)).toBe(0.0001);

    for (const [value, from, to, fx] of [
      [1, "USD", "CNY", 7.2],
      [7.2, "CNY", "USD", 7.2],
      [1, "USD", "USD", 7.2],
      [1, "USD", "CNY", 0],
      [1, "USD", "CNY", 0.00001],
      [1, "USD", "CNY", -1],
      [1, "EUR", "USD", 7.2],
    ] as const) {
      expect(toDisplayCurrency(value, from, to, fx)).toBe(
        oracle.toDisplayCurrency(value, from, to, fx),
      );
    }
  });

  it("uses integer tier thresholds and stable decimal text", () => {
    const raw = {
      id: "decimal",
      provider: "paper",
      input: 0.1,
      output: 0.2,
      cacheRead: 0.03,
      tiers: [
        { minContextTokens: 128_000.4, input: "0.1" },
        { minContextTokens: 256_000.6, output: 0.2 },
      ],
      multiplier: {
        enabled: true,
        thresholdTokens: 272_000.4,
        inputMultiplier: 2,
        outputMultiplier: 1.5,
      },
    };
    const ours = normalizeModelConfig(raw, { custom: true });
    expect(ours).toEqual(oracle.normalizeModelConfig(raw, { custom: true }));
    const model = ours.model as NormalizedModel;
    for (const tier of model.tiers) {
      expect(Number.isInteger(tier.minContextTokens)).toBe(true);
    }
    expect(model.tiers.map((tier) => tier.minContextTokens)).toEqual([128_000, 256_001]);
    expect(model.multiplier.thresholdTokens).toBe(272_000.4);
    const exported = JSON.parse(JSON.stringify(model));
    const again = normalizeModelConfig(exported, { custom: true }).model as NormalizedModel;
    expect(again.input).toBe(0.1);
    expect(again.output).toBe(0.2);
    expect(again.multiplier.thresholdTokens).toBe(272_000.4);
  });

  it("uses the dated USD-based rate snapshot for cross-currency conversion", () => {
    expect(RATES_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(FX_RATES.USD).toBe(1);
    expect(FX_RATES.CNY).toBeGreaterThan(1);
    expect(FX_RATES.JPY).toBeGreaterThan(100);
    expect(rateBetween("USD", "CNY")).toBeCloseTo(FX_RATES.CNY, 10);
    expect(rateBetween("CNY", "USD")).toBeCloseTo(1 / FX_RATES.CNY, 10);
    expect(rateBetween("EUR", "USD")).toBeCloseTo(1 / FX_RATES.EUR, 10);
    expect(rateBetween("USD", "USD")).toBe(1);
    expect(convertCurrency(100, "USD", "CNY")).toBeCloseTo(100 * FX_RATES.CNY, 10);
    expect(convertCurrency(100, "CNY", "USD")).toBeCloseTo(100 / FX_RATES.CNY, 10);
    expect(convertCurrency(100, "USD", "EUR")).toBeCloseTo(100 * FX_RATES.EUR, 10);
    expect(convertCurrency(100, "USD", "ZZZ")).toBe(100);
    for (const currency of ["USD", "CNY", "TWD", "JPY", "KRW", "EUR", "RUB", "SAR", "AED", "BRL", "GBP", "HKD", "INR", "CAD", "AUD", "SGD", "CHF"]) {
      expect(DISPLAY_CURRENCIES).toContain(currency);
      expect(FX_RATES[currency]).toBeGreaterThan(0);
    }
    expect(DISPLAY_CURRENCIES).toHaveLength(17);

    const model = normalizeModelConfig({
      id: "cny-model",
      provider: "deepseek",
      input: 2,
      output: 8,
      cacheRead: 0.2,
      currency: "CNY",
    }).model as NormalizedModel;
    const snapshot = calcModelCost(model, { contextK: 100, displayCurrency: "USD" });
    const legacy = calcModelCost(model, { contextK: 100, displayCurrency: "USD", fxRate: 7.2 });
    expect(snapshot.money.miss).toBeCloseTo(2 / FX_RATES.CNY, 10);
    expect(legacy.money.miss).toBeCloseTo(2 / 7.2, 10);
    expect(snapshot.money.miss).not.toBeCloseTo(legacy.money.miss, 2);
    const cross = calcModelCost(model, {
      contextK: 100,
      displayCurrency: "EUR",
      rates: { USD: 1, CNY: 8, EUR: 0.5 },
    });
    expect(cross.money.miss).toBeCloseTo((2 / 8) * 0.5, 10);
  });

  it("accumulates output into context and matches direct per-step summation", () => {
    const raw = {
      id: "session-model",
      provider: "paper",
      currency: "CNY",
      input: 1,
      output: 4,
      cacheRead: 0.02,
      tiers: [{ minContextTokens: 128_000, baseline: { input: 2, output: 8, cacheRead: 0.04 } }],
      multiplier: {
        enabled: true,
        thresholdTokens: 256_000,
        inputMultiplier: 1.5,
        outputMultiplier: 1.25,
      },
    };
    const model = normalizeModelConfig(raw, { custom: true }).model as NormalizedModel;
    const options = {
      contextK: 320,
      hitRatePct: 98,
      outPerTurnK: 16,
      displayCurrency: "USD",
      timeTierId: undefined,
    };
    const session = calcSessionCost(model, options);
    expect(session.steps).toBe(20);
    expect(session.startContextK).toBe(0);
    expect(session.endContextK).toBe(320);
    expect(session.averageContextK).toBeCloseTo(152, 10);
    let directInput = 0;
    let directOutput = 0;
    let directTotal = 0;
    for (let step = 1; step <= session.steps; step += 1) {
      const perStep = calcModelCost(model, {
        ...options,
        contextK: (step - 1) * options.outPerTurnK,
      });
      directInput += perStep.metrics.inputCost;
      directOutput += perStep.metrics.outputCost;
      directTotal += perStep.metrics.totalCost;
    }
    expect(session.inputCost).toBeCloseTo(directInput, 10);
    expect(session.outputCost).toBeCloseTo(directOutput, 10);
    expect(session.totalCost).toBeCloseTo(directTotal, 10);
    expect(session.averagePerStep).toBeCloseTo(session.totalCost / 20, 10);
    expect(session.finalStepCost).toBeCloseTo(
      calcModelCost(model, { ...options, contextK: 304 }).metrics.totalCost,
      10,
    );
    expect(session.averageContextK).toBeLessThan(session.endContextK);
    expect(session.averageContextK).toBeGreaterThan(session.startContextK);

    // Convexity: doubling the filled context more than doubles cumulative cost
    // (input accumulates on a growing context), while remaining below 4x due
    // to the linear per-step output term.
    const half = calcSessionCost(model, { ...options, contextK: 160 }).totalCost;
    const full = calcSessionCost(model, { ...options, contextK: 320 }).totalCost;
    expect(full).toBeGreaterThan(2 * half);
    expect(full).toBeLessThan(4 * half);
  });

  it("samples a convex increasing cumulative session curve", () => {
    const model = normalizeModelConfig({
      id: "curve-model",
      provider: "paper",
      input: 1,
      output: 4,
      cacheRead: 0.02,
      maxContextTokens: 1_048_576,
    }).model as NormalizedModel;
    const points = sampleSessionCurve(model, {
      hitRatePct: 90,
      outPerTurnK: 4,
      displayCurrency: "USD",
    });
    expect(points[0]).toEqual({ x: 0, y: 0 });
    const end = points[points.length - 1];
    expect(end.x).toBeCloseTo(1048.576, 6);
    expect(end.y).toBeGreaterThan(0);
    for (let index = 1; index < points.length; index += 1) {
      expect(points[index].x).toBeGreaterThan(points[index - 1].x);
      expect(points[index].y).toBeGreaterThan(points[index - 1].y);
    }
    const slopes: number[] = [];
    for (let index = 1; index < points.length; index += 1) {
      slopes.push((points[index].y - points[index - 1].y) / (points[index].x - points[index - 1].x));
    }
    for (let index = 1; index < slopes.length; index += 1) {
      expect(slopes[index]).toBeGreaterThan(slopes[index - 1]);
    }
    expect(calcSessionCost(model, { contextK: 0, outPerTurnK: 4 }).totalCost).toBe(0);
    expect(calcSessionCost(model, { contextK: 100, outPerTurnK: 0 }).steps).toBe(0);
  });

  it("reconciles explicit start context and steps against the screenshot totals", () => {
    const model = normalizeModelConfig({
      id: "deepseek-flash",
      provider: "deepseek",
      currency: "CNY",
      input: 1,
      output: 4,
      cacheRead: 0.02,
      maxContextTokens: 1_048_576,
      timeTiers: [
        { id: "off-peak", default: true, multiplier: 1, prices: { input: 1, output: 4, cacheRead: 0.02 } },
        { id: "peak", default: false, multiplier: 2, prices: { input: 2, output: 8, cacheRead: 0.04 } },
      ],
    }, { custom: false }).model as NormalizedModel;
    const steps = 229;
    const outPerTurnK = 559_238 / 1000 / steps;
    const hitRatePct = (100_324_608 / (100_324_608 + 898_627)) * 100;
    const startContextK = (100_324_608 + 898_627) / 1000 / steps - (outPerTurnK * (steps - 1)) / 2;
    const session = calcSessionCost(model, {
      startContextK,
      steps,
      hitRatePct,
      outPerTurnK,
      displayCurrency: "CNY",
    });
    expect(session.totalCost).toBeCloseTo(5.14207116, 10);
    expect(session.inputCost).toBeCloseTo(2.90511916, 10);
    expect(session.outputCost).toBeCloseTo(2.236952, 10);
    expect(session.averageContextK).toBeCloseTo(442.022860262, 8);
    expect(session.endContextK).toBeCloseTo(722.86290393, 8);
    // Peak doubles the bill; explicit start/steps wins over the target context.
    const peak = calcSessionCost(model, {
      startContextK,
      steps,
      hitRatePct,
      outPerTurnK,
      displayCurrency: "CNY",
      timeTierId: "peak",
      contextK: 100,
    });
    expect(peak.totalCost).toBeCloseTo(10.28414232, 10);
    // Steps-only with a target end context walks back to the implied start.
    const implied = calcSessionCost(model, {
      contextK: 722.86290393,
      steps,
      hitRatePct,
      outPerTurnK,
      displayCurrency: "CNY",
    });
    expect(implied.startContextK).toBeCloseTo(startContextK, 8);
    expect(implied.totalCost).toBeCloseTo(session.totalCost, 8);
  });

  it("uses the model's avgCacheHitRatePct by default and honors explicit overrides", () => {
    const model = normalizeModelConfig({
      id: "cache-default",
      provider: "paper",
      input: 10,
      output: 20,
      cacheRead: 2,
      avgCacheHitRatePct: 75,
    }).model as NormalizedModel;
    expect(model.avgCacheHitRatePct).toBe(75);
    const byDefault = calcModelCost(model, { contextK: 100, outPerTurnK: 0 });
    expect(byDefault.hitRatePct).toBe(75);
    expect(byDefault.metrics.mixedInputPricePer1M).toBeCloseTo(0.75 * 2 + 0.25 * 10, 10);
    const explicit = calcModelCost(model, { contextK: 100, hitRatePct: 40, outPerTurnK: 0 });
    expect(explicit.hitRatePct).toBe(40);
    expect(explicit.metrics.mixedInputPricePer1M).toBeCloseTo(0.4 * 2 + 0.6 * 10, 10);
    const noMeta = normalizeModelConfig({ id: "no-cache-meta", provider: "paper", input: 1, output: 4 }).model as NormalizedModel;
    expect(noMeta.avgCacheHitRatePct).toBeUndefined();
    expect(calcModelCost(noMeta, { contextK: 10, outPerTurnK: 0 }).hitRatePct).toBe(98);
    // Out-of-range metadata is clamped on normalize.
    const clamped = normalizeModelConfig({
      id: "clamped-cache",
      provider: "paper",
      input: 1,
      output: 4,
      avgCacheHitRatePct: 140,
    }).model as NormalizedModel;
    expect(clamped.avgCacheHitRatePct).toBe(100);
  });

  it("overrides a single FX pair without mutating the snapshot", () => {
    const cny = overrideRate(FX_RATES, "USD", "CNY", 7.2);
    expect(FX_RATES.CNY).not.toBe(7.2);
    expect(rateBetween("USD", "CNY", cny)).toBeCloseTo(7.2, 10);
    expect(rateBetween("CNY", "USD", cny)).toBeCloseTo(1 / 7.2, 10);
    expect(cny.EUR).toBe(FX_RATES.EUR);
    const eur = overrideRate(FX_RATES, "CNY", "EUR", 8);
    expect(rateBetween("CNY", "EUR", eur)).toBeCloseTo(8, 10);
    expect(eur.USD).toBe(1);
    expect(fxPairFor("CNY", "USD")).toEqual({ from: "CNY", to: "USD" });
    expect(fxPairFor("CNY", "CNY")).toEqual({ from: "USD", to: "CNY" });
    expect(fxPairFor("USD", "USD")).toEqual({ from: "USD", to: "CNY" });
  });
});
