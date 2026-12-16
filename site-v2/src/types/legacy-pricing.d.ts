declare module "@oracle-pricing" {
  export function calcModelCost(model: unknown, options?: Record<string, unknown>): unknown;
  export function calcTurnCost(input: Record<string, unknown>): unknown;
  export function effectivePrices(model: unknown, contextK: number, mode?: string): unknown;
  export function normalizeModelConfig(raw: unknown, options?: Record<string, unknown>): unknown;
  export function tierBoundaryRows(model: unknown, options?: Record<string, unknown>): unknown;
  export function sampleCostCurve(model: unknown, options?: Record<string, unknown>, count?: number): unknown;
  export const DEFAULT_FX_RATE: number;
}

declare module "@oracle-data" {
  export function fnv1a32(text: string): number;
  export function shardFor(provider: string, id: string, shardCount?: number): number;
  export function shardName(shard: number): string;
}
