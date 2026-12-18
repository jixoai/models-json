// Custom calculator models: localStorage persistence, JSON import/export and
// cfg= share links.
//
// The exported model shape is intentionally the v1 `site/assets/lib/store.mjs`
// contract (`format: "models-json-calculator-model"`, `version: 1`) so files and
// links produced by the vanilla site keep working unchanged.
//
// Precision policy: the v1 kernel computes in IEEE-754 doubles and this port
// preserves that arithmetic exactly (see pricing/pricing.ts). Edit fields parse
// decimal text into finite numbers, tiers store integer token thresholds, and
// editable values are rendered through `editableNumber()` (15 significant
// digits) so binary-float noise never leaks into an exported config. JSON
// round-trips preserve the same doubles; display formatting fixes the visible
// scale.

import type { SearchIndexRow } from "@/data/types";
import {
  DEFAULT_FX_RATE,
  clampMultiplier,
  normalizeFxRate,
  normalizeImport,
  normalizeModelConfig,
  type NormalizedModel,
  type NormalizedTimeTier,
  type PricingMode,
} from "@/pricing/pricing";

export const CUSTOM_STORAGE_KEY = "models-json.calculator.custom.v1";
export const CUSTOM_FORMAT = "models-json-calculator-model";
export const CUSTOM_SET_FORMAT = "models-json-calculator-custom-set";
export const CUSTOM_SCHEMA_VERSION = 1;

/** Catalogs at or above this size are kept in memory for the picker instead
 *  of being copied into localStorage (v1 behavior). */
export const CATALOG_IMPORT_THRESHOLD = 200;

/** Base64url budget for one cfg= value. */
export const MAX_SHARE_CFG_LENGTH = 4096;

/** Budget for the whole share URL, including origin, path and cfg=. */
export const MAX_SHARE_URL_LENGTH = 6000;

export const PRICING_MODES: PricingMode[] = ["auto", "tiers", "multiplier", "base"];

export interface CustomTierExport {
  minContextTokens: number;
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
}

export interface CustomModelExport {
  format: string;
  version: number;
  id: string;
  provider: string;
  displayName: string;
  kind: string;
  family: string | null;
  currency: string;
  sourceLabel: string;
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  tiers: CustomTierExport[];
  timeTiers?: NormalizedTimeTier[];
  multiplier: {
    enabled: boolean;
    thresholdTokens: number;
    inputMultiplier: number;
    outputMultiplier: number;
  };
  contextWindow: number | null;
  maxContextTokens: number | null;
}

export interface CustomSetExport {
  format: string;
  version: number;
  models: CustomModelExport[];
}

export interface StoredCustomModels {
  models: NormalizedModel[];
  error: string | null;
  dropped: number;
}

export interface ImportOutcome {
  kind: "catalog" | "custom" | "invalid";
  entries: Array<Record<string, unknown>>;
  rows: SearchIndexRow[];
  models: NormalizedModel[];
  imported: NormalizedModel[];
  errors: string[];
  warnings: string[];
}

export interface ShareConfigDecode {
  model: NormalizedModel | null;
  error: string | null;
}

export interface ShareUrlState {
  model: string;
  cfg?: string | null;
  contextK: number;
  hitRatePct: number;
  outPerTurnK: number;
  displayCurrency: string;
  fxRate: number;
  mode: PricingMode;
  timeTierId?: string | null;
}

export interface ShareUrlResult {
  url: string;
  length: number;
  withinBudget: boolean;
  error: string | null;
}

function getStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === "undefined" ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function finiteNonNegative(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function customModelToExport(model: NormalizedModel): CustomModelExport {
  return {
    format: CUSTOM_FORMAT,
    version: CUSTOM_SCHEMA_VERSION,
    id: model.id,
    provider: model.provider,
    displayName: model.displayName,
    kind: model.kind || "llm",
    family: model.family ?? null,
    currency: model.currency || "USD",
    sourceLabel: model.sourceLabel || "Custom",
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
      thresholdTokens: model.multiplier?.thresholdTokens ?? 272_000,
      inputMultiplier: model.multiplier?.inputMultiplier ?? 1,
      outputMultiplier: model.multiplier?.outputMultiplier ?? 1,
    },
    contextWindow: model.contextWindow ?? null,
    maxContextTokens: model.maxContextTokens ?? null,
  };
}

