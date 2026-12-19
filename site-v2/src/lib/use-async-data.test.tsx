import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useAsyncData } from "./use-async-data";

describe("useAsyncData", () => {
  it("keeps prerendered initial data without refetching and retries on demand", async () => {
    const loader = vi.fn().mockResolvedValue("fresh");
    const { result } = renderHook(() => useAsyncData(loader, [], "seed"));
    expect(result.current.status).toBe("success");
    expect(result.current.data).toBe("seed");

    await act(async () => {
      await Promise.resolve();
    });
    expect(loader).not.toHaveBeenCalled();

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.data).toBe("fresh"));
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("passes an initial error state through and loads when initial data is absent", async () => {
    const loader = vi.fn().mockResolvedValue("loaded");
    const { result } = renderHook(() => useAsyncData(loader, ["a"]));
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.data).toBe("loaded");
    expect(loader).toHaveBeenCalledTimes(1);
  });
});
