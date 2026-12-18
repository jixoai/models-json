import { describe, expect, it } from "vitest";
import { ICON_SIZES, candidateWidths, isIconSizeToken, srcsetFor } from "./icons";

describe("icon delivery helpers", () => {
  it("selects at most five candidate widths from >= size up to >= 3*size", () => {
    expect(candidateWidths(16)).toEqual([32, 48]);
    expect(candidateWidths(24)).toEqual([32, 48, 64, 96]);
    expect(candidateWidths(48)).toEqual([48, 64, 96, 128, 192]);
    expect(candidateWidths(64)).toEqual([64, 96, 128, 192]);
    expect(candidateWidths(96)).toEqual([96, 128, 192, 256, 512]);
    expect(candidateWidths(128)).toEqual([128, 192, 256, 512]);
    expect(candidateWidths(1024)).toEqual([512]);
  });

  it("builds width-described srcsets and validates size tokens", () => {
    const variants = ICON_SIZES.map((size) => ({
      format: "webp",
      size,
      path: "/icons/demo/h/" + size + ".webp",
      stablePath: "/icons/demo/" + size + ".webp",
    }));
    expect(srcsetFor(variants, "webp", 48)).toBe(
      "/icons/demo/h/48.webp 48w, /icons/demo/h/64.webp 64w, /icons/demo/h/96.webp 96w, /icons/demo/h/128.webp 128w, /icons/demo/h/192.webp 192w",
    );
    expect(srcsetFor(variants, "png", 48)).toBe("");
    expect(isIconSizeToken(32)).toBe(true);
    expect(isIconSizeToken(36)).toBe(false);
  });
});
