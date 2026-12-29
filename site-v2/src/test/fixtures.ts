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
    ...(typeof model.avgCacheHitRatePct === "number"
      ? { avgCacheHitRatePct: model.avgCacheHitRatePct }
      : {}),
    releaseDate: model.capabilities.releaseDate ?? null,
    modalities: {
      input: model.capabilities.modalities?.input ?? ["text"],
      output: model.capabilities.modalities?.output ?? ["text"],
    },
    capabilities: [
      "reasoning",
      "toolCall",
      "structuredOutput",
      "webSearch",
      "systemMessages",
      "midConversationSystemMessages",
      "attachment",
      "temperature",
      "openWeights",
    ].filter((key) => model.capabilities[key as keyof typeof model.capabilities] === true),
    ...(model.vendor !== undefined ? { vendor: model.vendor ?? null } : {}),
    ...(model.iconName !== undefined ? { iconName: model.iconName ?? null } : {}),
    pricing: baseline
      ? {
          currency: model.pricing?.currency ?? "USD",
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
    avgCacheHitRatePct: 99,
    kind: "llm",
    subcategories: ["chat", "reasoning"],
    capabilities: {
      contextWindow: 1_048_576,
      maxOutput: 393_216,
      reasoning: true,
      toolCall: true,
      structuredOutput: true,
      webSearch: true,
      systemMessages: true,
      midConversationSystemMessages: true,
      reasoningModes: ["toggle", "effort"],
      reasoningEffort: { values: ["low", "high", "max"], default: "max", mandatory: true },
      releaseDate: "2026-12-14",
      knowledgeCutoff: "2025-05",
      modalities: { input: ["text", "image"], output: ["text"] },
    },
    pricing: {
      currency: "CNY",
      unit: "per_1m_tokens",
      baseline: { input: 1, output: 4, cacheRead: 0.02 },
      tiers: [],
      timeTiers: [
        {
          id: "off-peak",
          default: true,
          multiplier: 1,
          prices: { input: 1, output: 4, cacheRead: 0.02 },
        },
        {
          id: "peak",
          default: false,
          multiplier: 2,
          prices: { input: 2, output: 8, cacheRead: 0.04 },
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
      sourceUrl: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing",
      status: "official-time-tiers",
    },
    vendor: "deepseek",
    iconName: "deepseek",
    sources: ["deepseek-pricing", "models.dev"],
  },
  {
    provider: "minimax",
    id: "MiniMax-M3",
    displayName: "MiniMax-M3",
    family: "minimax-m",
    avgCacheHitRatePct: 80,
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
    vendor: "minimax",
    iconName: "minimax",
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
    vendor: "minimax",
    iconName: "minimax",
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
    vendor: "example",
    iconName: null,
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
  modalities: { input: ["text"], output: ["text"] },
  capabilities: [],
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
      url: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing",
      status: "available",
    },
    { id: "openrouter-models-json", url: "https://example.com/openrouter.json", status: "available" },
  ],
  featured: testSearchRows.slice(0, 3),
  defaultModel: { provider: "deepseek", id: "deepseek-flash" },
  release: {
    updatedAt: "2026-12-19T00:08:02+08:00",
    assets: [
      { name: "models.json", bytes: 607888 },
      { name: "models.lite.json", bytes: 114198 },
      { name: "models.csv", bytes: 146429 },
      { name: "models.lite.csv", bytes: 26331 },
    ],
  },
  shards: {
    count: 32,
    algorithm: "fnv1a32(provider/id) % count",
    path: "/site-data/models/",
    name: "two lowercase hex digits",
  },
  payloads: {},
};

