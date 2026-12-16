// Same-origin static data loading. Every payload is generated at build time;
// there is no runtime network beyond this origin.

const cache = new Map();

export function fnv1a32(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function shardFor(provider, id, shardCount = 32) {
  return fnv1a32(provider + '/' + id) % shardCount;
}

export function shardName(shard) {
  return Number(shard).toString(16).padStart(2, '0');
}

export async function fetchJson(url) {
  if (cache.has(url)) return cache.get(url);
  const promise = fetch(url, { credentials: 'same-origin' }).then(async (response) => {
    if (!response.ok) {
      throw new Error('Request failed (' + response.status + '): ' + url);
    }
    return response.json();
  });
  cache.set(url, promise);
  try {
    return await promise;
  } catch (error) {
    cache.delete(url);
    throw error;
  }
}

export function loadMeta() {
  return fetchJson('/site-data/catalog-meta.json');
}

export function loadSearchIndex() {
  return fetchJson('/site-data/search-index.json');
}

export async function loadDetailShard(shard, shardCount = 32) {
  return fetchJson('/site-data/models/' + shardName(shard) + '.json');
}

export async function loadModel(provider, id) {
  const meta = await loadMeta();
  const shard = shardFor(provider, id, meta.shards?.count || 32);
  const chunk = await loadDetailShard(shard, meta.shards?.count || 32);
  return (chunk.models || []).find((model) => model.provider === provider && model.id === id) || null;
}

export function clearDataCache() {
  cache.clear();
}
