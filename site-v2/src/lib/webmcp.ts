// Read-only WebMCP tools for the static site.
//
// The current WebMCP imperative API lives on document.modelContext (not
// navigator), registration returns a Promise, and cleanup is done by aborting
// the registration AbortSignal. Browsers without the API skip registration so
// the site behaves normally. All tools are read-only and use the same-origin
// data endpoints already shipped with the site.

import { loadMeta, loadModel, loadSearchIndex } from "@/data/catalog";
import {
  calcModelCost,
  calcSessionCost,
  normalizeModelConfig,
  type NormalizedModel,
} from "@/pricing/pricing";

type ModelContextLike = {
  registerTool?: (
    tool: Record<string, unknown>,
    options?: { signal?: AbortSignal },
  ) => Promise<unknown> | unknown;
};

interface WebMcpModelRow {
  provider: string;
  id: string;
  displayName: string;
  kind: string;
  vendor?: string | null;
  iconName?: string | null;
  avgCacheHitRatePct?: number | null;
  pricing?: {
    currency?: string | null;
    input?: number | null;
    output?: number | null;
    cacheRead?: number | null;
    timeTierCount?: number | null;
  } | null;
}

function modelContext(): ModelContextLike | null {
  if (typeof document === "undefined") return null;
  const candidate =
    ((document as unknown as { modelContext?: ModelContextLike }).modelContext ??
      (typeof navigator !== "undefined"
        ? (navigator as unknown as { modelContext?: ModelContextLike }).modelContext
        : undefined)) || null;
  return candidate && typeof candidate.registerTool === "function" ? candidate : null;
}

