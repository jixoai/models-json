import { beforeEach, describe, expect, it } from "vitest";
import * as oraclePricing from "@oracle-pricing";
import * as oracleStore from "@oracle-store";
import { calcModelCost, normalizeImport, normalizeModelConfig } from "@/pricing/pricing";
import {
  CATALOG_IMPORT_THRESHOLD,
  CUSTOM_SET_FORMAT,
  CUSTOM_STORAGE_KEY,
  MAX_SHARE_CFG_LENGTH,
  MAX_SHARE_URL_LENGTH,
  buildShareUrl,
  calculatorHref,
  calculatorSearchParams,
  calculatorSyncParams,
  clearStoredCustomModels,
  customModelToExport,
  customSetToExport,
  decodeShareConfig,
  defaultCalculatorModelKey,
  editableNumber,
  encodeShareConfig,
  findImportedEntry,
  importJsonText,
  loadCustomModels,
  makeCustomId,
  newCustomModel,
  normalizeFxInput,
  normalizeImportedModel,
  normalizeMultiplierInput,
  numberOr,
  numberOrNull,
  parsePricingMode,
  readStoredCustomModels,
  removeCustomModel,
  saveCustomModels,
  slugify,
  upsertCustomModel,
  type ShareUrlState,
} from "./storage";

const oracle = oraclePricing as unknown as {
  calcModelCost: (model: unknown, options?: Record<string, unknown>) => unknown;
  normalizeModelConfig: (raw: unknown, options?: Record<string, unknown>) => unknown;
  normalizeImport: (raw: unknown, options?: Record<string, unknown>) => unknown;
};

const oracleStoreApi = oracleStore as unknown as {
  customModelToExport: (model: unknown) => unknown;
  customSetToExport: (models: unknown[]) => unknown;
  loadCustomModels: () => unknown[];
  saveCustomModels: (models: unknown[]) => void;
  slugify: (value: unknown) => string;
  makeCustomId: (displayName: string, existing?: unknown[]) => string;
  newCustomModel: (overrides?: Record<string, unknown>, existing?: unknown[]) => unknown;
  importCustomModels: (
    raw: unknown,
    existing?: unknown[],
  ) => { models: unknown[]; imported: unknown[]; errors: string[]; warnings: string[] };
};

