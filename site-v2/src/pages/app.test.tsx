import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import { clearDataCache } from "@/data/catalog";
import { routes } from "@/router";
import { installFetchMock } from "@/test/fixtures";

function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<RouterProvider router={router} />);
  return { router, ...view };
}

beforeEach(() => {
  clearDataCache();
  installFetchMock();
});

afterEach(() => {
  cleanup();
  clearDataCache();
  vi.unstubAllGlobals();
});

describe("site routes", () => {
  it("renders the home snapshot from catalog-meta.json", async () => {
    renderApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: /Every model/ })).toBeInTheDocument();
    expect(await screen.findByText("Catalog at a glance")).toBeInTheDocument();
    expect((await screen.findAllByText("DeepSeek V4.1 Flash")).length).toBeGreaterThan(0);
    expect(screen.getByText(/2026-12-16/)).toBeInTheDocument();
  });

  it("filters the browse list from search-index.json", async () => {
    const user = userEvent.setup();
    renderApp("/models/");
    expect(await screen.findByRole("heading", { level: 1, name: "Models" })).toBeInTheDocument();
    expect(await screen.findByText("Showing 1–4 of 4 models")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Filter models"), "minimax");
    await waitFor(() => {
      expect(screen.queryByText("DeepSeek V4.1 Flash")).not.toBeInTheDocument();
    });
    expect((await screen.findAllByText("MiniMax-M3")).length).toBeGreaterThan(0);
  });

  it("loads a detail page from the lazy shard", async () => {
    renderApp("/models/deepseek/deepseek-flash/");
    expect(await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" })).toBeInTheDocument();
    expect(screen.getByText("Pricing")).toBeInTheDocument();
    expect(screen.getByText("$0.150")).toBeInTheDocument();
    expect(screen.getByText("1.0M tokens")).toBeInTheDocument();
  });

  it("renders a catalog detail with slash-containing ids", async () => {
    renderApp("/models/abacus/MiniMaxAI/MiniMax-M3/");
    expect(await screen.findByRole("heading", { level: 1, name: "MiniMax M3 (Abacus)" })).toBeInTheDocument();
    expect(screen.getByText("abacus/MiniMaxAI/MiniMax-M3")).toBeInTheDocument();
  });

  it("calculates a turn cost with the ported formula", async () => {
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    expect(await screen.findByText("Total per turn")).toBeInTheDocument();
    expect(await screen.findByText("Selected: deepseek/deepseek-flash")).toBeInTheDocument();
    expect(screen.getByText("$0.0036")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Single-turn cost curve/ })).toBeInTheDocument();
  });

  it("opens SearchModel with the keyboard and navigates to a result", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/");
    await screen.findByRole("heading", { level: 1, name: /Every model/ });

    await user.keyboard("{Control>}k{/Control}");
    const title = await screen.findByText("Search models", { selector: '[data-slot="dialog-title"]' });
    const content = title.closest('[data-slot="dialog-content"]');
    expect(content).not.toBeNull();
    const input = (content as HTMLElement).querySelector<HTMLInputElement>('[data-slot="command-input"]');
    expect(input).not.toBeNull();
    expect(input?.getAttribute("aria-label")).toBe("Search models by name");

    await user.type(input as HTMLInputElement, "minimax");
    const optionText = await within(content as HTMLElement).findByText("MiniMax-M3", {
      selector: '[data-slot="command-item"] span span',
    });
    const option = optionText.closest('[data-slot="command-item"]');
    expect(option).not.toBeNull();
    await user.click(option as HTMLElement);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/models/minimax/MiniMax-M3/");
    });
    expect(await screen.findByRole("heading", { level: 1, name: "MiniMax-M3" })).toBeInTheDocument();
  });
});
