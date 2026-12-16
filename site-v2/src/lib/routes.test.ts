import { describe, expect, it } from "vitest";
import { browsePath, calculatorPath, canonicalFor, modelPath, parseRoute } from "./routes";

describe("route contract", () => {
  it("parses top-level routes with or without a trailing slash", () => {
    expect(parseRoute("/")).toEqual({ name: "home" });
    expect(parseRoute("/models")).toEqual({ name: "browse" });
    expect(parseRoute("/models/")).toEqual({ name: "browse" });
    expect(parseRoute("/calculator")).toEqual({ name: "calculator" });
    expect(parseRoute("/calculator/")).toEqual({ name: "calculator" });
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

  it("round-trips encoded provider and id segments", () => {
    expect(modelPath("acme corp", "family/model name")).toBe("/models/acme%20corp/family/model%20name/");
    expect(parseRoute(modelPath("acme corp", "family/model name"))).toEqual({
      name: "detail",
      provider: "acme corp",
      id: "family/model name",
    });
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
    expect(canonicalFor("/models")).toBe("https://models.jixoai.com/models/");
    expect(canonicalFor("/models/deepseek/deepseek-flash")).toBe(
      "https://models.jixoai.com/models/deepseek/deepseek-flash/",
    );
  });
});