function makeModel(overrides: Record<string, unknown> = {}) {
  return newCustomModel(
    {
      id: "test-model",
      displayName: "Test model",
      input: 0.1,
      output: 0.4,
      cacheRead: 0.01,
      cacheWrite: 0.02,
      ...overrides,
    },
    [],
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("v1 export contract", () => {
  it("keeps the exact v1 single-model and custom-set export shape", () => {
    const model = makeModel({
      displayName: "价格模型 · 测试",
      currency: "CNY",
      tiers: [
        { minContextTokens: 32_000, input: 0.2 },
        { minContextTokens: 128_000, output: 0.8 },
      ],
      multiplier: {
        enabled: true,
        thresholdTokens: 272_000.4,
        inputMultiplier: 2,
        outputMultiplier: 1.5,
      },
      maxContextTokens: 1_000_000,
    });
    expect(customModelToExport(model)).toEqual(oracleStoreApi.customModelToExport(model));
    expect(customSetToExport([model, makeModel({ id: "second", displayName: "Second" })])).toEqual(
      oracleStoreApi.customSetToExport([model, makeModel({ id: "second", displayName: "Second" })]),
    );
    expect(customModelToExport(model).format).toBe("models-json-calculator-model");
    expect(customModelToExport(model).version).toBe(1);
  });

  it("keeps v1 id helpers and new-model defaults", () => {
    for (const value of ["My Model!", "  A/B  ", "模型", "", null]) {
      expect(slugify(value)).toBe(oracleStoreApi.slugify(value));
    }
    expect(makeCustomId("My Model", [])).toBe("my-model");
    expect(makeCustomId("My Model", [{ id: "my-model" }])).toBe("my-model-2");
    expect(makeCustomId("My Model", [{ id: "my-model" }, { id: "my-model-2" }])).toBe("my-model-3");
    expect(makeCustomId("模型", [])).toBe(oracleStoreApi.makeCustomId("模型", []));

    const ours = newCustomModel({ displayName: "Defaults" }, []);
    const theirs = oracleStoreApi.newCustomModel({ displayName: "Defaults" }, []) as ReturnType<
      typeof makeModel
    >;
    expect(ours).toEqual(theirs);
    expect(ours.multiplier).toEqual({
      enabled: true,
      thresholdTokens: 272_000,
      inputMultiplier: 2,
      outputMultiplier: 1.5,
    });
    expect(ours.maxContextTokens).toBe(1_000_000);
  });

  it("preserves defaultContextK only when present without changing the ordinary export shape", () => {
    const plain = makeModel({ id: "plain", displayName: "Plain" });
    expect(customModelToExport(plain)).toEqual(oracleStoreApi.customModelToExport(plain));

    const contextual = makeModel({ id: "ctx", displayName: "Ctx", defaultContextK: 128 });
    const exported = customModelToExport(contextual);
    expect(exported.defaultContextK).toBe(128);
    const roundTripped = normalizeModelConfig(exported, { custom: true }).model;
    expect(roundTripped?.defaultContextK).toBe(128);
  });

  it("upserts and removes models like v1", () => {
    const first = makeModel({ id: "a", displayName: "A" });
    const second = makeModel({ id: "b", displayName: "B" });
    let models = upsertCustomModel([], first);
    models = upsertCustomModel(models, second);
    expect(models.map((model) => model.id)).toEqual(["a", "b"]);
    models = upsertCustomModel(models, makeModel({ id: "a", displayName: "A2" }));
    expect(models.map((model) => model.id)).toEqual(["a", "b"]);
    expect(models[0].displayName).toBe("A2");
    expect(removeCustomModel(models, "custom/a").map((model) => model.id)).toEqual(["b"]);
  });
});

describe("localStorage persistence", () => {
  it("writes a versioned envelope under the v1 key and loads it back", () => {
    const a = makeModel({ id: "a", displayName: "A" });
    const b = makeModel({ id: "b", displayName: "B", currency: "CNY" });
    expect(saveCustomModels([a, b])).toBe(true);

    const raw = JSON.parse(localStorage.getItem(CUSTOM_STORAGE_KEY) as string);
    expect(raw.format).toBe(CUSTOM_SET_FORMAT);
    expect(raw.version).toBe(1);
    expect(raw.models).toHaveLength(2);
    expect(loadCustomModels()).toEqual([a, b]);
    expect(readStoredCustomModels()).toEqual({ models: [a, b], error: null, dropped: 0 });
    expect(oracleStoreApi.loadCustomModels()).toEqual([a, b]);
  });

  it("accepts a v1-written payload and a legacy raw array", () => {
    const model = makeModel({ id: "legacy", displayName: "Legacy" });
    oracleStoreApi.saveCustomModels([model]);
    expect(loadCustomModels()).toEqual([model]);

    localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify([customModelToExport(model)]));
    expect(loadCustomModels()).toEqual([model]);
  });

  it("falls back safely on corrupt JSON", () => {
    localStorage.setItem(CUSTOM_STORAGE_KEY, "{not json");
    const result = readStoredCustomModels();
    expect(result.models).toEqual([]);
    expect(result.error).toMatch(/not valid JSON/);
  });

  it("rejects unsupported versions and unknown formats", () => {
    localStorage.setItem(
      CUSTOM_STORAGE_KEY,
      JSON.stringify({ format: CUSTOM_SET_FORMAT, version: 99, models: [customModelToExport(makeModel())] }),
    );
    let result = readStoredCustomModels();
    expect(result.models).toEqual([]);
    expect(result.error).toMatch(/schema version 99/);

    localStorage.setItem(
      CUSTOM_STORAGE_KEY,
      JSON.stringify({ format: "something-else", version: 1, models: [] }),
    );
    result = readStoredCustomModels();
    expect(result.models).toEqual([]);
    expect(result.error).toMatch(/unrecognized format/);

    localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify({ version: 1 }));
    result = readStoredCustomModels();
    expect(result.models).toEqual([]);
    expect(result.error).toMatch(/no models array/);
  });

  it("drops invalid and duplicate entries without losing good ones", () => {
    const good = customModelToExport(makeModel({ id: "good", displayName: "Good" }));
    localStorage.setItem(
      CUSTOM_STORAGE_KEY,
      JSON.stringify({ format: CUSTOM_SET_FORMAT, version: 1, models: [good, null, good, 3] }),
    );
    const result = readStoredCustomModels();
    expect(result.models).toHaveLength(1);
    expect(result.models[0].key).toBe("custom/good");
    expect(result.dropped).toBe(3);
    expect(result.error).toMatch(/Skipped 3/);
  });

  it("survives unavailable or failing storage", () => {
    expect(readStoredCustomModels(null).models).toEqual([]);
    expect(saveCustomModels([makeModel()], null)).toBe(false);

    const failing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    expect(readStoredCustomModels(failing).models).toEqual([]);
    expect(saveCustomModels([makeModel()], failing)).toBe(false);
    expect(() => clearStoredCustomModels(failing)).not.toThrow();
  });
});

