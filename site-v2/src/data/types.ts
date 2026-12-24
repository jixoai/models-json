export interface BaselinePrices {
  input?: number | null;
  output?: number | null;
  cacheRead?: number | null;
  cacheWrite?: number | null;
  reasoning?: number | null;
}

export interface CatalogTier {
  minContextTokens: number;
  baseline?: BaselinePrices;
  source?: string | null;
  input?: number | null;
  output?: number | null;
  cacheRead?: number | null;
  cacheWrite?: number | null;
}

export interface TimeTierWindow {
  timezone?: string | null;
  days?: string[];
  ranges?: Array<{ start: string; end: string }>;
  excludes?: string | null;
}

export interface CatalogTimeTier {
  id: string;
  default?: boolean;
  multiplier?: number;
  prices: BaselinePrices;
  window?: TimeTierWindow | null;
}

export interface CatalogPricing {
  currency?: string | null;
  unit?: string | null;
  baseline: BaselinePrices | null;
  tiers?: CatalogTier[];
  timeTiers?: CatalogTimeTier[];
  source?: string | null;
  sourceUrl?: string | null;
  status?: string | null;
}

export interface CatalogCapabilities {
  modalities?: {
    input?: string[];
    output?: string[];
  };
  contextWindow?: number | null;
  maxOutput?: number | null;
  reasoning?: boolean | null;
  toolCall?: boolean | null;
  structuredOutput?: boolean | null;
  webSearch?: boolean | null;
  systemMessages?: boolean | null;
  midConversationSystemMessages?: boolean | null;
  reasoningModes?: string[];
  reasoningEffort?: {
    values: string[];
    default?: string;
    mandatory?: boolean;
  };
  reasoningBudget?: {
    min?: number;
    max?: number;
  };
  attachment?: boolean | null;
  temperature?: boolean | null;
  openWeights?: boolean | null;
  knowledgeCutoff?: string | null;
  releaseDate?: string | null;
  lastUpdated?: string | null;
  status?: string | null;
}

export interface CatalogModelDetail {
  provider: string;
  id: string;
  displayName: string;
  family: string | null;
  avgCacheHitRatePct?: number | null;
  kind: string;
  subcategories?: string[];
  capabilities: CatalogCapabilities;
  pricing: CatalogPricing | null;
  sources?: string[];
  // Creator-only fields: vendor is the creator id, iconName is the creator
  // mark. Both are independent of provider and are filled by the creator
  // catalog (`dist/creators/catalog.json`), not inferred from the provider.
  vendor?: string | null;
  iconName?: string | null;
}

export interface SearchRowPricing {
  currency?: string | null;
  input?: number | null;
  output?: number | null;
  cacheRead?: number | null;
  cacheWrite?: number | null;
  tierCount?: number | null;
  // Official time-of-day pricing, when published. `peak` is the peak tier's
  // explicit line; `peakMultiplier` is the tier multiplier (2 for DeepSeek);
  // `defaultTimeTier` identifies which tier the baseline line actually is.
  timeTierCount?: number | null;
  defaultTimeTier?: string | null;
  peak?: BaselinePrices | null;
  peakMultiplier?: number | null;
  pricingStatus?: string | null;
}

export interface SearchIndexRow {
  provider: string;
  id: string;
  displayName: string;
  kind: string;
  family: string | null;
  avgCacheHitRatePct?: number | null;
  contextWindow: number | null;
  releaseDate: string | null;
  modalities?: {
    input: string[];
    output: string[];
  } | null;
  capabilities?: string[];
  pricing: SearchRowPricing | null;
  // Creator-only fields, carried on the compact browse/search rows so the
  // overlay and cards can show the creator without a provider lookup.
  vendor?: string | null;
  iconName?: string | null;
}

export interface CatalogProvider {
  id: string;
  name: string;
  api?: string | null;
  doc?: string | null;
  env?: string[];
  npm?: string | null;
}

export interface CatalogSource {
  id: string;
  url?: string | null;
  status?: string | null;
  sha256?: string | null;
  bytes?: number | null;
  license?: string | null;
  licenseUrl?: string | null;
}

export interface CatalogMeta {
  schemaVersion: number;
  catalogSchemaVersion: string;
  generatedFrom: string;
  asOf: string;
  counts: {
    models: number;
    providers: number;
    withBaseline: number;
    withoutBaseline: number;
    withTiers: number;
    liteModels: number;
    liteProviders: number;
    kinds: Record<string, number>;
  };
  selection: {
    policy: string;
    windowMonths: number | null;
    cutoffDate: string | null;
    mainstreamConfig: string;
    mainstreamProviders: string[];
    creators?: number;
    creatorsWithActiveModels?: number;
    creatorModels?: number;
    creatorProviders?: number;
    thirdPartyProviders?: number;
    provenance?: string;
  };
  taxonomy: {
    kinds: Array<{ kind: string; subcategories: string[] }>;
    deferredPolicy: string;
  };
  providers: CatalogProvider[];
  sources: CatalogSource[];
  featured: SearchIndexRow[];
  defaultModel?: { provider: string; id: string } | null;
  release?: {
    updatedAt: string;
    assets: Array<{ name: string; bytes: number }>;
  };
  shards: {
    count: number;
    algorithm: string;
    path: string;
    name: string;
  };
  payloads: Record<string, number>;
}

export interface SearchIndex {
  schemaVersion: number;
  source: string;
  count: number;
  models: SearchIndexRow[];
}

export type SearchNameTuple = [
  provider: string,
  id: string,
  displayName: string,
  kind: string,
  vendor: string | null,
  iconName: string | null,
];

export interface SearchNameIndex {
  schemaVersion: number;
  source: string;
  count: number;
  models: SearchNameTuple[];
}

export interface NameRow {
  provider: string;
  id: string;
  displayName: string;
  kind: string;
  vendor?: string | null;
  iconName?: string | null;
}

export interface DetailShard {
  schemaVersion: number;
  shard: number;
  models: CatalogModelDetail[];
}
