import { describe, expect, it } from "vitest";
import { render } from "@/entry-server";
import { testMeta, testModels } from "@/test/fixtures";

describe("SSR entry", () => {
  it("renders the home page shell with catalog content", () => {
    const html = render("/", { meta: testMeta });
    expect(html).toContain('class="site-header"');
    expect(html).toContain("DeepSeek V4.1 Flash");
    expect(html).toContain("JixoAI");
    expect(html).not.toContain("<script");
  });

  it("renders a model detail page with its published facts", () => {
    const model = testModels[0];
    const html = render(`/models/${model.provider}/${model.id}/`, {
      meta: testMeta,
      model,
    });
    expect(html).toContain('class="site-header"');
    expect(html).toContain(model.displayName);
    expect(html).toContain(model.id);
    expect(html).not.toContain("<script");
  });
});