const ICON_SIZES_FIXTURE = [32, 48, 64, 96, 128, 192, 256, 512];
const ICON_INDEX_FIXTURE = {
  schemaVersion: 1,
  sourceVersion: "@lobehub/icons-static-svg@1.107.0",
  sourceUrl: "https://github.com/lobehub/lobe-icons",
  generatedAt: "2026-12-18",
  license: "/icons/LICENSE-lobe-icons",
  notice: "/icons/NOTICE",
  trademarkNotice:
    "Brand icons from LobeHub Icons (MIT). All marks are trademarks of their owners, used nominatively; no endorsement is claimed.",
  sizes: ICON_SIZES_FIXTURE,
  formats: ["svg", "png", "webp", "avif", "avif-q60"],
  packs: [
    {
      id: "svg",
      format: "svg",
      iconCount: 3,
      entries: 6,
      fileName: "models-json-icons-svg.zip",
      file: "/icons/packs/models-json-icons-svg.zip",
      bytes: 512,
      sha256: "c".repeat(64),
      background: "transparent",
    },
    {
      id: "webp",
      format: "webp",
      size: 512,
      iconCount: 3,
      entries: 6,
      fileName: "models-json-icons-webp.zip",
      file: "/icons/packs/models-json-icons-webp.zip",
      bytes: 1024,
      sha256: "d".repeat(64),
      background: "transparent",
    },
  ],
  icons: [
    { iconName: "deepseek", displayName: "DeepSeek", vendorIds: ["deepseek"], kind: "brand", ink: "color", license: "MIT", sourceHash: "e93b1cf3", manifest: "/icons/deepseek/manifest.json" },
    { iconName: "minimax", displayName: "MiniMax", vendorIds: ["minimax"], kind: "brand", ink: "color", license: "MIT", sourceHash: "11aa22bb", manifest: "/icons/minimax/manifest.json" },
    { iconName: "openai", displayName: "OpenAI", vendorIds: ["openai"], kind: "brand", ink: "mono", license: "MIT", sourceHash: "33cc44dd", manifest: "/icons/openai/manifest.json" },
  ],
};

function iconDetailFixture(iconName: string): Record<string, unknown> | null {
  const entry = ICON_INDEX_FIXTURE.icons.find((icon) => icon.iconName === iconName);
  if (!entry) return null;
  const hash = entry.sourceHash;
  const variants: Array<Record<string, unknown>> = [
    {
      format: "svg",
      path: "/icons/" + iconName + "/" + hash + "/vector.svg",
      stablePath: "/icons/" + iconName + "/vector.svg",
      bytes: 200,
      sha256: "a".repeat(64),
    },
  ];
  for (const format of ["png", "webp", "avif", "avif-q60"]) {
    for (const size of ICON_SIZES_FIXTURE) {
      const ext = format === "avif-q60" ? "avif" : format;
      const file =
        format === "avif-q60" ? size + "-q60.avif" : size + "." + ext;
      variants.push({
        format,
        size,
        path: "/icons/" + iconName + "/" + hash + "/" + file,
        stablePath: "/icons/" + iconName + "/" + file,
        bytes: 100,
        sha256: "b".repeat(64),
      });
    }
  }
  return {
    schemaVersion: 1,
    iconName,
    displayName: entry.displayName,
    vendorIds: entry.vendorIds,
    kind: entry.kind,
    ink: entry.ink,
    viewBox: "0 0 24 24",
    sourceHash: hash,
    sourceSha256: hash + "0".repeat(56),
    attribution: {
      license: "MIT",
      copyright: "Copyright (c) 2023 LobeHub",
      source: "https://github.com/lobehub/lobe-icons",
      sourceUrl: "@lobehub/icons-static-svg@1.107.0/icons/" + iconName + ".svg",
      notice: "/icons/LICENSE-lobe-icons",
      trademark: entry.displayName + " is a trademark of its owner; used nominatively.",
      trademarkNotice: ICON_INDEX_FIXTURE.trademarkNotice,
    },
    variants,
  };
}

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
    if (path === "/icons/manifest.json") return json(ICON_INDEX_FIXTURE);
    const iconMatch = /^\/icons\/([a-z0-9-]+)\/manifest\.json$/.exec(path);
    if (iconMatch) {
      const detail = iconDetailFixture(iconMatch[1]);
      if (detail) return json(detail);
    }
    if (
      path === "/icons/LICENSE-lobe-icons" ||
      path === "/icons/NOTICE" ||
      /^\/icons\/[a-z0-9-]+\/(vector\.svg|512\.png)$/.test(path)
    ) {
      const mime = path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".png") ? "image/png" : "text/plain";
      const body = path.endsWith(".svg")
        ? new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"></svg>")
        : new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      return {
        ok: true,
        status: 200,
        blob: async () => new Blob([body], { type: mime }),
        text: async () => new TextDecoder().decode(body),
      };
    }
    void shardName;
    return json({ error: "not found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
