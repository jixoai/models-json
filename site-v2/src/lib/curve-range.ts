// Resample a price curve inside the currently visible x-window. Full-domain
// samples become too sparse when the chart is zoomed in, so each viewport
// recomputes points at the visible range and keeps every tier boundary sharp.

import {
  calcModelCost,
  calcSessionCost,
  type CostOptions,
  type CurveMetric,
  type NormalizedModel,
} from "@/pricing/pricing";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function costAt(
  model: NormalizedModel,
  options: CostOptions,
  metric: CurveMetric,
  contextK: number,
): number {
  if (metric === "session") {
    return calcSessionCost(model, { ...options, steps: undefined, contextK }).totalCost;
  }
  return calcModelCost(model, { ...options, contextK }).metrics.totalCost;
}

export function sampleCurveRange(
  model: NormalizedModel,
  options: CostOptions,
  metric: CurveMetric,
  xMin: number,
  xMax: number,
  sampleCount = 72,
): Array<{ x: number; y: number }> {
  const maxK = model.maxContextTokens ? model.maxContextTokens / 1000 : xMax;
  const domainMax = maxK > 0 ? maxK : 1;
  let from = clamp(Number.isFinite(xMin) ? xMin : 0, 0, domainMax);
  let to = clamp(Number.isFinite(xMax) ? xMax : domainMax, 0, domainMax);
  if (to < from) [from, to] = [to, from];
  if (to - from < 1e-9) {
    const point = costAt(model, options, metric, from);
    return [{ x: from, y: point }];
  }
  const points = new Map<string, { x: number; y: number }>();
  const add = (x: number) => {
    if (!Number.isFinite(x) || x < from - 1e-9 || x > to + 1e-9) return;
    const contextK = clamp(x, 0, domainMax);
    points.set(contextK.toFixed(6), { x: contextK, y: costAt(model, options, metric, contextK) });
  };
  const count = Math.max(8, Math.min(256, Math.floor(sampleCount)));
  for (let index = 0; index <= count; index += 1) {
    add(from + ((to - from) * index) / count);
  }
  for (const tier of model.tiers || []) {
    const thresholdK = tier.minContextTokens / 1000;
    add(thresholdK);
    add(Math.max(0, thresholdK - 0.001));
  }
  if (model.multiplier?.enabled) {
    const thresholdK = model.multiplier.thresholdTokens / 1000;
    add(thresholdK);
    add(Math.max(0, thresholdK - 0.001));
    add(thresholdK + 0.001);
  }
  if (points.size === 0) add(from);
  return Array.from(points.values()).sort((a, b) => a.x - b.x);
}