describe("import and export round-trip", () => {
  it("round-trips a single model and a custom set exactly", () => {
    const model = makeModel({
      id: "round-trip",
      displayName: "往返模型 · Round Trip",
      currency: "CNY",
      tiers: [
        { minContextTokens: 32_000, input: 0.2, output: null, cacheRead: null, cacheWrite: null },
        { minContextTokens: 256_000, input: null, output: 1.6, cacheRead: 0.1, cacheWrite: null },
      ],
      multiplier: {
        enabled: true,
        thresholdTokens: 272_000.4,
        inputMultiplier: 2,
        outputMultiplier: 1.5,
      },
    });

    const single = importJsonText(JSON.stringify(customModelToExport(model)));
    expect(single.kind).toBe("custom");
    expect(single.imported).toEqual([model]);
    expect(single.models).toEqual([model]);

    const set = importJsonText(JSON.stringify(customSetToExport([model])));
    expect(set.kind).toBe("custom");
    expect(set.models).toEqual([model]);

    const again = customSetToExport(set.models);
    expect(JSON.stringify(again)).toBe(JSON.stringify(customSetToExport([model])));
    expect(normalizeModelConfig(customModelToExport(model), { custom: true }).model).toEqual(model);
  });

  it("normalizes imports exactly like the v1 store", () => {
    const payload = customModelToExport(
      makeModel({
        displayName: "Imported · 导入",
        tiers: [{ minContextTokens: 64_000, input: 0.5 }],
        multiplier: { enabled: true, thresholdTokens: 128_000, inputMultiplier: 2, outputMultiplier: 2 },
      }),
    );
    const ours = importJsonText(JSON.stringify(payload), []);
    const theirs = oracleStoreApi.importCustomModels(JSON.parse(JSON.stringify(payload)), []);
    expect(ours.imported).toEqual(theirs.imported);
    expect(ours.errors).toEqual(theirs.errors);
    expect(ours.warnings).toEqual(theirs.warnings);
  });

  it("imports a large catalog into session rows instead of localStorage", () => {
    const entries = Array.from({ length: CATALOG_IMPORT_THRESHOLD + 1 }, (_, index) => ({
      provider: "demo",
      id: "imported-" + index,
      displayName: "Imported " + index,
      kind: "llm",
      capabilities: { contextWindow: 128_000 },
      pricing: { baseline: { input: 1, output: 2 }, tiers: [] },
    }));
    const existing = [makeModel({ id: "existing", displayName: "Existing" })];
    const outcome = importJsonText(JSON.stringify({ models: entries }), existing);
    expect(outcome.kind).toBe("catalog");
    expect(outcome.entries).toHaveLength(CATALOG_IMPORT_THRESHOLD + 1);
    expect(outcome.rows).toHaveLength(CATALOG_IMPORT_THRESHOLD + 1);
    expect(outcome.models).toBe(existing);
    expect(outcome.rows[0]).toMatchObject({
      provider: "demo",
      id: "imported-0",
      displayName: "Imported 0",
      contextWindow: 128_000,
      pricing: { input: 1, output: 2, cacheRead: null, cacheWrite: null, tierCount: 0 },
    });

    const raw = findImportedEntry(outcome.entries, "demo", "imported-1");
    expect(raw).not.toBeNull();
    const model = normalizeImportedModel(raw as Record<string, unknown>, "demo");
    expect(model?.key).toBe("demo/imported-1");
    expect(model?.input).toBe(1);
  });

  it("rejects malformed imports with explicit errors", () => {
    const cases: Array<[unknown, RegExp]> = [
      [null, /object or an array/],
      [42, /object or an array/],
      ["nope", /object or an array/],
      [[], /empty array/],
      [[null], /is not an object/],
      [{ models: {} }, /models.*must be an array/],
      [{ models: [] }, /catalog has no models/],
      [{ models: [null] }, /Model 1 in the catalog is not an object/],
      [
        { models: Array.from({ length: CATALOG_IMPORT_THRESHOLD + 1 }, () => ({ nope: true })) },
        /no usable models/,
      ],
      [{ nope: true }, /No model fields found/],
    ];
    for (const [value, pattern] of cases) {
      const outcome = importJsonText(JSON.stringify(value));
      expect(outcome.kind).toBe("invalid");
      expect(outcome.errors.join(" ")).toMatch(pattern);
      expect(outcome.models).toEqual([]);
    }

    expect(importJsonText("").kind).toBe("invalid");
    expect(importJsonText("{broken").errors[0]).toMatch(/Import failed:/);
  });

  it("skips bad rows in large catalogs and accepts large top-level arrays like v1", () => {
    const valid = Array.from({ length: 201 }, (_, index) => ({
      provider: "demo",
      id: "ok-" + index,
      displayName: "Ok " + index,
      pricing: { baseline: { input: 1, output: 2 }, tiers: [] },
    }));
    const withBadRows = [null, valid[0], { nope: true }, ...valid.slice(1)];
    const catalog = importJsonText(JSON.stringify({ models: withBadRows }), []);
    expect(catalog.kind).toBe("catalog");
    expect(catalog.rows).toHaveLength(201);
    expect(catalog.entries).toHaveLength(201);
    expect(catalog.entries[0]).toMatchObject({ id: "ok-0" });
    expect(catalog.warnings.join(" ")).toMatch(/Skipped 2 invalid catalog row/);
    expect(findImportedEntry(catalog.entries, "demo", "ok-0")).toMatchObject({ id: "ok-0" });

    const arrayCatalog = importJsonText(JSON.stringify(valid), []);
    expect(arrayCatalog.kind).toBe("catalog");
    expect(arrayCatalog.rows).toHaveLength(201);
    expect(arrayCatalog.rows[0]).toMatchObject({ provider: "demo", id: "ok-0" });
  });

  it("imports a small catalog as a custom set like v1", () => {
    const outcome = importJsonText(
      JSON.stringify({
        models: [
          { id: "one", provider: "demo", displayName: "One", input: 1, output: 2 },
          { id: "two", provider: "demo", displayName: "Two", input: 3, output: 4 },
        ],
      }),
    );
    expect(outcome.kind).toBe("custom");
    expect(outcome.models.map((model) => model.id)).toEqual(["one", "two"]);
    expect(outcome.imported).toHaveLength(2);
  });

  it("re-imports a large custom-set export as custom models, not a session catalog", () => {
    const models = Array.from({ length: CATALOG_IMPORT_THRESHOLD + 1 }, (_, index) =>
      makeModel({ id: "set-" + index, displayName: "Set " + index }),
    );
    const outcome = importJsonText(JSON.stringify(customSetToExport(models)), []);
    expect(outcome.kind).toBe("custom");
    expect(outcome.models).toHaveLength(CATALOG_IMPORT_THRESHOLD + 1);
    expect(outcome.imported).toHaveLength(CATALOG_IMPORT_THRESHOLD + 1);
  });
});

