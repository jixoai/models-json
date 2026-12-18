// Same-origin static data loading. Every payload is generated at build time
// from the creator-only catalog; there is no runtime network beyond this
// origin. The entry points below are shared by the v1-compatible site-data
// shape and the creator-only rows (provider, vendor and iconName).

import type { CatalogMeta, CatalogModelDetail, DetailShard, SearchIndex, SearchNameIndex } from "./types";

export const SITE_DATA_BASE = "/site-data";
export const DEFAULT_SHARD_COUNT = 32;

const cache = new Map<string, Promise<unknown>>();

export function fnv1a32(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function shardFor(provider: string, id: string, shardCount = DEFAULT_SHARD_COUNT): number {
  return fnv1a32(provider + "/" + id) % shardCount;
}

export function shardName(shard: number): string {
  return Number(shard).toString(16).padStart(2, "0");
}

export async function fetchJson<T>(url: string): Promise<T> {
  if (!url.startsWith(SITE_DATA_BASE + "/")) {
    throw new Error("Refusing to fetch outside " + SITE_DATA_BASE + ": " + url);
  }
  const cached = cache.get(url);
  if (cached) return cached as Promise<T>;
  const promise = fetch(url, { credentials: "same-origin" }).then(async (response) => {
    if (!response.ok) {
      throw new Error("Request failed (" + response.status + "): " + url);
    }
    return response.json() as Promise<T>;
  });
  cache.set(url, promise);
  try {
    return await promise;
  } catch (error) {
    cache.delete(url);
    throw error;
  }
}

export function loadMeta(): Promise<CatalogMeta> {
  return fetchJson<CatalogMeta>(SITE_DATA_BASE + "/catalog-meta.json");
}

export function loadSearchIndex(): Promise<SearchIndex> {
  return fetchJson<SearchIndex>(SITE_DATA_BASE + "/search-index.json");
}

export function loadSearchNames(): Promise<SearchNameIndex> {
  return fetchJson<SearchNameIndex>(SITE_DATA_BASE + "/search-names.json");
}

export function loadDetailShard(shard: number, shardCount = DEFAULT_SHARD_COUNT): Promise<DetailShard> {
  void shardCount;
  return fetchJson<DetailShard>(SITE_DATA_BASE + "/models/" + shardName(shard) + ".json");
}

export async function loadModel(provider: string, id: string): Promise<CatalogModelDetail | null> {
  const meta = await loadMeta();
  const shardCount = meta.shards?.count || DEFAULT_SHARD_COUNT;
  const shard = shardFor(provider, id, shardCount);
  const chunk = await loadDetailShard(shard, shardCount);
  return (
    (chunk.models || []).find((model) => model.provider === provider && model.id === id) || null
  );
}

export function clearDataCache(): void {
  cache.clear();
}
