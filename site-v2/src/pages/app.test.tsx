import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

function dialogContent(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
}

async function openSearchByClick(user: ReturnType<typeof userEvent.setup>) {
  const trigger = screen.getAllByRole("button", { name: "Search models" })[0];
  await user.click(trigger);
  await screen.findByText("Search models", { selector: '[data-slot="dialog-title"]' });
  const content = dialogContent() as HTMLElement;
  await within(content).findByText("Type to search model names.");
  return { trigger, content };
}

async function openSearchByKeyboard(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard("{Control>}k{/Control}");
  await screen.findByText("Search models", { selector: '[data-slot="dialog-title"]' });
  const content = dialogContent() as HTMLElement;
  await within(content).findByText("Type to search model names.");
  return content;
}

let fetchMock: ReturnType<typeof installFetchMock>;

beforeEach(() => {
  clearDataCache();
  fetchMock = installFetchMock();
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
    expect(await screen.findByText("Snapshot")).toBeInTheDocument();
    expect((await screen.findAllByText("DeepSeek V4.1 Flash")).length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/2026-12-16/)).length).toBeGreaterThan(0);
  });

  it("filters the browse list from search-index.json", async () => {
    const user = userEvent.setup();
    renderApp("/models/");
    expect(await screen.findByRole("heading", { level: 1, name: "Models" })).toBeInTheDocument();
    expect(await screen.findByText("Showing 1–24 of 34 models")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Filter models"), "minimax");
    await waitFor(() => {
      expect(screen.queryByText("DeepSeek V4.1 Flash")).not.toBeInTheDocument();
    });
    expect((await screen.findAllByText("MiniMax-M3")).length).toBeGreaterThan(0);
  });

  it("pushes pagination entries so back restores the previous page", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/models/");
    await screen.findByText("Showing 1–24 of 34 models");
    await user.click(screen.getByRole("button", { name: /Next/ }));
    await screen.findByText("Page 2 of 2");
    expect(router.state.location.search).toContain("page=2");

    await act(async () => {
      await router.navigate(-1);
    });
    await screen.findByText("Page 1 of 2");
    expect(router.state.location.search).not.toContain("page=2");
  });

  it("loads a detail page from the lazy shard", async () => {
    renderApp("/models/deepseek/deepseek-flash/");
    expect(await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" })).toBeInTheDocument();
    expect(screen.getByText("Pricing")).toBeInTheDocument();
    expect(screen.getByText("$0.150")).toBeInTheDocument();
    expect(screen.getByText("1.0M tokens")).toBeInTheDocument();
    expect(document.title).toBe("DeepSeek V4.1 Flash — models-json");
  });

  it("renders a catalog detail with slash-containing ids", async () => {
    renderApp("/models/abacus/MiniMaxAI/MiniMax-M3/");
    expect(await screen.findByRole("heading", { level: 1, name: "MiniMax M3 (Abacus)" })).toBeInTheDocument();
    expect(screen.getByText("abacus/MiniMaxAI/MiniMax-M3")).toBeInTheDocument();
  });

  it("keeps pricing tables in one horizontally scrollable shadcn container", async () => {
    renderApp("/models/deepseek/deepseek-flash/");
    expect(await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" })).toBeInTheDocument();
    const tables = screen.getAllByRole("table");
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      const container = table.parentElement;
      expect(container?.getAttribute("data-slot")).toBe("table-container");
      expect(container).toHaveClass("overflow-x-auto");
      expect(container?.parentElement?.closest(".table-scroll")).toBeNull();
    }
    const pricingCard = screen.getByText("Pricing").closest('[data-slot="card"]');
    expect(pricingCard?.querySelector('[data-slot="card-content"]')).toHaveClass("min-w-0");
  });

  it("keeps baseline and tier pricing tables in one scroll container on a tiered model", async () => {
    renderApp("/models/minimax/MiniMax-M3/");
    expect(await screen.findByRole("heading", { level: 1, name: "MiniMax-M3" })).toBeInTheDocument();
    const pricingCard = screen.getByText("Pricing").closest('[data-slot="card"]');
    const containers = pricingCard?.querySelectorAll('[data-slot="table-container"]') ?? [];
    expect(containers).toHaveLength(2);
    for (const container of containers) {
      expect(container).toHaveClass("overflow-x-auto");
      expect(container.closest(".table-scroll")).toBeNull();
      expect(within(container as HTMLElement).getByText(/price line/)).toBeInTheDocument();
    }
    expect(within(pricingCard as HTMLElement).getByText(/Effective price line at each context threshold/)).toBeInTheDocument();
    expect(pricingCard?.querySelector('[data-slot="card-content"]')).toHaveClass("min-w-0");
  });

  it("allows long model names to wrap inside the detail heading", async () => {
    renderApp("/models/deepseek/deepseek-flash/");
    const heading = await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" });
    expect(heading).toHaveClass("break-words");
  });

  it("calculates a turn cost with the ported formula", async () => {
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    expect((await screen.findAllByText("Total per turn")).length).toBeGreaterThan(0);
    expect(await screen.findByText("Selected: deepseek/deepseek-flash")).toBeInTheDocument();
    expect((await screen.findAllByText("$0.0036")).length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: /Single-turn cost curve/ })).toBeInTheDocument();
  });

  it("keeps the calculator Tier boundaries table in one scroll container", async () => {
    renderApp("/calculator/?model=minimax/MiniMax-M3");
    await screen.findAllByText("Total per turn");
    const card = (await screen.findByText("Tier boundaries")).closest('[data-slot="card"]');
    expect(card).not.toBeNull();
    const table = within(card as HTMLElement).getByRole("table");
    const container = table.parentElement;
    expect(container?.getAttribute("data-slot")).toBe("table-container");
    expect(container).toHaveClass("overflow-x-auto");
    expect(container?.closest(".table-scroll")).toBeNull();
    expect(within(card as HTMLElement).getByRole("columnheader", { name: "Total" })).toBeInTheDocument();
    expect(card?.querySelector('[data-slot="card-content"]')).toHaveClass("min-w-0");
  });

  it("does not load the full search index until the calculator picker is used", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Total per turn");
    const hasIndexCall = () =>
      fetchMock.mock.calls.some((call) => String(call[0]).includes("search-index.json"));
    expect(hasIndexCall()).toBe(false);

    await user.click(screen.getByLabelText("Search models for the calculator"));
    await waitFor(() => expect(hasIndexCall()).toBe(true));
  });

  it("opens SearchModel with the keyboard and navigates to a result", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/");
    await screen.findByRole("heading", { level: 1, name: /Every model/ });

    const content = await openSearchByKeyboard(user);
    const input = content.querySelector<HTMLInputElement>('[data-slot="command-input"]');
    expect(input).not.toBeNull();
    expect(input?.getAttribute("aria-label")).toBe("Search models by name");

    fireEvent.change(input as HTMLInputElement, { target: { value: "minimax" } });
    const optionText = await within(content).findByText("MiniMax-M3", {
      selector: '[data-slot="command-item"] span span',
    });
    const option = optionText.closest('[data-slot="command-item"]');
    expect(option).not.toBeNull();
    await user.click(option as HTMLElement);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/models/minimax/MiniMax-M3/");
    });
    expect(await screen.findByRole("heading", { level: 1, name: "MiniMax-M3" })).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("main")));
  });

  it("returns focus to the trigger after Escape", async () => {
    const user = userEvent.setup();
    renderApp("/");
    const { trigger } = await openSearchByClick(user);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("returns focus to the trigger after the scrim closes the dialog", async () => {
    const user = userEvent.setup();
    renderApp("/");
    const { trigger } = await openSearchByClick(user);
    const backdrop = document.querySelector('[data-slot="dialog-backdrop"]');
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as HTMLElement);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("returns focus to the header trigger when opened with mod+k", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await screen.findByRole("heading", { level: 1, name: /Every model/ });
    const trigger = screen.getAllByRole("button", { name: "Search models" })[0];
    await openSearchByKeyboard(user);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("supports Home and End in the SearchModel list", async () => {
    const user = userEvent.setup();
    renderApp("/");
    const content = await openSearchByClick(user).then((result) => result.content);
    const input = content.querySelector<HTMLInputElement>('[data-slot="command-input"]');
    fireEvent.change(input as HTMLInputElement, { target: { value: "model" } });
    await waitFor(() => expect(content.querySelectorAll('[data-slot="command-item"]').length).toBeGreaterThan(0));

    await user.keyboard("{End}");
    await waitFor(() => {
      const all = content.querySelectorAll('[data-slot="command-item"]');
      expect(all[all.length - 1]?.getAttribute("aria-selected")).toBe("true");
    });

    await user.keyboard("{Home}");
    await waitFor(() => {
      const items = content.querySelectorAll('[data-slot="command-item"]');
      expect(items[0]?.getAttribute("aria-selected")).toBe("true");
    });
  });

  it("does not navigate when Enter is pressed with an empty query", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/");
    const { content } = await openSearchByClick(user);
    expect(within(content).getByText("Type to search model names.")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(router.state.location.pathname).toBe("/");
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeInTheDocument();
  });

  it("closes the search dialog with the visible close button and restores focus", async () => {
    const user = userEvent.setup();
    renderApp("/");
    const { trigger, content } = await openSearchByClick(user);
    const close = content.querySelector<HTMLButtonElement>('button[aria-label="Close search"]');
    expect(close).not.toBeNull();
    await user.click(close as HTMLButtonElement);
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
