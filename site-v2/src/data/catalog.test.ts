import { afterEach, describe, expect, it, vi } from "vitest";
import * as oracleData from "@oracle-data";
import {
  clearDataCache,
  DEFAULT_SHARD_COUNT,
  fetchJson,
  fnv1a32,
  loadModel,
  shardFor,
  shardName,
} from "./catalog";

const oracle = oracleData as unknown as {
  fnv1a32: (text: string) => number;
  shardFor: (provider: string, id: string, shardCount?: number) => number;
  shardName: (shard: number) => string;
};

afterEach(() => {
  clearDataCache();
  vi.unstubAllGlobals();
});

describe("site data access", () => {
  it("keeps the current shard algorithm", () => {
    for (const [provider, id] of [
      ["deepseek", "deepseek-flash"],
      ["abacus", "MiniMaxAI/MiniMax-M3"],
      ["302ai", "claude-sonnet-4-5-20250929"],
      ["", ""],
    ]) {
      expect(fnv1a32(provider + "/" + id)).toBe(oracle.fnv1a32(provider + "/" + id));
      expect(shardFor(provider, id)).toBe(oracle.shardFor(provider, id, DEFAULT_SHARD_COUNT));
    }
    expect(shardName(0)).toBe("00");
    expect(shardName(31)).toBe("1f");
  });

  it("refuses to fetch outside same-origin site data", async () => {
    await expect(fetchJson("https://example.com/data.json")).rejects.toThrow(
      "Refusing to fetch outside /site-data",
    );
  });

  it("loads a model from the correct lazy shard and caches the shard", async () => {
    const model = {
      provider: "abacus",
      id: "MiniMaxAI/MiniMax-M3",
      displayName: "MiniMax-M3",
    };
    const shard = shardFor(model.provider, model.id);
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        calls.push(url);
        if (url.endsWith("/site-data/catalog-meta.json")) {
          return { ok: true, json: async () => ({ shards: { count: DEFAULT_SHARD_COUNT } }) };
        }
        if (url.endsWith("/site-data/models/" + shardName(shard) + ".json")) {
          return { ok: true, json: async () => ({ schemaVersion: 1, shard, models: [model] }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }),
    );

    const first = await loadModel(model.provider, model.id);
    const second = await loadModel(model.provider, model.id);
    expect(first).toEqual(model);
    expect(second).toEqual(model);
    expect(calls.filter((url) => url.includes("/models/"))).toHaveLength(1);
  });

  it("reports HTTP failures and clears the cache for a retry", async () => {
    let attempt = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        attempt += 1;
        return { ok: false, status: 503, json: async () => ({}) };
      }),
    );
    await expect(fetchJson("/site-data/catalog-meta.json")).rejects.toThrow("Request failed (503)");
    await expect(fetchJson("/site-data/catalog-meta.json")).rejects.toThrow("Request failed (503)");
    expect(attempt).toBe(2);
  });
});