describe("cfg= share links", () => {
  it("encodes exactly like the v1 base64url format and decodes back", () => {
    const model = makeModel({
      id: "share-me",
      displayName: "共享模型 · Share Me",
      tiers: [{ minContextTokens: 32_000, input: 0.2 }],
    });
    const cfg = encodeShareConfig(model);
    expect(cfg).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cfg).toBe(Buffer.from(JSON.stringify(customModelToExport(model))).toString("base64url"));

    const decoded = decodeShareConfig(cfg);
    expect(decoded.error).toBeNull();
    expect(decoded.model).toEqual(model);
  });

  it("decodes a cfg value produced by the v1 exporter", () => {
    const model = makeModel({ id: "v1-link", displayName: "V1 link" });
    const v1Cfg = Buffer.from(
      JSON.stringify(oracleStoreApi.customModelToExport(model)),
    ).toString("base64url");
    expect(decodeShareConfig(v1Cfg).model).toEqual(model);
  });

  it("falls back with an error for empty, oversized and malformed values", () => {
    expect(decodeShareConfig(null).error).toMatch(/empty/);
    expect(decodeShareConfig("").error).toMatch(/empty/);
    expect(decodeShareConfig("A".repeat(MAX_SHARE_CFG_LENGTH + 1)).error).toMatch(/too long/);
    expect(decodeShareConfig("not base64!").error).toMatch(/not a valid/);
    expect(decodeShareConfig(Buffer.from("{broken").toString("base64url")).error).toMatch(/not a valid/);
    expect(decodeShareConfig(Buffer.from("null").toString("base64url")).error).toMatch(/no usable model fields/);
    expect(
      decodeShareConfig(Buffer.from([0xff, 0xfe, 0xfd]).toString("base64url")).error,
    ).toMatch(/not a valid/);
    expect(decodeShareConfig("====").error).toMatch(/not a valid/);
  });

  it("builds a complete calculator URL within the length budget", () => {
    const model = makeModel({ id: "share-url", displayName: "Share URL" });
    const state: ShareUrlState = {
      model: "custom:" + model.id,
      cfg: encodeShareConfig(model),
      contextK: 200,
      hitRatePct: 98,
      outPerTurnK: 4,
      displayCurrency: "CNY",
      fxRate: 7.2,
      mode: "auto",
    };
    expect(calculatorHref(state)).toMatch(/^\/calculator\/\?/);
    const params = calculatorSearchParams(state);
    expect(params.get("model")).toBe("custom:share-url");
    expect(params.get("cfg")).toBe(state.cfg);
    expect(params.get("ctx")).toBe("200");
    expect(params.get("hit")).toBe("98");
    expect(params.get("out")).toBe("4");
    expect(params.get("cur")).toBe("CNY");
    expect(params.get("fx")).toBeNull();
    expect(params.get("mode")).toBe("auto");

    const result = buildShareUrl("https://models.jixoai.com", state);
    expect(result.withinBudget).toBe(true);
    expect(result.error).toBeNull();
    expect(result.url.startsWith("https://models.jixoai.com/calculator/?")).toBe(true);
    expect(result.length).toBeLessThanOrEqual(MAX_SHARE_URL_LENGTH);

    const tooMuchCfg = buildShareUrl("https://models.jixoai.com", {
      ...state,
      cfg: "A".repeat(MAX_SHARE_CFG_LENGTH + 1),
    });
    expect(tooMuchCfg.withinBudget).toBe(false);
    expect(tooMuchCfg.error).toMatch(/cfg value/);

    const longOrigin = "https://" + "a".repeat(MAX_SHARE_URL_LENGTH) + ".example";
    const tooLong = buildShareUrl(longOrigin, state);
    expect(tooLong.withinBudget).toBe(false);
    expect(tooLong.error).toMatch(/budget is/);
  });

  it("round-trips the selected time-of-day tier in share params and sync URLs", () => {
    const state: ShareUrlState = {
      model: "deepseek/deepseek-flash",
      cfg: null,
      contextK: 200,
      hitRatePct: 98,
      outPerTurnK: 4,
      displayCurrency: "USD",
      fxRate: 7.2,
      mode: "auto",
      timeTierId: "peak",
    };
    expect(calculatorSearchParams(state).get("tt")).toBe("peak");
    expect(calculatorHref(state)).toContain("tt=peak");
    expect(buildShareUrl("https://models.jixoai.com", state).url).toContain("tt=peak");
    expect(calculatorSyncParams(state, "https://models.jixoai.com")?.get("tt")).toBe("peak");
  });

  it("round-trips comparison models and the steps/M output unit in share params", () => {
    const state: ShareUrlState = {
      model: "deepseek/deepseek-flash",
      cfg: null,
      contextK: 200,
      hitRatePct: 98.4,
      outPerTurnK: 4,
      outUnit: "steps",
      compare: ["minimax/MiniMax-M3", "abacus/MiniMaxAI/MiniMax-M3"],
      displayCurrency: "USD",
      fxRate: 7.2,
      mode: "auto",
    };
    const params = calculatorSearchParams(state);
    expect(params.get("unit")).toBe("steps");
    expect(params.getAll("cmp")).toEqual(["minimax/MiniMax-M3", "abacus/MiniMaxAI/MiniMax-M3"]);
    expect(params.get("hit")).toBe("98.4");
    const sync = calculatorSyncParams(state, "https://models.jixoai.com");
    expect(sync?.get("unit")).toBe("steps");
    expect(sync?.getAll("cmp")).toEqual(["minimax/MiniMax-M3", "abacus/MiniMaxAI/MiniMax-M3"]);
    expect(calculatorSyncParams({ ...state, outUnit: "k", compare: [] }, "https://models.jixoai.com")?.get("unit")).toBeNull();
  });

  it("round-trips start context, run steps and a local FX override in share params", () => {
    const state: ShareUrlState = {
      model: "deepseek/deepseek-flash",
      cfg: null,
      contextK: 722.862904,
      hitRatePct: 99.112232,
      outPerTurnK: 2.442087,
      startContextK: 163.624904,
      steps: 229,
      displayCurrency: "USD",
      fx: 0.15,
      mode: "auto",
    };
    const params = calculatorSearchParams(state);
    expect(params.get("start")).toBe("163.624904");
    expect(params.get("steps")).toBe("229");
    expect(params.get("fx")).toBe("0.15");
    expect(params.get("ctx")).toBe("722.862904");
    expect(calculatorHref(state)).toContain("steps=229");
    expect(buildShareUrl("https://models.jixoai.com", state).url).toContain("fx=0.15");
    const bare = calculatorSearchParams({ ...state, startContextK: 0, steps: 0, fx: undefined });
    expect(bare.get("start")).toBeNull();
    expect(bare.get("steps")).toBeNull();
    expect(bare.get("fx")).toBeNull();
  });

  it("drops cfg when the internal sync URL would exceed its budgets", () => {
    const model = makeModel({ id: "sync-model", displayName: "Sync model" });
    const cfg = encodeShareConfig(model);
    const state: ShareUrlState = {
      model: "custom:" + model.id,
      cfg,
      contextK: 200,
      hitRatePct: 98,
      outPerTurnK: 4,
      displayCurrency: "USD",
      fxRate: 7.2,
      mode: "auto",
    };
    const normal = calculatorSyncParams(state, "https://models.jixoai.com");
    expect(normal?.get("cfg")).toBe(cfg);

    const oversizedCfg = calculatorSyncParams(
      { ...state, cfg: "A".repeat(MAX_SHARE_CFG_LENGTH + 1) },
      "https://models.jixoai.com",
    );
    expect(oversizedCfg?.get("cfg")).toBeNull();

    // cfg alone is under 4096 chars, but origin + path + query exceed 6000.
    const longOrigin = "https://" + "a".repeat(4900) + ".example";
    const budgeted = calculatorSyncParams({ ...state, cfg: "B".repeat(1200) }, longOrigin);
    expect(budgeted).not.toBeNull();
    expect(budgeted?.get("cfg")).toBeNull();
    expect(budgeted?.get("model")).toBe("custom:sync-model");

    const impossibleOrigin = "https://" + "a".repeat(MAX_SHARE_URL_LENGTH) + ".example";
    expect(calculatorSyncParams({ ...state, cfg: null }, impossibleOrigin)).toBeNull();
  });

  it("parses pricing modes and clamps input helpers like v1", () => {
    expect(parsePricingMode("auto")).toBe("auto");
    expect(parsePricingMode("tiers")).toBe("tiers");
    expect(parsePricingMode("nope")).toBeNull();
    expect(parsePricingMode(null)).toBeNull();

    expect(numberOrNull("")).toBeNull();
    expect(numberOrNull("0")).toBe(0);
    expect(numberOrNull("1.5")).toBe(1.5);
    expect(numberOrNull("-1")).toBeNull();
    expect(numberOrNull("abc")).toBeNull();
    expect(numberOr("", 272)).toBe(272);
    expect(numberOr("0", 272)).toBe(0);

    expect(normalizeFxInput("0")).toBe(7.2);
    expect(normalizeFxInput("0.00001")).toBe(0.0001);
    expect(normalizeFxInput("nope")).toBe(7.2);
    expect(normalizeMultiplierInput("0.5")).toBe(1);
    expect(normalizeMultiplierInput("2.5")).toBe(2.5);

    expect(editableNumber(0.30000000000000004)).toBe("0.3");
    expect(editableNumber(272_000.4 / 1000)).toBe("272.0004");
    expect(editableNumber(null)).toBe("");
    expect(editableNumber(Number.NaN)).toBe("");
  });
});