export function customSetToExport(models: NormalizedModel[]): CustomSetExport {
  return {
    format: CUSTOM_SET_FORMAT,
    version: CUSTOM_SCHEMA_VERSION,
    models: models.map(customModelToExport),
  };
}

export function normalizeStoredModel(raw: unknown): NormalizedModel | null {
  const normalized = normalizeModelConfig(raw, { custom: true, sourceLabel: "Custom" });
  return normalized.model || null;
}

export function readStoredCustomModels(
  storage: Storage | null = getStorage(),
): StoredCustomModels {
  if (!storage) return { models: [], error: null, dropped: 0 };
  let text: string | null;
  try {
    text = storage.getItem(CUSTOM_STORAGE_KEY);
  } catch {
    return { models: [], error: null, dropped: 0 };
  }
  if (!text) return { models: [], error: null, dropped: 0 };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      models: [],
      error: "Stored custom models are not valid JSON; starting with an empty set.",
      dropped: 0,
    };
  }

  let entries: unknown[] = [];
  if (Array.isArray(parsed)) {
    entries = parsed;
  } else if (isRecord(parsed)) {
    if (parsed.version !== undefined && parsed.version !== CUSTOM_SCHEMA_VERSION) {
      return {
        models: [],
        error:
          "Stored custom models use schema version " +
          String(parsed.version) +
          "; this site reads version " +
          CUSTOM_SCHEMA_VERSION +
          ".",
        dropped: 0,
      };
    }
    if (parsed.format !== undefined && parsed.format !== CUSTOM_SET_FORMAT) {
      return {
        models: [],
        error: "Stored custom models have an unrecognized format; starting with an empty set.",
        dropped: 0,
      };
    }
    if (!Array.isArray(parsed.models)) {
      return {
        models: [],
        error: "Stored custom models have no models array; starting with an empty set.",
        dropped: 0,
      };
    }
    entries = parsed.models;
  } else {
    return {
      models: [],
      error: "Stored custom models are not a JSON object; starting with an empty set.",
      dropped: 0,
    };
  }

  const models: NormalizedModel[] = [];
  let dropped = 0;
  for (const entry of entries) {
    const model = normalizeStoredModel(entry);
    if (!model || models.some((existing) => existing.key === model.key)) {
      dropped += 1;
      continue;
    }
    models.push(model);
  }

  return {
    models,
    error: dropped > 0 ? "Skipped " + dropped + " invalid or duplicate stored custom model(s)." : null,
    dropped,
  };
}

export function loadCustomModels(): NormalizedModel[] {
  return readStoredCustomModels().models;
}

export function saveCustomModels(
  models: NormalizedModel[],
  storage: Storage | null = getStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(customSetToExport(models)));
    return true;
  } catch {
    // Storage can be unavailable (private browsing/quota); in-memory state works.
    return false;
  }
}

