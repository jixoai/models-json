import { describe, expect, it } from "vitest";
import { formatTimestamp } from "./format";

describe("formatTimestamp", () => {
  it("renders the same explicit UTC timestamp independent of the host timezone", () => {
    expect(formatTimestamp("2026-12-19T09:26:00+08:00", "en")).toBe(
      "Dec 19, 2026, 01:26 AM UTC",
    );
  });

  it("falls back for missing or invalid timestamps", () => {
    expect(formatTimestamp(null, "en")).toBe("—");
    expect(formatTimestamp("not-a-date", "en")).toBe("not-a-date");
  });
});
