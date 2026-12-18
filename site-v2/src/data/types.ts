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

export interface CatalogPricing {
  currency?: string | null;
  unit?: string | null;
  baseline: BaselinePrices | null;
  tiers?: CatalogTier[];
  source?: string | null;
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
  kind: string;
  subcategories?: string[];
  capabilities: CatalogCapabilities;
  pricing: CatalogPricing | null;
  sources?: string[];
  // Reserved for the vendor/icon overlay added by a later slice.
  vendor?: string | null;
  iconName?: string | null;
}

export interface SearchRowPricing {
  input?: number | null;
  output?: number | null;
  cacheRead?: number | null;
  cacheWrite?: number | null;
  tierCount?: number | null;
}

export interface SearchIndexRow {
  provider: string;
  id: string;
  displayName: string;
  kind: string;
  family: string | null;
  contextWindow: number | null;
  releaseDate: string | null;
  pricing: SearchRowPricing | null;
  // Reserved for the vendor/icon overlay added by a later slice.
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
