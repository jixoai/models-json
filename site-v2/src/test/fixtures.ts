import { vi } from "vitest";
import { shardFor, shardName } from "@/data/catalog";
import type { CatalogMeta, CatalogModelDetail, SearchIndexRow, SearchNameTuple } from "@/data/types";

function searchRow(model: CatalogModelDetail): SearchIndexRow {
  const baseline = model.pricing?.baseline;
  const timeTiers = model.pricing?.timeTiers ?? [];
  const peak = timeTiers.find((tier) => tier.id === "peak") ?? null;
  const defaultTimeTier = timeTiers.find((tier) => tier.default) ?? timeTiers[0] ?? null;
  return {
    provider: model.provider,
    id: model.id,
    displayName: model.displayName,
    kind: model.kind,
    family: model.family,
    contextWindow: model.capabilities.contextWindow ?? null,
    releaseDate: model.capabilities.releaseDate ?? null,
    pricing: baseline
      ? {
          input: baseline.input ?? null,
          output: baseline.output ?? null,
          cacheRead: baseline.cacheRead ?? null,
          cacheWrite: baseline.cacheWrite ?? null,
          tierCount: model.pricing?.tiers?.length ?? 0,
          ...(timeTiers.length > 0
            ? {
                timeTierCount: timeTiers.length,
                defaultTimeTier: defaultTimeTier?.id ?? null,
                peak: peak
                  ? {
                      input: peak.prices.input ?? null,
                      output: peak.prices.output ?? null,
                      cacheRead: peak.prices.cacheRead ?? null,
                      cacheWrite: peak.prices.cacheWrite ?? null,
                    }
                  : null,
                peakMultiplier: peak?.multiplier ?? null,
                pricingStatus: model.pricing?.status ?? null,
              }
            : {}),
        }
      : null,
  };
}

export const testModels: CatalogModelDetail[] = [
  {
    provider: "deepseek",
    id: "deepseek-flash",
    displayName: "DeepSeek V4.1 Flash",
    family: "deepseek-flash",
    kind: "llm",
    subcategories: ["chat", "reasoning"],
    capabilities: {
      contextWindow: 1_048_576,
      maxOutput: 393_216,
      reasoning: true,
      toolCall: true,
      releaseDate: "2026-12-14",
      knowledgeCutoff: "2025-05",
      modalities: { input: ["text", "image"], output: ["text"] },
    },
    pricing: {
      currency: "USD",
      unit: "per_1m_tokens",
      baseline: { input: 0.15, output: 0.6, cacheRead: 0.003 },
      tiers: [],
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
      sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing",
      status: "official-time-tiers",
    },
    sources: ["deepseek-pricing", "models.dev"],
  },
  {
    provider: "minimax",
    id: "MiniMax-M3",
    displayName: "MiniMax-M3",
    family: "minimax-m",
    kind: "llm",
    subcategories: ["chat", "reasoning"],
    capabilities: {
      contextWindow: 1_048_576,
      maxOutput: 524_288,
      reasoning: true,
      releaseDate: "2026-06-01",
      modalities: { input: ["text", "image"], output: ["text"] },
    },
    pricing: {
      currency: "USD",
      unit: "per_1m_tokens",
      baseline: { input: 0.72, output: 2.88, cacheRead: 0.144, cacheWrite: 0.9 },
      tiers: [
        {
          minContextTokens: 512_000,
          baseline: { input: 1.44, output: 5.76, cacheRead: 0.144, cacheWrite: 0.9 },
          source: "models.dev",
        },
      ],
      source: "models.dev",
    },
    sources: ["models.dev"],
  },
  {
    provider: "abacus",
    id: "MiniMaxAI/MiniMax-M3",
    displayName: "MiniMax M3 (Abacus)",
    family: "minimax-m",
    kind: "llm",
    capabilities: {
      contextWindow: 1_000_000,
      releaseDate: "2026-06-02",
      modalities: { input: ["text"], output: ["text"] },
    },
    pricing: {
      currency: "USD",
      unit: "per_1m_tokens",
      baseline: { input: 0.8, output: 3 },
      tiers: [],
      source: "openrouter-models-json",
    },
    sources: ["models.dev", "openrouter-models-json"],
  },
  {
    provider: "example",
    id: "unpriced-model",
    displayName: "Unpriced Model",
    family: null,
    kind: "image",
    capabilities: {
      contextWindow: null,
      releaseDate: "2026-01-01",
    },
    pricing: {
      currency: "USD",
      unit: "per_1m_tokens",
      baseline: null,
      tiers: [],
      source: null,
    },
    sources: [],
  },
];

