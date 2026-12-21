import { describe, expect, it, vi } from "vitest";
import { buildWebMcpTools, registerWebMcpTools } from "./webmcp";

describe("webmcp tools", () => {
  it("declares the four read-only catalog tools", () => {
    const tools = buildWebMcpTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "search_models",
      "get_model_detail",
      "compare_model_cost",
      "get_catalog_info",
    ]);
    for (const tool of tools) {
      expect(tool.annotations).toEqual({ readOnlyHint: true });
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema).toMatchObject({ type: "object" });
    }
  });

  it("skips registration when document.modelContext is unavailable", () => {
    const cleanup = registerWebMcpTools();
    expect(typeof cleanup).toBe("function");
    cleanup();
    cleanup();
  });
});