function normalizeText(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

function filterRows(rows: WebMcpModelRow[], query: string, limit: number): WebMcpModelRow[] {
  const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
  const matched = rows.filter((row) => {
    if (tokens.length === 0) return true;
    const haystack = normalizeText(
      [row.displayName, row.id, row.provider, row.vendor, row.kind].filter(Boolean).join(" "),
    );
    return tokens.every((token) => haystack.includes(token));
  });
  matched.sort((a, b) => a.displayName.localeCompare(b.displayName, "en", { sensitivity: "base" }));
  return matched.slice(0, Math.max(1, Math.min(80, limit)));
}

function summarizeRow(row: WebMcpModelRow) {
  return {
    provider: row.provider,
    id: row.id,
    displayName: row.displayName,
    kind: row.kind,
    vendor: row.vendor ?? null,
    iconName: row.iconName ?? null,
    avgCacheHitRatePct: row.avgCacheHitRatePct ?? null,
    currency: row.pricing?.currency ?? null,
    input: row.pricing?.input ?? null,
    output: row.pricing?.output ?? null,
    cacheRead: row.pricing?.cacheRead ?? null,
  };
}

function normalizeDetail(raw: Record<string, unknown>): NormalizedModel | null {
  return normalizeModelConfig(raw, { custom: false }).model;
}

function costPayload(model: NormalizedModel, args: Record<string, unknown>) {
  const contextK = Number.isFinite(Number(args.contextK)) ? Math.max(0, Number(args.contextK)) : 200;
  const outPerTurnK = Number.isFinite(Number(args.outPerTurnK)) ? Math.max(0, Number(args.outPerTurnK)) : 4;
  const requestedHit = Number.isFinite(Number(args.hitRatePct)) ? Number(args.hitRatePct) : undefined;
  const timeTierId = typeof args.timeTierId === "string" && args.timeTierId ? args.timeTierId : undefined;
  const options = {
    contextK,
    outPerTurnK,
    timeTierId,
    ...(requestedHit !== undefined ? { hitRatePct: requestedHit } : {}),
  };
  const step = calcModelCost(model, options);
  const session = calcSessionCost(model, options);
  return {
    model: model.provider + "/" + model.id,
    displayName: model.displayName,
    currency: step.displayCurrency,
    hitRatePct: step.hitRatePct,
    contextK,
    outPerTurnK,
    perStepCost: step.metrics.totalCost,
    sessionTotalCost: session.totalCost,
    sessionSteps: session.steps,
    startContextK: session.startContextK,
    endContextK: session.endContextK,
  };
}

export function buildWebMcpTools() {
  return [
    {
      name: "search_models",
      annotations: { readOnlyHint: true },
      description:
        "Search the public AI model catalog by name, provider or kind. Read-only.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Model name, provider or kind to search." },
          limit: { type: "integer", minimum: 1, maximum: 50, description: "Maximum rows (default 10)." },
        },
      },
      execute: async (args: Record<string, unknown>) => {
        const rows = (await loadSearchIndex()).models as unknown as WebMcpModelRow[];
        const query = typeof args.query === "string" ? args.query : "";
        const limit = Number.isFinite(Number(args.limit)) ? Number(args.limit) : 10;
        const results = filterRows(rows, query, limit).map(summarizeRow);
        return { query, total: results.length, results };
      },
    },
    {
      name: "get_model_detail",
      annotations: { readOnlyHint: true },
      description:
        "Return capabilities and normalized pricing for a specific model by provider and id. Read-only.",
      inputSchema: {
        type: "object",
        properties: {
          provider: { type: "string", description: "Creator provider id, e.g. deepseek." },
          id: { type: "string", description: "Model id, e.g. deepseek-flash." },
        },
        required: ["provider", "id"],
      },
      execute: async (args: Record<string, unknown>) => {
        const provider = String(args.provider ?? "");
        const id = String(args.id ?? "");
        const model = await loadModel(provider, id);
        if (!model) return { error: "model_not_found", provider, id };
        return { model };
      },
    },
    {
      name: "compare_model_cost",
      annotations: { readOnlyHint: true },
      description:
        "Estimate per-step and cumulative session cost for one model at a context size using published prices and the model's default cache hit estimate. Read-only.",
      inputSchema: {
        type: "object",
        properties: {
          provider: { type: "string" },
          id: { type: "string" },
          contextK: { type: "number", description: "Target context in thousands of tokens (default 200)." },
          outPerTurnK: { type: "number", description: "Output tokens per step in thousands (default 4)." },
          hitRatePct: { type: "number", description: "Optional cache hit rate override (0-100)." },
          timeTierId: { type: "string", description: "Optional time-of-day tier id, e.g. peak or off-peak." },
        },
        required: ["provider", "id"],
      },
      execute: async (args: Record<string, unknown>) => {
        const provider = String(args.provider ?? "");
        const id = String(args.id ?? "");
        const detail = await loadModel(provider, id);
        if (!detail) return { error: "model_not_found", provider, id };
        const normalized = normalizeDetail(detail as unknown as Record<string, unknown>);
        if (!normalized) return { error: "model_not_normalizable", provider, id };
        return costPayload(normalized, args);
      },
    },
    {
      name: "get_catalog_info",
      annotations: { readOnlyHint: true },
      description:
        "Return catalog snapshot metadata: counts, providers, sources, release info and featured models. Read-only.",
      inputSchema: {
        type: "object",
        properties: {
          includeFeatured: { type: "boolean", description: "Include compact featured model rows (default true)." },
        },
      },
      execute: async (args: Record<string, unknown>) => {
        const meta = await loadMeta();
        const includeFeatured = args.includeFeatured !== false;
        return {
          asOf: meta.asOf,
          counts: meta.counts,
          selection: meta.selection,
          sources: meta.sources,
          release: meta.release ?? null,
          ...(includeFeatured
            ? {
                featured: (meta.featured as unknown as WebMcpModelRow[]).map(summarizeRow),
              }
            : {}),
        };
      },
    },
  ];
}

export function registerWebMcpTools(): () => void {
  const context = modelContext();
  if (!context?.registerTool) return () => {};
  const controller = new AbortController();
  let disposed = false;
  for (const tool of buildWebMcpTools()) {
    try {
      const result = context.registerTool(tool, { signal: controller.signal });
      if (result && typeof (result as Promise<unknown>).catch === "function") {
        (result as Promise<unknown>).catch(() => {});
      }
    } catch {
      // Registration is best-effort progressive enhancement.
    }
  }
  return () => {
    if (disposed) return;
    disposed = true;
    controller.abort();
  };
}
