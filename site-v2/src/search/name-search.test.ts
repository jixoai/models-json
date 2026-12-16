import { describe, expect, it } from "vitest";
import type { SearchIndexRow } from "@/data/types";
import { normalizeText, scoreName, searchNames, searchNamesWithTotal, tokenize } from "./name-search";

const rows: SearchIndexRow[] = [
  {
    provider: "deepseek",
    id: "deepseek-flash",
    displayName: "DeepSeek V4.1 Flash",
    kind: "llm",
    family: "deepseek-flash",
    contextWindow: 1_048_576,
    releaseDate: "2026-12-14",
    pricing: { input: 0.15, output: 0.6, cacheRead: 0.003, tierCount: 0 },
  },
  {
    provider: "anthropic",
    id: "claude-opus-4-6",
    displayName: "Claude Opus 4.6",
    kind: "llm",
    family: "claude-opus",
    contextWindow: 1_000_000,
    releaseDate: "2026-11-01",
    pricing: { input: 10, output: 50, cacheRead: 1, tierCount: 0 },
  },
  {
    provider: "openai",
    id: "gpt-5.2",
    displayName: "GPT-5.2",
    kind: "llm",
    family: "gpt",
    contextWindow: 400_000,
    releaseDate: "2026-10-01",
    pricing: { input: 2, output: 8, cacheRead: 0.5, tierCount: 0 },
  },
  {
    provider: "openai",
    id: "gpt-5.2-codex",
    displayName: "GPT-5.2 Codex",
    kind: "llm",
    family: "gpt-codex",
    contextWindow: 400_000,
    releaseDate: "2026-10-01",
    pricing: { input: 2, output: 8, cacheRead: 0.5, tierCount: 0 },
  },
];

describe("SearchModel name matching", () => {
  it("normalizes case and diacritics", () => {
    expect(normalizeText("Café ÉLAN")).toBe("cafe elan");
    expect(tokenize("  Claude   Opus ")).toEqual(["claude", "opus"]);
  });

  it("scores exact and prefix matches higher than substrings", () => {
    expect(scoreName("GPT-5.2", ["gpt-5.2"])).toBeGreaterThan(scoreName("GPT-5.2 Codex", ["gpt-5.2"]));
    expect(scoreName("Claude Opus", ["opus"])).toBeGreaterThan(0);
    expect(scoreName("Claude Opus", ["zzz"])).toBe(0);
  });

  it("matches names only, not providers or ids", () => {
    expect(searchNames(rows, "anthropic")).toEqual([]);
    expect(searchNames(rows, "deepseek-flash")).toEqual([]);
    expect(searchNames(rows, "flash")).toHaveLength(1);
  });

  it("requires every token and breaks ties deterministically", () => {
    const results = searchNames(rows, "gpt 5.2");
    expect(results.map((entry) => entry.model.displayName)).toEqual(["GPT-5.2", "GPT-5.2 Codex"]);
    expect(searchNames(rows, "gpt", 1)).toHaveLength(1);
    expect(searchNames(rows, "", 2).map((entry) => entry.model.displayName)).toEqual([
      "Claude Opus 4.6",
      "DeepSeek V4.1 Flash",
    ]);
  });

  it("reports the total match count separately from the rendered limit", () => {
    const page = searchNamesWithTotal(rows, "gpt", 1);
    expect(page.results).toHaveLength(1);
    expect(page.total).toBe(3);
    expect(searchNamesWithTotal(rows, "zzz", 50)).toEqual({ results: [], total: 0 });
  });
});
