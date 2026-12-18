import { describe, expect, it } from "vitest";
import { browsePath, calculatorPath, canonicalFor, modelPath, parseRoute } from "./routes";
import { modelShellPath } from "../../../scripts/build-site-v2.mjs";

describe("route contract", () => {
  it("parses top-level routes with or without a trailing slash", () => {
    expect(parseRoute("/")).toEqual({ name: "home" });
    expect(parseRoute("/models")).toEqual({ name: "browse" });
    expect(parseRoute("/models/")).toEqual({ name: "browse" });
    expect(parseRoute("/calculator")).toEqual({ name: "calculator" });
    expect(parseRoute("/calculator/")).toEqual({ name: "calculator" });
    expect(parseRoute("/icons")).toEqual({ name: "icons" });
    expect(parseRoute("/icons/")).toEqual({ name: "icons" });
    expect(parseRoute("/search")).toEqual({ name: "browse" });
    expect(parseRoute("/nope")).toEqual({ name: "not-found" });
  });

  it("keeps slashes inside a model id", () => {
    expect(parseRoute("/models/abacus/MiniMaxAI/MiniMax-M3/")).toEqual({
      name: "detail",
      provider: "abacus",
      id: "MiniMaxAI/MiniMax-M3",
    });
    expect(parseRoute("/models/deepseek/deepseek-flash")).toEqual({
      name: "detail",
      provider: "deepseek",
      id: "deepseek-flash",
    });
  });

  it("round-trips the URL-safe segment codec", () => {
    for (const [provider, id] of [
      ["acme corp", "family/model name"],
      ["amazon-bedrock", "amazon.nova-2-lite-v1:0"],
      ["cloudflare-workers-ai", "@cf/aisingapore/gemma-sea-lion-v4-27b-it"],
      ["synthetic", "a+b~c"],
      ["synthetic", "emoji-\u{1F680}"],
    ] as const) {
      const path = modelPath(provider, id);
      expect(path).not.toContain("%");
      expect(parseRoute(path)).toEqual({ name: "detail", provider, id });
    }
    expect(modelPath("amazon-bedrock", "amazon.nova-2-lite-v1:0")).toBe(
      "/models/amazon-bedrock/amazon.nova-2-lite-v1~3A0/",
    );
    expect(modelPath("cloudflare-workers-ai", "@cf/x+y")).toBe(
      "/models/cloudflare-workers-ai/~40cf/x~2By/",
    );
  });

  it("maps the client URL and the static shell directory identically", () => {
    for (const [provider, id] of [
      ["deepseek", "deepseek-flash"],
      ["abacus", "MiniMaxAI/MiniMax-M3"],
      ["amazon-bedrock", "amazon.nova-2-lite-v1:0"],
      ["cloudflare-workers-ai", "@cf/aisingapore/gemma-sea-lion-v4-27b-it"],
      ["synthetic", "a+b~c"],
    ] as const) {
      expect(modelShellPath(provider, id)).toBe(modelPath(provider, id).slice(1) + "index.html");
    }
  });

  it("builds browse and calculator URLs", () => {
    expect(browsePath({ q: "claude", kind: "llm", page: 2 })).toBe("/models/?q=claude&kind=llm&page=2");
    expect(browsePath({ sort: "name" })).toBe("/models/");
    expect(calculatorPath({ model: "deepseek/deepseek-flash" })).toBe(
      "/calculator/?model=deepseek%2Fdeepseek-flash",
    );
  });

  it("canonicalizes to the production origin", () => {
    expect(canonicalFor("/")).toBe("https://models.jixoai.com/");
    expect(canonicalFor("/icons")).toBe("https://models.jixoai.com/icons/");
    expect(canonicalFor("/models")).toBe("https://models.jixoai.com/models/");
    expect(canonicalFor("/models/deepseek/deepseek-flash")).toBe(
      "https://models.jixoai.com/models/deepseek/deepseek-flash/",
    );
    expect(canonicalFor("/search", "?q=claude")).toBe(
      "https://models.jixoai.com/models/?q=claude",
    );
    expect(canonicalFor("/models", "?q=claude&kind=llm")).toBe(
      "https://models.jixoai.com/models/?q=claude",
    );
    expect(canonicalFor("/404.html")).toBe("https://models.jixoai.com/404.html");
  });
});