export function clearStoredCustomModels(storage: Storage | null = getStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(CUSTOM_STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

export function slugify(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function makeCustomId(
  displayName: string,
  existing: Array<Pick<NormalizedModel, "id">> = [],
): string {
  const base = slugify(displayName) || "custom-model";
  const used = new Set(existing.map((model) => model.id));
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(base + "-" + index)) index += 1;
  return base + "-" + index;
}

export function newCustomModel(
  overrides: Record<string, unknown> = {},
  existing: Array<Pick<NormalizedModel, "id">> = [],
): NormalizedModel {
  const displayName = String(overrides.displayName ?? "New custom model");
  const id = String(overrides.id ?? makeCustomId(displayName, existing));
  const normalized = normalizeModelConfig(
    {
      format: CUSTOM_FORMAT,
      version: CUSTOM_SCHEMA_VERSION,
      provider: "custom",
      displayName,
      currency: "USD",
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
    },
    { custom: true, sourceLabel: "Custom" },
  );
  if (!normalized.model) {
    throw new Error("Could not create a custom model.");
  }
  return normalized.model;
}

export function upsertCustomModel(
  models: NormalizedModel[],
  model: NormalizedModel,
): NormalizedModel[] {
  const next = models.filter((existing) => existing.key !== model.key);
  next.push(model);
  next.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return next;
}

export function removeCustomModel(models: NormalizedModel[], key: string): NormalizedModel[] {
  return models.filter((model) => model.key !== key);
}

function importedRow(raw: Record<string, unknown>): SearchIndexRow | null {
  const id = String(raw.id ?? raw.model ?? raw.name ?? "").trim();
  if (!id) return null;
  const provider = String(raw.provider ?? raw.providerId ?? "imported").trim() || "imported";
  const displayName = String(raw.displayName ?? raw.name ?? id).trim() || id;
  const capabilities = isRecord(raw.capabilities) ? raw.capabilities : {};
  let pricing: SearchIndexRow["pricing"] = null;
  if (isRecord(raw.pricing) && isRecord(raw.pricing.baseline)) {
    pricing = {
      input: finiteNonNegative(raw.pricing.baseline.input),
      output: finiteNonNegative(raw.pricing.baseline.output),
      cacheRead: finiteNonNegative(raw.pricing.baseline.cacheRead),
      cacheWrite: finiteNonNegative(raw.pricing.baseline.cacheWrite),
      tierCount: Array.isArray(raw.pricing.tiers) ? raw.pricing.tiers.length : 0,
    };
  }
  return {
    provider,
    id,
    displayName,
    kind: String(raw.kind ?? "llm"),
    family: typeof raw.family === "string" ? raw.family : null,
    contextWindow:
      finiteNonNegative(capabilities.contextWindow) ?? finiteNonNegative(raw.contextWindow),
    releaseDate:
      typeof capabilities.releaseDate === "string"
        ? capabilities.releaseDate
        : typeof raw.releaseDate === "string"
          ? raw.releaseDate
          : null,
    pricing,
  };
}

function invalidOutcome(existing: NormalizedModel[], errors: string[]): ImportOutcome {
  return {
    kind: "invalid",
    entries: [],
    rows: [],
    models: existing,
    imported: [],
    errors,
    warnings: [],
  };
}

export function importJsonText(text: string, existing: NormalizedModel[] = []): ImportOutcome {
  if (!text.trim()) return invalidOutcome(existing, ["Paste JSON or choose a .json file first."]);

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return invalidOutcome(existing, ["Import failed: " + message]);
  }

  if (!isRecord(parsed) && !Array.isArray(parsed)) {
    return invalidOutcome(existing, ["Imported JSON must be an object or an array."]);
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return invalidOutcome(existing, ["Imported JSON is an empty array."]);
    if (parsed.length > CATALOG_IMPORT_THRESHOLD) {
      return invalidOutcome(existing, [
        "A catalog import must be an object with a models array, not a large array.",
      ]);
    }
    const invalidIndex = parsed.findIndex((entry) => !isRecord(entry));
    if (invalidIndex >= 0) {
      return invalidOutcome(existing, [
        "Entry " + (invalidIndex + 1) + " in the imported array is not an object.",
      ]);
    }
  }

  if (isRecord(parsed) && parsed.models !== undefined && parsed.format !== CUSTOM_SET_FORMAT) {
    if (!Array.isArray(parsed.models)) {
      return invalidOutcome(existing, ['The "models" field must be an array.']);
    }
    if (parsed.models.length === 0) return invalidOutcome(existing, ["The catalog has no models."]);
    const invalidIndex = parsed.models.findIndex((entry) => !isRecord(entry));
    if (invalidIndex >= 0) {
      return invalidOutcome(existing, [
        "Model " + (invalidIndex + 1) + " in the catalog is not an object.",
      ]);
    }
    if (parsed.models.length > CATALOG_IMPORT_THRESHOLD) {
      const entries = parsed.models as Array<Record<string, unknown>>;
      const rows: SearchIndexRow[] = [];
      for (let index = 0; index < entries.length; index += 1) {
        const row = importedRow(entries[index]);
        if (!row) {
          return invalidOutcome(existing, [
            "Model " + (index + 1) + " in the catalog has no id, model or name field.",
          ]);
        }
        rows.push(row);
      }
      return {
        kind: "catalog",
        entries,
        rows,
        models: existing,
        imported: [],
        errors: [],
        warnings: [],
      };
    }
  }

  const result = normalizeImport(parsed, { custom: true, sourceLabel: "Imported" });
  if (result.models.length === 0) {
    return invalidOutcome(
      existing,
      result.errors.length > 0 ? result.errors : ["No models found in the imported JSON."],
    );
  }

  let merged = existing;
  for (const model of result.models) merged = upsertCustomModel(merged, model);
  return {
    kind: "custom",
    entries: [],
    rows: [],
    models: merged,
    imported: result.models,
    errors: result.errors,
    warnings: result.warnings,
  };
}

export function findImportedEntry(
  entries: Array<Record<string, unknown>>,
  provider: string,
  id: string,
): Record<string, unknown> | null {
  for (const entry of entries) {
    const entryId = String(entry.id ?? entry.model ?? entry.name ?? "").trim();
    const entryProvider = String(entry.provider ?? entry.providerId ?? "imported").trim() || "imported";
    if (entryProvider === provider && entryId === id) return entry;
  }
  return null;
}

export function normalizeImportedModel(
  raw: Record<string, unknown>,
  provider?: string,
  sourceLabel?: string,
): NormalizedModel | null {
  return (
    normalizeModelConfig(raw, {
      custom: true,
      provider,
      sourceLabel: sourceLabel ?? "Imported catalog · " + (provider || "imported"),
    }).model || null
  );
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string): string {
  if (!/^[A-Za-z0-9_+/=-]+$/.test(value)) {
    throw new Error("invalid base64url characters");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Encode one model into the cfg= query value (base64url, UTF-8 JSON). */
export function encodeShareConfig(model: NormalizedModel): string {
  return encodeBase64Url(JSON.stringify(customModelToExport(model)));
}

/** Decode and validate a cfg= query value. Never throws. */
export function decodeShareConfig(value: string | null | undefined): ShareConfigDecode {
  if (!value) return { model: null, error: "The shared cfg parameter is empty." };
  if (value.length > MAX_SHARE_CFG_LENGTH) {
    return {
      model: null,
      error:
        "The shared cfg parameter is too long (" +
        value.length +
        " characters; limit " +
        MAX_SHARE_CFG_LENGTH +
        ").",
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Url(value));
  } catch {
    return {
      model: null,
      error: "The shared cfg parameter is not a valid shared configuration.",
    };
  }
  const normalized = normalizeModelConfig(parsed, {
    custom: true,
    sourceLabel: "Shared config",
  });
  if (!normalized.model) {
    return {
      model: null,
      error: "The shared cfg parameter has no usable model fields.",
    };
  }
  return { model: normalized.model, error: null };
}

export function calculatorSearchParams(state: ShareUrlState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.model) params.set("model", state.model);
  if (state.cfg) params.set("cfg", state.cfg);
  params.set("ctx", String(state.contextK));
  params.set("hit", String(state.hitRatePct));
  params.set("out", String(state.outPerTurnK));
  params.set("cur", state.displayCurrency);
  params.set("fx", String(state.fxRate));
  params.set("mode", state.mode);
  if (state.timeTierId) params.set("tt", state.timeTierId);
  return params;
}

export function calculatorHref(state: ShareUrlState): string {
  const query = calculatorSearchParams(state).toString();
  return "/calculator/" + (query ? "?" + query : "");
}

export function buildShareUrl(origin: string, state: ShareUrlState): ShareUrlResult {
  const query = calculatorSearchParams(state).toString();
  const url = origin.replace(/\/+$/, "") + "/calculator/?" + query;
  const length = url.length;
  const withinBudget = length <= MAX_SHARE_URL_LENGTH;
  let error: string | null = null;
  if (state.cfg && state.cfg.length > MAX_SHARE_CFG_LENGTH) {
    error =
      "This configuration needs a " +
      state.cfg.length +
      "-character cfg value; the limit is " +
      MAX_SHARE_CFG_LENGTH +
      ". Export the JSON instead of sharing a URL.";
  } else if (!withinBudget) {
    error =
      "This share URL is " +
      length +
      " characters; the budget is " +
      MAX_SHARE_URL_LENGTH +
      ". Export the JSON instead of sharing a URL.";
  }
  return { url, length, withinBudget: withinBudget && error === null, error };
}

export function parsePricingMode(value: string | null | undefined): PricingMode | null {
  return value && (PRICING_MODES as string[]).includes(value) ? (value as PricingMode) : null;
}

export function numberOrNull(value: string): number | null {
  if (value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function numberOr(value: string, fallback: number): number {
  if (value.trim() === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/** Render an editable number without binary-float noise (v1 threshold style). */
export function editableNumber(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return String(Number(value.toPrecision(15)));
}

export function defaultContextK(model: Pick<NormalizedModel, "maxContextTokens"> | null): number {
  const max = model?.maxContextTokens ? model.maxContextTokens / 1000 : null;
  if (!max || max <= 0) return 200;
  return Math.min(200, max);
}

export function normalizeFxInput(value: string): number {
  return normalizeFxRate(value, DEFAULT_FX_RATE);
}

export function normalizeMultiplierInput(value: string): number {
  return clampMultiplier(value, 1);
}