describe("precision and formula integration", () => {
  it("keeps computed prices and tiers stable through an export/import cycle", () => {
    const model = makeModel({
      id: "precision",
      input: 0.1,
      output: 0.2,
      cacheRead: 0.03,
      tiers: [{ minContextTokens: 128_000, input: 0.4, output: 0.8 }],
    });
    const before = calcModelCost(model, { contextK: 200, hitRatePct: 98, outPerTurnK: 4 });
    const roundTripped = importJsonText(JSON.stringify(customModelToExport(model))).imported[0];
    const after = calcModelCost(roundTripped, { contextK: 200, hitRatePct: 98, outPerTurnK: 4 });
    expect(after).toEqual(before);
    expect(roundTripped.tiers[0].minContextTokens).toBe(128_000);
    expect(Number.isInteger(roundTripped.tiers[0].minContextTokens)).toBe(true);
    expect(editableNumber(roundTripped.input)).toBe("0.1");
  });

  it("matches the v1 normalizeImport result for catalog-shaped input", () => {
    const raw = {
      models: [
        {
          provider: "demo",
          id: "catalog-model",
          displayName: "Catalog model",
          pricing: {
            currency: "USD",
            baseline: { input: 0.5, output: 1.5, cacheRead: 0.05 },
            tiers: [{ minContextTokens: 200_000, baseline: { input: 1, output: 3 } }],
          },
        },
      ],
    };
    expect(normalizeImport(raw, { custom: true })).toEqual(
      oracle.normalizeImport(raw, { custom: true }),
    );
  });
});