const bulkRows: SearchIndexRow[] = Array.from({ length: 30 }, (_, index) => ({
  provider: "bulk",
  id: "model-" + String(index + 1).padStart(2, "0"),
  displayName: "Bulk Model " + String(index + 1).padStart(2, "0"),
  kind: "llm",
  family: null,
  contextWindow: 128_000,
  releaseDate: null,
  pricing: { input: 1, output: 2, cacheRead: null, cacheWrite: null, tierCount: 0 },
}));

export const testSearchRows = [...testModels.map(searchRow), ...bulkRows];

export const testSearchNames: SearchNameTuple[] = testSearchRows.map((model) => [
  model.provider,
  model.id,
  model.displayName,
  model.kind,
  model.vendor ?? null,
  model.iconName ?? null,
]);

export const testMeta: CatalogMeta = {
  schemaVersion: 1,
  catalogSchemaVersion: "1",
  generatedFrom: "dist/models.json",
  asOf: "2026-12-16",
  counts: {
    models: testSearchRows.length,
    providers: 5,
    withBaseline: testSearchRows.filter((model) => model.pricing?.input != null).length,
    withoutBaseline: testSearchRows.filter((model) => model.pricing?.input == null).length,
    withTiers: 1,
    liteModels: testSearchRows.length,
    liteProviders: 5,
    kinds: { llm: testSearchRows.length - 1, image: 1 },
  },
  selection: {
    policy: "mainstream-or-recent",
    windowMonths: 12,
    cutoffDate: "2025-12-16",
    mainstreamConfig: "config/mainstream-providers.json",
    mainstreamProviders: ["deepseek", "minimax", "abacus", "example"],
  },
  taxonomy: {
    kinds: [
      { kind: "llm", subcategories: ["chat", "reasoning"] },
      { kind: "image", subcategories: ["t2i"] },
    ],
    deferredPolicy: "test fixture",
  },
  providers: [
    { id: "deepseek", name: "DeepSeek" },
    { id: "minimax", name: "MiniMax" },
    { id: "abacus", name: "Abacus" },
    { id: "example", name: "Example" },
    { id: "bulk", name: "Bulk" },
  ],
  sources: [
    { id: "models.dev", url: "https://models.dev/api.json", status: "available" },
    {
      id: "deepseek-pricing",
      url: "https://api-docs.deepseek.com/quick_start/pricing",
      status: "available",
    },
    { id: "openrouter-models-json", url: "https://example.com/openrouter.json", status: "available" },
  ],
  featured: testSearchRows.slice(0, 3),
  shards: {
    count: 32,
    algorithm: "fnv1a32(provider/id) % count",
    path: "/site-data/models/",
    name: "two lowercase hex digits",
  },
  payloads: {},
};

function json(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

export function installFetchMock() {
  const shards = new Map<number, CatalogModelDetail[]>();
  for (const model of testModels) {
    const shard = shardFor(model.provider, model.id);
    const list = shards.get(shard) || [];
    list.push(model);
    shards.set(shard, list);
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    const path = new URL(url, "http://localhost").pathname;
    if (path === "/site-data/catalog-meta.json") return json(testMeta);
    if (path === "/site-data/search-index.json") {
      return json({ schemaVersion: 1, source: "dist/models.json", count: testSearchRows.length, models: testSearchRows });
    }
    if (path === "/site-data/search-names.json") {
      return json({
        schemaVersion: 1,
        source: "dist/models.json",
        count: testSearchNames.length,
        models: testSearchNames,
      });
    }
    const shardMatch = /^\/site-data\/models\/([0-9a-f]{2})\.json$/.exec(path);
    if (shardMatch) {
      const shard = Number.parseInt(shardMatch[1], 16);
      return json({ schemaVersion: 1, shard, models: shards.get(shard) || [] });
    }
    void shardName;
    return json({ error: "not found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
