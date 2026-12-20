declare module "@oracle-pricing" {
  export function calcModelCost(model: unknown, options?: Record<string, unknown>): unknown;
  export function calcTurnCost(input: Record<string, unknown>): unknown;
  export function effectivePrices(model: unknown, contextK: number, mode?: string): unknown;
  export function normalizeModelConfig(raw: unknown, options?: Record<string, unknown>): unknown;
  export function normalizeImport(raw: unknown, options?: Record<string, unknown>): unknown;
  export function tierBoundaryRows(model: unknown, options?: Record<string, unknown>): unknown;
  export function resolveTierLines(model: unknown): unknown;
  export function sampleCostCurve(model: unknown, options?: Record<string, unknown>, count?: number): unknown;
  export function calcSessionCost(model: unknown, options?: Record<string, unknown>): unknown;
  export function overrideRate(rates: Record<string, number>, fromCurrency: string, toCurrency: string, rate: number): Record<string, number>;
  export function fxPairFor(sourceCurrency: string, displayCurrency: string): { from: string; to: string };
  export function sampleSessionCurve(model: unknown, options?: Record<string, unknown>, count?: number): unknown;
  export function toDisplayCurrency(value: number, from: string, to: string, fx?: number): number;
  export function normalizeFxRate(value: unknown, fallback?: number): number;
  export function clampMultiplier(value: unknown, fallback?: number): number;
  export const DEFAULT_FX_RATE: number;
  export const FX_RATES: Record<string, number>;
}

declare module "@oracle-store" {
  export function customModelToExport(model: unknown): unknown;
  export function customSetToExport(models: unknown[]): unknown;
  export function loadCustomModels(): unknown[];
  export function saveCustomModels(models: unknown[]): void;
  export function slugify(value: unknown): string;
  export function makeCustomId(displayName: string, existing?: unknown[]): string;
  export function newCustomModel(overrides?: Record<string, unknown>, existing?: unknown[]): unknown;
  export function upsertCustomModel(models: unknown[], model: unknown): unknown[];
  export function removeCustomModel(models: unknown[], key: string): unknown[];
  export function importCustomModels(raw: unknown, existing?: unknown[]): unknown;
  export const CUSTOM_STORAGE_KEY: string;
  export const CUSTOM_FORMAT: string;
}

declare module "@oracle-data" {
  export function fnv1a32(text: string): number;
  export function shardFor(provider: string, id: string, shardCount?: number): number;
  export function shardName(shard: number): string;
}