describe("comparator default model", () => {
  it("prefers DeepSeek Flash even when another model is featured first", () => {
    expect(
      defaultCalculatorModelKey([
        { provider: "mistral", id: "mistral-5-flash" },
        { provider: "deepseek", id: "deepseek-flash" },
        { provider: "minimax", id: "MiniMax-M3" },
      ]),
    ).toBe("deepseek/deepseek-flash");
    expect(
      defaultCalculatorModelKey([
        { provider: "mistral", id: "mistral-5-flash" },
        { provider: "deepseek", id: "deepseek-reasoner" },
      ]),
    ).toBe("deepseek/deepseek-reasoner");
    expect(defaultCalculatorModelKey([{ provider: "mistral", id: "mistral-5-flash" }])).toBe(
      "mistral/mistral-5-flash",
    );
    expect(defaultCalculatorModelKey([])).toBe("");
    expect(defaultCalculatorModelKey(undefined)).toBe("");
  });
});

describe("avgCacheHitRatePct contract", () => {
  it("keeps the optional average cache hit rate through export, import and cfg round-trips", () => {
    const model = makeModel({
      id: "cache-roundtrip",
      displayName: "Cache roundtrip",
      avgCacheHitRatePct: 72.5,
    });
    expect(customModelToExport(model).avgCacheHitRatePct).toBe(72.5);
    const decoded = decodeShareConfig(encodeShareConfig(model));
    expect(decoded.model?.avgCacheHitRatePct).toBe(72.5);
    const imported = importJsonText(JSON.stringify(customModelToExport(model))).imported[0];
    expect(imported.avgCacheHitRatePct).toBe(72.5);
    const plain = makeModel({ id: "without-cache-meta", displayName: "No meta" });
    expect(Object.prototype.hasOwnProperty.call(customModelToExport(plain), "avgCacheHitRatePct")).toBe(false);
  });
});
