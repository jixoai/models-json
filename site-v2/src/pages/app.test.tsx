import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  CUSTOM_SET_FORMAT,
  CUSTOM_STORAGE_KEY,
  MAX_SHARE_URL_LENGTH,
  encodeShareConfig,
  newCustomModel,
  saveCustomModels,
} from "@/calculator/storage";
import { clearDataCache } from "@/data/catalog";
import { formatTokens } from "@/lib/format";
import { routes } from "@/router";
import { installFetchMock } from "@/test/fixtures";

const zipMockEntries: Array<{ name: string; input: unknown }> = [];
vi.mock("client-zip", () => ({
  downloadZip: (files: Array<{ name: string; input: unknown }>) => {
    zipMockEntries.splice(0, zipMockEntries.length, ...files);
    return {
      blob: async () => new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], { type: "application/zip" }),
    };
  },
}));

function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<RouterProvider router={router} />);
  return { router, ...view };
}

function dialogContent(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
}

function stubChartRect(chart: Element, width: number, height: number) {
  Object.defineProperty(chart, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      toJSON: () => ({}),
    }),
  });
}

async function openSearchByClick(user: ReturnType<typeof userEvent.setup>) {
  const trigger = screen.getAllByRole("textbox", { name: "Search models" })[0];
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

function openCalculatorLibrary(): HTMLElement {
  fireEvent.click(screen.getAllByRole("button", { name: "Models & data" })[0]);
  return screen.getByRole("dialog", { name: "Models & data" });
}

let fetchMock: ReturnType<typeof installFetchMock>;

beforeEach(() => {
  clearDataCache();
  localStorage.clear();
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

  it("keeps the footer free of release asset noise and redundant timestamps", async () => {
    renderApp("/");
    await screen.findByRole("heading", { level: 1, name: /Every model/ });
    expect(screen.getByRole("contentinfo")).toHaveTextContent("JixoAI Models");
    expect(screen.getByRole("link", { name: "All releases" })).toHaveAttribute(
      "href",
      "https://github.com/jixoai/models-json/releases/latest",
    );
    expect(screen.queryByText(/594 KB/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Updated /)).not.toBeInTheDocument();
  });

  it("applies ?lang=ja, localizes chrome and preserves lang on navigation", async () => {
    const { router } = renderApp("/?lang=ja");
    expect(
      await screen.findByRole("heading", { level: 1, name: "すべてのモデルと価格を一か所に。" }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("ja");
    expect(document.documentElement.dir).toBe("ltr");
    expect(screen.getAllByRole("link", { name: "モデル" }).length).toBeGreaterThan(0);
    expect(router.state.location.search).toContain("lang=ja");

    await act(async () => {
      await router.navigate("/models/");
    });
    expect(await screen.findByRole("heading", { level: 1, name: "モデル" })).toBeInTheDocument();
    expect((await screen.findAllByText("コンテキスト")).length).toBeGreaterThan(0);
    await waitFor(() => expect(router.state.location.search).toContain("lang=ja"));
  });

  it("sets RTL for Arabic and localizes the icon service", async () => {
    const { router } = renderApp("/icons/?lang=ar");
    expect(await screen.findByRole("heading", { level: 1, name: "خدمة أيقونات العلامات" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(router.state.location.search).toContain("lang=ar");
    expect(screen.queryByText(/شعار منشئين/)).not.toBeInTheDocument();
  });

  it("canonicalizes ?lang=en to the unprefixed URL", async () => {
    const { router } = renderApp("/?lang=en");
    expect(await screen.findByRole("heading", { level: 1, name: /Every model/ })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).not.toContain("lang="));
    expect(document.documentElement.lang).toBe("en");
  });

  it("persists the selected locale in localStorage across visits", async () => {
    localStorage.setItem("models-json.site-v2.locale", "ja");
    const { router } = renderApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: /すべてのモデル/ })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toContain("lang=ja"));
    expect(document.documentElement.lang).toBe("ja");
  });

  it("switches language through the switcher without losing path or filters", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/models/?q=minimax");
    await screen.findByRole("heading", { level: 1, name: "Models" });
    await user.click(screen.getByLabelText("Language"));
    const option = await screen.findByRole("option", { name: "日本語" });
    await user.click(option);
    await waitFor(() => expect(document.documentElement.lang).toBe("ja"));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/models/");
      expect(router.state.location.search).toContain("q=minimax");
      expect(router.state.location.search).toContain("lang=ja");
    });
  });

  it("filters the browse list from search-index.json", async () => {
    const user = userEvent.setup();
    renderApp("/models/");
    expect(await screen.findByRole("heading", { level: 1, name: "Models" })).toBeInTheDocument();
    expect(await screen.findByText("Showing 1–34 of 34 models")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Filter models"), "minimax");
    await waitFor(() => {
      expect(screen.queryByText("DeepSeek V4.1 Flash")).not.toBeInTheDocument();
    });
    expect((await screen.findAllByText("MiniMax-M3")).length).toBeGreaterThan(0);
  });

  it("filters by modality and capability and groups by output modality", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/models/");
    expect(await screen.findByText("Showing 1–34 of 34 models")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^image/ }));
    await waitFor(() => expect(router.state.location.search).toContain("kind=image"));
    expect(await screen.findByText("Showing 1–1 of 1 models")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await screen.findByText("Showing 1–34 of 34 models");

    await user.click(screen.getByLabelText("Input modality"));
    await user.click(await screen.findByRole("option", { name: "image" }));
    await waitFor(() => expect(router.state.location.search).toContain("in=image"));
    expect(await screen.findByText("Showing 1–2 of 2 models")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await screen.findByText("Showing 1–34 of 34 models");
    await user.click(screen.getByLabelText("Capability"));
    await user.click(await screen.findByRole("option", { name: "Reasoning" }));
    await waitFor(() => expect(router.state.location.search).toContain("cap=reasoning"));

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await screen.findByText("Showing 1–34 of 34 models");
    await user.click(screen.getByLabelText("Capability"));
    expect(await screen.findByRole("option", { name: "Web search" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "System messages" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Mid-conversation system messages" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Reasoning effort" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await screen.findByText("Showing 1–34 of 34 models");
    await user.click(screen.getByLabelText("Group by"));
    await user.click(await screen.findByRole("option", { name: "Output modality" }));
    await waitFor(() => expect(router.state.location.search).toContain("group=modality"));
    expect(await screen.findByRole("heading", { level: 2, name: /^text/ })).toBeInTheDocument();

    await user.click(screen.getByLabelText("Sort models"));
    await user.click(await screen.findByRole("option", { name: "Oldest release" }));
    await waitFor(() => expect(router.state.location.search).toContain("sort=oldest"));
  });

  it("lists all models without pagination and groups with sortable sticky navigation", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/models/");
    expect(await screen.findByText("Showing 1–34 of 34 models")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Next/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Page 2 of/)).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Jump to group" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /deepseek/ })).toBeInTheDocument();

    await user.click(screen.getByLabelText("Group by"));
    await user.click(await screen.findByRole("option", { name: "Model kind" }));
    await waitFor(() => expect(router.state.location.search).toContain("group=kind"));
    expect(await screen.findByRole("heading", { level: 2, name: /^llm/ })).toBeInTheDocument();

    await user.click(screen.getByLabelText("Sort models"));
    await user.click(await screen.findByRole("option", { name: "Output price (lowest)" }));
    await waitFor(() => expect(router.state.location.search).toContain("sort=output"));
    expect(router.state.location.search).not.toContain("page=");
  });

  it("loads a detail page from the lazy shard", async () => {
    renderApp("/models/deepseek/deepseek-flash/");
    expect(await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" })).toBeInTheDocument();
    expect(screen.getByText("Pricing")).toBeInTheDocument();
    expect(screen.getAllByText("¥1.000").length).toBeGreaterThan(0);
    expect(screen.getByText("1.0M tokens")).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("DeepSeek V4.1 Flash — JixoAI Models"));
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
      const container = table.closest('[data-slot="table-container"]');
      expect(container).not.toBeNull();
      expect(container?.querySelector('[data-slot="scroll-area"]')?.getAttribute("data-orientation")).toBe("horizontal");
      expect(container?.querySelector('[data-slot="scroll-area-viewport"]')).not.toBeNull();
      expect(container?.closest(".table-scroll")).toBeNull();
    }
    const pricingCard = screen.getByText("Pricing").closest('[data-slot="card"]');
    expect(pricingCard?.querySelector('[data-slot="card-content"]')).toHaveClass("min-w-0");
  });

  it("shows official time-of-day peak pricing on the detail page", async () => {
    renderApp("/models/deepseek/deepseek-flash/");
    expect(await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" })).toBeInTheDocument();
    expect(screen.getByText(/Official time-of-day pricing is published/)).toBeInTheDocument();
    expect(screen.getAllByText(/Peak ×2/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Chinese public holidays/)).toBeInTheDocument();
    expect(screen.getAllByText("¥2.000").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Official pricing source/ })).toHaveAttribute(
      "href",
      "https://api-docs.deepseek.com/zh-cn/quick_start/pricing",
    );
  });

  it("shows the calculator time-of-day selector and a no-silent-off-peak note", async () => {
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    expect(screen.getByLabelText("Time-of-day pricing")).toHaveTextContent(/off-peak/);
    expect(screen.getByText(/never silently applies the off-peak line/)).toBeInTheDocument();
    expect(screen.getByText(/Peak applies during/)).toBeInTheDocument();
  });

  it("switches the calculator to Peak and puts tt=peak in the share URL", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    expect((await screen.findAllByText("¥0.946")).length).toBeGreaterThan(0);

    await user.click(screen.getByLabelText("Time-of-day pricing"));
    const peakOption = await screen.findByRole("option", { name: /Peak/ });
    await user.click(peakOption);

    expect((await screen.findAllByText("¥1.892")).length).toBeGreaterThan(0);
    await waitFor(() => expect(router.state.location.search).toContain("tt=peak"));
  });

  it("marks time-of-day pricing distinctly on model cards", async () => {
    renderApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: /Every model/ })).toBeInTheDocument();
    const title = (await screen.findAllByText("DeepSeek V4.1 Flash"))[0];
    const card = title.closest("a") as HTMLElement;
    expect(card).not.toBeNull();
    expect(within(card).getByText("time-of-day")).toBeInTheDocument();
    expect(within(card).getByText("Off-peak input / 1M")).toBeInTheDocument();
    expect(within(card).queryByText("Baseline only")).not.toBeInTheDocument();
  });

  it("renders creator brand marks with a picture srcset and a neutral fallback", async () => {
    const first = renderApp("/models/deepseek/deepseek-flash/");
    const heading = await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" });
    const mainCard = heading.closest('[data-slot="card"]') as HTMLElement;
    const picture = mainCard.querySelector("picture.model-icon");
    expect(picture).not.toBeNull();
    const img = picture?.querySelector("img");
    expect(img).toHaveAttribute("src", expect.stringContaining("/icons/deepseek/e93b1cf3/"));
    expect(img).toHaveAttribute("width", "48");
    expect(img).toHaveAttribute("height", "48");
    expect(img).toHaveAttribute("loading", "eager");
    expect(picture?.querySelector('source[type="image/svg+xml"]')?.getAttribute("srcset")).toBe(
      "/icons/deepseek/e93b1cf3/vector.svg",
    );
    expect(picture?.querySelector('source[type="image/webp"]')?.getAttribute("srcset")).toContain(
      "/icons/deepseek/e93b1cf3/48.webp 48w",
    );
    // The breadcrumb also carries the model mark, not just the hero heading.
    expect(document.querySelector('nav[aria-label="Breadcrumb"] picture.model-icon')).not.toBeNull();
    first.unmount();

    renderApp("/models/example/unpriced-model/");
    const unpricedHeading = await screen.findByRole("heading", { level: 1, name: "Unpriced Model" });
    const unpricedCard = unpricedHeading.closest('[data-slot="card"]') as HTMLElement;
    const fallback = unpricedCard.querySelector(".model-icon-fallback");
    expect(fallback).not.toBeNull();
    expect(fallback?.textContent?.toLowerCase()).toBe("e");
    expect(fallback).toHaveAttribute("aria-hidden", "true");
  });

  it("shows brand marks on home model cards", async () => {
    renderApp("/");
    await screen.findByRole("heading", { level: 1, name: /Every model/ });
    const title = (await screen.findAllByText("DeepSeek V4.1 Flash"))[0];
    const card = title.closest("a") as HTMLElement;
    expect(card).not.toBeNull();
    expect(card.querySelector("picture.model-icon")).not.toBeNull();
    expect(card.querySelector('source[type="image/svg+xml"]')?.getAttribute("srcset")).toContain(
      "/icons/deepseek/",
    );
    expect(within(card).getByText("Off-peak input / 1M")).toBeInTheDocument();
  });

  it("renders the icon service with matrix selection and monochrome preview", async () => {
    const user = userEvent.setup();
    renderApp("/icons/?icon=deepseek");
    expect(await screen.findByRole("heading", { level: 1, name: "Brand icon service" })).toBeInTheDocument();
    expect(screen.queryByText(/creator marks/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Static matrix" }));
    expect(await screen.findByText(/Static matrix files/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "SVG 32 px" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/4 files, 500 bytes selected/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Favicon set" }));
    expect(await screen.findByText(/3 files, 300 bytes selected/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "PNG 32 px" }));
    expect(await screen.findByText(/2 files, 200 bytes selected/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PNG 32 px" })).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: /openai/i }));
    await user.click(screen.getByRole("tab", { name: "Export studio" }));
    expect(await screen.findByText(/Preview ink: light/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "OpenAI logo" })).toBeInTheDocument();
    expect(screen.getByText(/OpenAI is a trademark of its owner/)).toBeInTheDocument();
  });

  it("supports background and foreground scaling in the icon export studio", async () => {
    const user = userEvent.setup();
    renderApp("/icons/?icon=openai");
    await screen.findByRole("heading", { level: 1, name: "Brand icon service" });
    expect(await screen.findByRole("img", { name: "OpenAI logo" })).toBeInTheDocument();
    expect(screen.getByText("Browser export studio")).toBeInTheDocument();

    const white = screen.getByRole("button", { name: "White" });
    await user.click(white);
    expect(white).toHaveAttribute("aria-pressed", "true");
    const dark = screen.getByRole("button", { name: "Dark" });
    await user.click(dark);
    expect(dark).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Preview ink: dark" })).toBeInTheDocument();

    const scale = screen.getByLabelText("Foreground scale (%)");
    expect(scale).toHaveValue(100);
    fireEvent.change(scale, { target: { value: "70" } });
    expect(scale).toHaveValue(70);
    expect(screen.getByText("70%")).toBeInTheDocument();
    expect(screen.getByLabelText("Custom")).toHaveAttribute("type", "color");
  });

  it("downloads every creator and agent icon as a transparent SVG and 512 px PNG ZIP", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn((_blob: Blob) => "blob:models-json-icons");
    const revokeObjectURL = vi.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    let downloadName = "";
    let downloadHref = "";
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloadName = this.download;
      downloadHref = this.href;
    });

    zipMockEntries.length = 0;
    try {
      renderApp("/icons/?icon=deepseek");
      await screen.findByRole("heading", { level: 1, name: "Brand icon service" });
      await screen.findByRole("button", { name: /deepseek/i });
      const button = screen.getByRole("button", {
        name: "Download all creator and agent icons as transparent SVG and 512 px PNG",
      });
      expect(button).toBeEnabled();
      await user.click(button);
      await waitFor(() =>
        expect(screen.getByText(/All-icons ZIP built with 3 icons/)).toBeInTheDocument(),
      );
      expect(downloadName).toBe("models-json-icons.zip");
      expect(downloadHref).toBe("blob:models-json-icons");
      expect(createObjectURL).toHaveBeenCalled();
      const zipBlob = createObjectURL.mock.calls[0][0];
      expect(zipBlob.size).toBeGreaterThan(0);

      const fetchedPaths = fetchMock.mock.calls
        .map((call) => (typeof call[0] === "string" ? call[0] : String(call[0])))
        .filter((url) => url.startsWith("/icons/"));
      for (const iconName of ["deepseek", "minimax", "openai"]) {
        expect(fetchedPaths).toContain("/icons/" + iconName + "/vector.svg");
        expect(fetchedPaths).toContain("/icons/" + iconName + "/512.png");
      }
      expect(fetchedPaths).toContain("/icons/LICENSE-lobe-icons");
      expect(fetchedPaths).toContain("/icons/NOTICE");

      const names = zipMockEntries.map((entry) => entry.name);
      for (const iconName of ["deepseek", "minimax", "openai"]) {
        expect(names).toContain(iconName + "/vector.svg");
        expect(names).toContain(iconName + "/512.png");
      }
      expect(names).toContain("LICENSE-lobe-icons");
      expect(names).toContain("NOTICE");
      expect(names).toContain("manifest.json");
      const packManifest = zipMockEntries.find((entry) => entry.name === "manifest.json")?.input as Blob;
      const pack = JSON.parse(await packManifest.text()) as {
        pack: string;
        background: string;
        formats: string[];
        pngSize: number;
      };
      expect(pack).toMatchObject({
        pack: "all-icons",
        background: "transparent",
        formats: ["svg", "png"],
        pngSize: 512,
      });
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it("supports superellipse backgrounds with corner radius and lets >100% foreground overflow", async () => {
    const user = userEvent.setup();
    renderApp("/icons/?icon=deepseek");
    await screen.findByRole("heading", { level: 1, name: "Brand icon service" });
    await screen.findByRole("img", { name: "DeepSeek logo" });

    await user.click(screen.getByRole("button", { name: "White" }));
    const squarePath = document
      .querySelector('[data-slot="icon-background-shape"] path')
      ?.getAttribute("d");
    expect(squarePath).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Superellipse" }));
    expect(screen.getByRole("button", { name: "Superellipse" })).toHaveAttribute("aria-pressed", "true");
    const circleShape = document.querySelector(
      '[data-slot="icon-background-shape"][data-shape="superellipse"] path',
    );
    const initialSuperellipsePath = circleShape?.getAttribute("d");
    expect(initialSuperellipsePath).not.toBe(squarePath);

    const radius = screen.getByLabelText("Corner radius");
    expect(radius).toHaveValue(30);
    fireEvent.change(radius, { target: { value: "45" } });
    expect(radius).toHaveValue(45);
    expect(screen.getByText("45%")).toBeInTheDocument();
    const wideRadiusPath = document
      .querySelector('[data-slot="icon-background-shape"] path')
      ?.getAttribute("d");
    expect(wideRadiusPath).not.toBe(initialSuperellipsePath);

    const scale = screen.getByLabelText("Foreground scale (%)");
    fireEvent.change(scale, { target: { value: "150" } });
    expect(scale).toHaveValue(150);
    const preview = screen.getByRole("img", { name: "DeepSeek logo" });
    expect(preview.getAttribute("style")).toContain("width: 150%");
    expect(preview.getAttribute("style")).toContain("height: 150%");
    expect(preview).toHaveClass("max-w-none", "max-h-none", "shrink-0");
    for (const mini of document.querySelectorAll<HTMLImageElement>(
      '[data-slot="icon-background-shape"] ~ img',
    )) {
      expect(mini).toHaveClass("max-w-none");
    }
  });

  it("keeps baseline and tier pricing tables in one scroll container on a tiered model", async () => {
    renderApp("/models/minimax/MiniMax-M3/");
    expect(await screen.findByRole("heading", { level: 1, name: "MiniMax-M3" })).toBeInTheDocument();
    const pricingCard = screen.getByText("Pricing").closest('[data-slot="card"]');
    const containers = pricingCard?.querySelectorAll('[data-slot="table-container"]') ?? [];
    expect(containers).toHaveLength(2);
    for (const container of containers) {
      expect(container.querySelector('[data-slot="scroll-area"]')?.getAttribute("data-orientation")).toBe("horizontal");
      expect(container.querySelector('[data-slot="scroll-area-viewport"]')).not.toBeNull();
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

  it("merges capabilities into the main card and labels the compare action", async () => {
    renderApp("/models/deepseek/deepseek-flash/");
    const heading = await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" });
    const mainCard = heading.closest('[data-slot="card"]') as HTMLElement;
    expect(within(mainCard).getByText("Capabilities")).toBeInTheDocument();
    expect(within(mainCard).getByText("Input modalities")).toBeInTheDocument();
    expect(within(mainCard).getByText("Reasoning")).toBeInTheDocument();
    expect(within(mainCard).getByText("Reasoning effort")).toBeInTheDocument();
    expect(within(mainCard).getByText(/low, high, max/)).toBeInTheDocument();
    expect(within(mainCard).getByText("Web search")).toBeInTheDocument();
    expect(within(mainCard).getByText("System messages")).toBeInTheDocument();
    expect(screen.getAllByText("Capabilities")).toHaveLength(1);
    const compare = within(mainCard).getByRole("link", { name: "Compare" });
    expect(compare.getAttribute("href")).toContain("/calculator/?model=deepseek%2Fdeepseek-flash");
  });

  it("calculates a turn cost with the ported formula", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    expect((await screen.findAllByText("Session total")).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("¥0.946")).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Per step" }));
    expect((await screen.findAllByText("¥0.0220")).length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: /Single-step cost curve/ })).toBeInTheDocument();
    const library = openCalculatorLibrary();
    expect(await screen.findByText("Selected: deepseek/deepseek-flash")).toBeInTheDocument();
    expect(library.querySelector('picture.model-icon img')?.getAttribute("src")).toContain("/icons/deepseek/");
  });

  it("keeps the calculator Tier boundaries table in one scroll container", async () => {
    renderApp("/calculator/?model=minimax/MiniMax-M3");
    await screen.findAllByText("Session total");
    const card = (await screen.findByText("Tier boundaries")).closest('[data-slot="card"]');
    expect(card).not.toBeNull();
    const table = within(card as HTMLElement).getByRole("table");
    const container = table.closest('[data-slot="table-container"]');
    expect(container).not.toBeNull();
    expect(container?.querySelector('[data-slot="scroll-area"]')?.getAttribute("data-orientation")).toBe("horizontal");
    expect(container?.querySelector('[data-slot="scroll-area-viewport"]')).not.toBeNull();
    expect(container?.closest(".table-scroll")).toBeNull();
    expect(within(card as HTMLElement).getByRole("columnheader", { name: "Total" })).toBeInTheDocument();
    expect(card?.querySelector('[data-slot="card-content"]')).toHaveClass("min-w-0");
  });

  it("does not load the full search index until the calculator picker is used", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    const hasIndexCall = () =>
      fetchMock.mock.calls.some((call) => String(call[0]).includes("search-index.json"));
    expect(hasIndexCall()).toBe(false);

    await user.click(screen.getByLabelText("Add model to comparison"));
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
    expect(option?.querySelector('picture.model-icon img')?.getAttribute("src")).toContain(
      "/icons/minimax/",
    );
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
    const trigger = screen.getAllByRole("textbox", { name: "Search models" })[0];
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

describe("localized URL state sync", () => {
  it("keeps lang and stops replacing the calculator URL after sync settles", async () => {
    localStorage.setItem("models-json.site-v2.locale", "zh-CN");
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await waitFor(() => {
      expect(router.state.location.search).toContain("ctx=");
      expect(router.state.location.search).toContain("lang=zh-CN");
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const settled = router.state.location.search;
    const navigateSpy = vi.spyOn(router, "navigate");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(router.state.location.search).toBe(settled);
    navigateSpy.mockRestore();
  });

  it("keeps lang and stops replacing the icon URL after sync settles", async () => {
    localStorage.setItem("models-json.site-v2.locale", "zh-CN");
    const { router } = renderApp("/icons/?icon=deepseek");
    await screen.findByRole("heading", { level: 1, name: "品牌图标服务" });
    await waitFor(() => {
      expect(router.state.location.search).toContain("formats=");
      expect(router.state.location.search).toContain("lang=zh-CN");
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const settled = router.state.location.search;
    const navigateSpy = vi.spyOn(router, "navigate");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(router.state.location.search).toBe(settled);
    navigateSpy.mockRestore();
  });
});

describe("redesigned surfaces", () => {
  it("uses the JixoAI Models brand, InputGroup search and official GitHub mark", async () => {
    renderApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: /Every model/ })).toBeInTheDocument();
    expect(document.title).toBe("JixoAI Models — public AI model catalog snapshot");
    const wordmarks = [...document.querySelectorAll(".brand-wordmark")].map((node) =>
      node.textContent?.replace(/\s+/g, " ").trim(),
    );
    expect(wordmarks).toContain("JixoAI Models");
    const groups = [...document.querySelectorAll<HTMLElement>('[data-slot="input-group"]')];
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(groups.some((group) => group.className.includes("h-12"))).toBe(true);
    expect(screen.getAllByRole("textbox", { name: "Search models" }).length).toBeGreaterThanOrEqual(2);
    const github = screen.getByRole("link", { name: "JixoAI Models on GitHub" });
    expect(github.querySelector("svg path")?.getAttribute("d")).toMatch(/^M12 \.297c/);
    expect(document.querySelector(".logo-mark")).not.toBeNull();
  });

  it("provides an interactive price explorer on the detail page", async () => {
    const user = userEvent.setup();
    renderApp("/models/deepseek/deepseek-flash/");
    await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" });
    const explorer = document.querySelector<HTMLElement>(".price-explorer");
    expect(explorer).not.toBeNull();
    const panel = explorer as HTMLElement;
    expect(within(panel).getByText("Interactive price explorer")).toBeInTheDocument();
    expect(within(panel).getByRole("img", { name: /Cumulative cost from 0 to 1\.0M context tokens in CNY/ })).toBeInTheDocument();
    expect(within(panel).getAllByText("¥0.131").length).toBeGreaterThan(0);
    const contextInput = within(panel).getByLabelText("Context (K tokens)");
    expect(contextInput).toHaveValue(32);

    fireEvent.change(within(panel).getByLabelText("Adjust Context (K tokens)"), { target: { value: "64" } });
    expect(contextInput).toHaveValue(64);
    expect(within(panel).getAllByText("¥0.270").length).toBeGreaterThan(0);

    await user.click(within(panel).getByLabelText("Time-of-day pricing"));
    await user.click(await screen.findByRole("option", { name: /Peak/ }));
    expect(within(panel).getAllByText("¥0.541").length).toBeGreaterThan(0);

    await user.click(within(panel).getByRole("button", { name: "Reset" }));
    expect(contextInput).toHaveValue(32);
    expect(within(panel).getAllByText("¥0.131").length).toBeGreaterThan(0);

    await user.click(within(panel).getByRole("button", { name: "Per step" }));
    expect(within(panel).getByRole("img", { name: /Single-step cost curve from 0 to 1\.0M context tokens in CNY/ })).toBeInTheDocument();
    expect(within(panel).getAllByText("¥0.0170").length).toBeGreaterThan(0);

    const output = within(panel).getByLabelText("Output per step");
    expect(output).toHaveValue(4);
    await user.click(within(panel).getByRole("button", { name: "Steps / 1M out" }));
    expect(output).toHaveValue(250);
  });

  it("does not trap scrolling in nested icon lists or calculator cards", async () => {
    const first = renderApp("/icons/?icon=deepseek");
    await screen.findByRole("heading", { level: 1, name: "Brand icon service" });
    const list = screen.getByRole("button", { name: /deepseek/i }).closest("ul");
    expect(list?.className).not.toMatch(/overflow-y-auto|max-h-/);
    const shell = document.querySelector(".app-shell");
    expect(shell).not.toBeNull();
    expect(shell?.querySelectorAll('[data-slot="scroll-area"]').length).toBeGreaterThan(0);
    expect(shell?.querySelector('[class*="overflow-y-auto"]')).toBeNull();
    first.unmount();

    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    const calcShell = document.querySelector(".app-shell");
    expect(calcShell).not.toBeNull();
    expect(calcShell?.querySelectorAll('[data-slot="scroll-area"]').length).toBeGreaterThan(0);
    expect(calcShell?.querySelector('[class*="overflow-y-auto"]')).toBeNull();
    expect(
      [...document.querySelectorAll<HTMLElement>("*")].some((node) =>
        node.className.includes?.("max-h-[28rem]"),
      ),
    ).toBe(false);
  });

  it("renames the calculator to a comparator with per-step output units and 0.1 hit rate step", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    expect(await screen.findByRole("heading", { level: 1, name: "Model price comparator" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Primary" }).textContent).toContain("Comparator");
    const hitRate = screen.getByLabelText("Cache hit rate (%)");
    expect(hitRate).toHaveAttribute("step", "0.1");
    const output = screen.getByLabelText("Output per step");
    expect(output).toHaveValue(4);

    await user.click(screen.getByRole("button", { name: "Steps / 1M out" }));
    expect(output).toHaveValue(250);
    fireEvent.change(output, { target: { value: "100" } });
    expect(output).toHaveValue(100);
    expect((await screen.findAllByText("¥0.857")).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Per step" }));
    expect((await screen.findAllByText("¥0.0460")).length).toBeGreaterThan(0);
    await waitFor(() => expect(router.state.location.search).toContain("unit=steps"));
  });

  it("adds models to the comparison queue with a proper combobox and side-by-side totals", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    const comparison = screen.getByRole("region", { name: "Model comparison" });
    const add = within(comparison).getByRole("combobox", { name: "Add model to comparison" });
    expect(add).toHaveAttribute("aria-expanded", "false");
    await user.click(add);
    expect(add).toHaveAttribute("aria-expanded", "true");
    const featuredOption = await screen.findByRole("option", {
      name: "Add MiniMax-M3 to comparison",
    });
    expect(featuredOption.querySelector("picture.model-icon")).not.toBeNull();
    await user.type(add, "MiniMax");
    const option = await screen.findByRole("option", { name: "Add MiniMax-M3 to comparison" });
    expect(option.querySelector('picture.model-icon img')?.getAttribute("src")).toContain(
      "/icons/minimax/",
    );
    await user.click(option);

    await waitFor(() =>
      expect(router.state.location.search).toContain("cmp=minimax%2FMiniMax-M3"),
    );
    expect(add).toHaveValue("");
    expect(screen.queryByRole("option", { name: "Add MiniMax-M3 to comparison" })).not.toBeInTheDocument();
    const row = within(comparison).getByText("MiniMax-M3").closest("li") as HTMLElement;
    expect(row.querySelector('picture.model-icon img')?.getAttribute("src")).toContain("/icons/minimax/");
    expect(within(comparison).getByText("Lowest")).toBeInTheDocument();
    expect(within(comparison).getAllByText("Current").length).toBeGreaterThan(0);
    expect(within(comparison).getByRole("button", { name: "Remove MiniMax-M3 from comparison" })).toBeInTheDocument();
    expect(within(comparison).getByRole("button", { name: "Use MiniMax-M3 as current model" })).toBeInTheDocument();
  });

  it("keeps mobile comparison details in a flexible block instead of a squeezed column", async () => {
    renderApp("/calculator/?model=deepseek/deepseek-flash&cmp=minimax%2FMiniMax-M3");
    await screen.findAllByText("Session total");
    const comparison = screen.getByRole("region", { name: "Model comparison" });
    const rows = within(comparison).getAllByRole("listitem").filter((row) => row.querySelector("picture.model-icon"));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      const details = within(row).getByTestId("comparison-mobile-details");
      expect(details.className).toContain("flex-wrap");
      expect(details.className).toContain("xl:hidden");
      // The mobile summary no longer contains the old squeezed bottom-left
      // metrics paragraph; details are chips inside the wrapping row.
      expect(details.querySelectorAll("span").length).toBeGreaterThanOrEqual(4);
      expect(row.querySelector("p.mt-1")).toBeNull();
    }
  });

  it("switches the current model by clicking a comparison row while keeping the other models compared", async () => {
    const user = userEvent.setup();
    const { router } = renderApp(
      "/calculator/?model=deepseek/deepseek-flash&cmp=minimax%2FMiniMax-M3&cmp=abacus%2FMiniMaxAI%2FMiniMax-M3",
    );
    await screen.findAllByText("Session total");
    const effective = screen.getByText("Effective prices").closest('[data-slot="card"]') as HTMLElement;
    expect(effective.querySelector('picture.model-icon img')?.getAttribute("src")).toContain("/icons/deepseek/");
    expect(within(effective).getAllByText("DeepSeek V4.1 Flash").length).toBeGreaterThan(0);

    const comparison = screen.getByRole("region", { name: "Model comparison" });
    const row = within(comparison).getByText("MiniMax-M3").closest("li") as HTMLElement;
    await user.click(row);

    await waitFor(() =>
      expect(router.state.location.search).toContain("model=minimax%2FMiniMax-M3"),
    );
    // The previous current model becomes a peer; the other compared model stays.
    await waitFor(() => {
      const search = new URLSearchParams(router.state.location.search);
      expect(search.get("model")).toBe("minimax/MiniMax-M3");
      expect(search.getAll("cmp")).toEqual([
        "deepseek/deepseek-flash",
        "abacus/MiniMaxAI/MiniMax-M3",
      ]);
    });
    await waitFor(() => {
      const card = screen.getByTestId("effective-prices-carousel");
      expect(within(card).getAllByText("MiniMax-M3").length).toBeGreaterThan(0);
      expect(card.querySelector('picture.model-icon img')?.getAttribute("src")).toContain("/icons/minimax/");
    });
    await waitFor(() => {
      const current = screen.getByRole("region", { name: "Model comparison" });
      const modelRows = within(current)
        .getAllByRole("listitem")
        .filter((item) => item.querySelector("picture.model-icon"));
      expect(modelRows).toHaveLength(3);
    });
    const afterComparison = screen.getByRole("region", { name: "Model comparison" });
    expect(afterComparison.querySelector('[data-active="true"]')).toHaveTextContent("MiniMax-M3");
    expect(afterComparison.textContent).toContain("DeepSeek V4.1 Flash");
    expect(afterComparison.textContent).toContain("MiniMax M3 (Abacus)");
    expect(
      within(afterComparison).getByRole("button", { name: "Remove DeepSeek V4.1 Flash from comparison" }),
    ).toBeInTheDocument();
  });

  it("keeps context and output assumptions while each model keeps its own cache hit rate", async () => {
    const user = userEvent.setup();
    const { router } = renderApp(
      "/calculator/?model=deepseek/deepseek-flash&cmp=minimax%2FMiniMax-M3",
    );
    await screen.findAllByText("Session total");
    const deepseekHit = screen.getByRole("spinbutton", { name: "Cache hit rate for DeepSeek V4.1 Flash (%)" });
    expect(deepseekHit).toHaveValue(99);
    fireEvent.change(deepseekHit, { target: { value: "99.1" } });
    fireEvent.change(screen.getByLabelText("Context (K tokens)"), { target: { value: "442" } });
    await user.click(screen.getByRole("button", { name: "Steps / 1M out" }));
    fireEvent.change(screen.getByLabelText("Output per step"), { target: { value: "410" } });

    const comparison = screen.getByRole("region", { name: "Model comparison" });
    const row = within(comparison).getByText("MiniMax-M3").closest("li") as HTMLElement;
    await user.click(row);
    await waitFor(() =>
      expect(router.state.location.search).toContain("model=minimax%2FMiniMax-M3"),
    );
    expect(screen.getByLabelText("Context (K tokens)")).toHaveValue(442);
    expect(screen.getByLabelText("Output per step")).toHaveValue(410);
    // The newly current model gets its own catalog average, not DeepSeek's override.
    const minimaxHit = screen.getByRole("spinbutton", { name: "Cache hit rate for MiniMax-M3 (%)" });
    expect(minimaxHit).toHaveValue(80);
    const effective = screen.getByText("Effective prices").closest('[data-slot="card"]') as HTMLElement;
    expect(within(effective).getByText("80%")).toBeInTheDocument();
    // Switching back restores DeepSeek's per-model override.
    const activeComparison = screen.getByRole("region", { name: "Model comparison" });
    await waitFor(() => {
      expect(within(activeComparison).getByText("DeepSeek V4.1 Flash")).toBeInTheDocument();
    });
    const deepseekRow = within(activeComparison).getByText("DeepSeek V4.1 Flash").closest("li") as HTMLElement;
    await user.click(deepseekRow);
    await waitFor(() =>
      expect(router.state.location.search).toContain("model=deepseek%2Fdeepseek-flash"),
    );
    expect(screen.getByRole("spinbutton", { name: "Cache hit rate for DeepSeek V4.1 Flash (%)" })).toHaveValue(99.1);
  });

  it("reconciles the 229-step off-peak screenshot totals and round-trips start/steps through the URL", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    fireEvent.change(screen.getByLabelText("Context (K tokens)"), { target: { value: "722.862904" } });
    fireEvent.change(screen.getByLabelText("Start context (K)"), { target: { value: "163.624904" } });
    fireEvent.change(screen.getByLabelText("Run steps"), { target: { value: "229" } });
    fireEvent.change(
      screen.getByRole("spinbutton", { name: "Cache hit rate for DeepSeek V4.1 Flash (%)" }),
      { target: { value: "99.112232" } },
    );
    fireEvent.change(screen.getByLabelText("Output per step"), { target: { value: "2.442087" } });
    expect((await screen.findAllByText(/over 229 steps/)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("¥5.142")).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("Context 163.6K → 722.9K, avg 442.0K")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("99.11%").length).toBeGreaterThan(0);
    await waitFor(() => {
      const search = new URLSearchParams(router.state.location.search);
      expect(search.get("start")).toBe("163.624904");
      expect(search.get("steps")).toBe("229");
    });

    await user.click(screen.getByLabelText("Display currency"));
    await user.click(await screen.findByRole("option", { name: "$ USD" }));
    expect((await screen.findAllByText("$0.766")).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Display currency")).toHaveTextContent("$ USD");
    expect(screen.getByText(/Daily reference rates 2026-12-20/)).toBeInTheDocument();
    expect(screen.getByText(/exchangerate-api.com/)).toBeInTheDocument();
  });

  it("selects DeepSeek Flash as the default model on the bare comparator route", async () => {
    const { router } = renderApp("/calculator/");
    await screen.findAllByText("Session total");
    await waitFor(() =>
      expect(router.state.location.search).toContain("model=deepseek%2Fdeepseek-flash"),
    );
    expect(screen.getByLabelText("Time-of-day pricing")).toHaveTextContent(/off-peak/);
    const effective = screen.getByText("Effective prices").closest('[data-slot="card"]') as HTMLElement;
    expect(within(effective).getByText("DeepSeek V4.1 Flash")).toBeInTheDocument();
  });

  it("defaults to the model's native currency, shows symbolic currency options, and edits the FX rate with reset", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    expect(screen.getByLabelText("Display currency")).toHaveTextContent("¥ CNY");
    const rate = screen.getByLabelText("USD → CNY rate");
    expect(rate).toHaveValue(6.713517);
    expect(screen.getByText(/Daily reference rates 2026-12-20/)).toBeInTheDocument();
    expect((await screen.findAllByText("¥0.946")).length).toBeGreaterThan(0);

    await user.click(screen.getByLabelText("Display currency"));
    await user.click(await screen.findByRole("option", { name: "$ USD" }));
    expect((await screen.findAllByText("$0.141")).length).toBeGreaterThan(0);
    const pairRate = screen.getByLabelText("CNY → USD rate");
    expect(pairRate).toHaveValue(0.1489532238);
    fireEvent.change(pairRate, { target: { value: "0.15" } });
    expect((await screen.findAllByText("$0.142")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Reset exchange rate" })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toContain("fx=0.15"));

    await user.click(screen.getByRole("button", { name: "Reset exchange rate" }));
    expect((await screen.findAllByText("$0.141")).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("CNY → USD rate")).toHaveValue(0.1489532238);

    await user.click(screen.getByLabelText("Display currency"));
    await user.click(await screen.findByRole("option", { name: "€ EUR" }));
    expect((await screen.findAllByText("€0.132")).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Display currency")).toHaveTextContent("€ EUR");
    expect(screen.getByLabelText("CNY → EUR rate")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset exchange rate" })).not.toBeInTheDocument();
  });

  it("switches models and time-of-day tiers inside the effective prices carousel", async () => {
    const user = userEvent.setup();
    const { router } = renderApp(
      "/calculator/?model=deepseek/deepseek-flash&cmp=minimax%2FMiniMax-M3",
    );
    await screen.findAllByText("Session total");
    const card = screen.getByTestId("effective-prices-carousel");
    expect(within(card).getAllByText("DeepSeek V4.1 Flash").length).toBeGreaterThan(0);
    expect(within(card).getByText("1/2")).toBeInTheDocument();
    // Carousel next advances to the compared peer.
    await user.click(within(card).getByRole("button", { name: "Next model" }));
    expect(within(card).getAllByText("MiniMax-M3").length).toBeGreaterThan(0);
    expect(within(card).getByText("2/2")).toBeInTheDocument();
    expect(within(card).getByRole("spinbutton", { name: "Cache hit rate for MiniMax-M3 (%)" })).toHaveValue(80);
    // Card time-tier toggle switches the active model's tier.
    await user.click(within(card).getByRole("tab", { name: /DeepSeek V4.1 Flash/ }));
    const peakToggle = within(card).getByRole("button", { name: /Peak/ });
    await user.click(peakToggle);
    await waitFor(() => expect(router.state.location.search).toContain("tt=peak"));
    expect(within(card).getByRole("button", { name: /Peak/ })).toHaveAttribute("aria-pressed", "true");
    // Card-level hit rate is independent per model and resets to model default.
    const hit = within(card).getByRole("spinbutton", { name: "Cache hit rate for DeepSeek V4.1 Flash (%)" });
    expect(hit).toHaveValue(99);
    fireEvent.change(hit, { target: { value: "75" } });
    expect(within(card).getByText("75%")).toBeInTheDocument();
    expect(hit).toHaveValue(75);
    await user.click(within(card).getByRole("button", { name: "Reset to model default" }));
    expect(hit).toHaveValue(99);
  });

  it("renders the localized docs page with artifact links, creator marks and WebMCP section", async () => {
    renderApp("/docs/?lang=zh-CN");
    expect(await screen.findByRole("heading", { level: 1, name: "文档" })).toBeInTheDocument();
    expect(screen.getByText("常用链接")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /models\.json/ }).length).toBeGreaterThan(0);
    expect(screen.getByText("search_models")).toBeInTheDocument();
    expect(document.querySelectorAll("#docs-marks .model-icon").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("#docs-agents .model-icon").length).toBeGreaterThan(0);
  });

  it("uses each model's avgCacheHitRatePct as its default cache hit rate", async () => {
    renderApp("/calculator/?model=deepseek/deepseek-flash&cmp=minimax%2FMiniMax-M3");
    await screen.findAllByText("Session total");
    expect(screen.getByRole("spinbutton", { name: "Cache hit rate for DeepSeek V4.1 Flash (%)" })).toHaveValue(99);
    const comparison = screen.getByRole("region", { name: "Model comparison" });
    const minimaxRow = within(comparison).getByText("MiniMax-M3").closest("li") as HTMLElement;
    expect(within(minimaxRow).getAllByText("80%").length).toBeGreaterThan(0);
    expect(within(minimaxRow).getByText("Cache hit rate %")).toBeInTheDocument();
  });

  it("draws both official DeepSeek time-of-day price lines and highlights the selected tier", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    const chart = await screen.findByRole("img", { name: /Cumulative session cost curves for/ });
    const lines = [...chart.querySelectorAll<SVGPathElement>(".cost-line")];
    expect(lines).toHaveLength(2);
    expect(lines.filter((line) => line.dataset.dashed === "false")).toHaveLength(1);
    expect(lines.filter((line) => line.dataset.dashed === "true")).toHaveLength(1);
    expect(chart.parentElement?.textContent).toContain("off-peak");
    expect(chart.parentElement?.textContent).toContain("Peak ×2");
    const selected = lines.find((line) => line.dataset.dashed === "false");
    const other = lines.find((line) => line.dataset.dashed === "true");
    expect(selected).toHaveAttribute("data-tier-id", "off-peak");
    expect(other).toHaveAttribute("data-tier-id", "peak");

    await user.click(screen.getByLabelText("Time-of-day pricing"));
    await user.click(await screen.findByRole("option", { name: /Peak/ }));
    await waitFor(() => {
      const next = [...screen.getByRole("img", { name: /Cumulative session cost curves for/ }).querySelectorAll<SVGPathElement>(".cost-line")];
      expect(next.find((line) => line.dataset.dashed === "false")).toHaveAttribute("data-tier-id", "peak");
      expect(next.find((line) => line.dataset.dashed === "true")).toHaveAttribute("data-tier-id", "off-peak");
    });
  });

  it("zooms, pans and resets the detail price explorer with an adaptive y-axis", async () => {
    const user = userEvent.setup();
    renderApp("/models/deepseek/deepseek-flash/");
    await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" });
    const panel = document.querySelector<HTMLElement>(".price-explorer") as HTMLElement;
    const chart = within(panel).getByRole("img", {
      name: /Cumulative cost from 0 to 1\.0M context tokens in CNY/,
    });
    const viewWidth = Number(chart.getAttribute("viewBox")?.split(" ")[2] ?? 720);
    const viewHeight = Number(chart.getAttribute("viewBox")?.split(" ")[3] ?? 300);
    stubChartRect(chart, viewWidth, viewHeight);

    const readView = () => ({
      min: Number(chart.getAttribute("data-view-min")),
      max: Number(chart.getAttribute("data-view-max")),
      yMin: Number(chart.getAttribute("data-y-min")),
      yMax: Number(chart.getAttribute("data-y-max")),
      leftLabel: chart.querySelector("text:last-of-type")?.textContent ?? "",
    });
    const full = readView();
    expect(full.min).toBe(0);
    expect(full.max).toBeCloseTo(1048.576, 2);
    expect(full.yMax).toBeGreaterThan(full.yMin);

    const reset = within(panel).getByRole("button", { name: "Reset zoom" });
    const zoomIn = within(panel).getByRole("button", { name: "Zoom in" });
    const zoomOut = within(panel).getByRole("button", { name: "Zoom out" });
    expect(reset).toBeDisabled();
    expect(zoomOut).toBeDisabled();

    await user.click(zoomIn);
    const zoomed = readView();
    expect(zoomed.max - zoomed.min).toBeLessThan((full.max - full.min) * 0.9);
    expect(reset).toBeEnabled();
    expect(zoomOut).toBeEnabled();
    expect(zoomed.yMax).not.toBeCloseTo(full.yMax, 6);
    const xLabels = [...chart.querySelectorAll("text")].map((node) => node.textContent);
    expect(xLabels).toContain(formatTokens(zoomed.min * 1000));
    expect(xLabels.some((label) => label === formatTokens(zoomed.max * 1000))).toBe(true);

    await user.click(reset);
    expect(readView()).toMatchObject({ min: 0, max: full.max, yMin: full.yMin, yMax: full.yMax });
    expect(reset).toBeDisabled();

    // Wheel zoom anchors at the pointer and is cancelable.
    const wheel = new WheelEvent("wheel", { deltaY: -80, clientX: viewWidth / 2, bubbles: true, cancelable: true });
    act(() => {
      chart.dispatchEvent(wheel);
    });
    expect(wheel.defaultPrevented).toBe(true);
    const wheelView = readView();
    expect(wheelView.max - wheelView.min).toBeLessThan(full.max * 0.95);

    // Dragging left pans the visible window to the right.
    act(() => {
      fireEvent.pointerDown(chart, { pointerId: 1, pointerType: "mouse", button: 0, clientX: viewWidth / 2, clientY: 120 });
      fireEvent.pointerMove(chart, { pointerId: 1, pointerType: "mouse", clientX: viewWidth / 2 - 80, clientY: 120 });
      fireEvent.pointerUp(chart, { pointerId: 1, pointerType: "mouse", clientX: viewWidth / 2 - 80, clientY: 120 });
    });
    const panned = readView();
    expect(panned.min).toBeGreaterThan(wheelView.min);
    expect(panned.max - panned.min).toBeCloseTo(wheelView.max - wheelView.min, 3);

    // A tap (no drag) selects the context under the pointer rather than panning.
    const contextInput = within(panel).getByLabelText("Context (K tokens)") as HTMLInputElement;
    const beforeTap = contextInput.value;
    const midPlotX = 74 + (viewWidth - 74 - 18) * 0.5;
    act(() => {
      fireEvent.pointerDown(chart, { pointerId: 2, pointerType: "mouse", button: 0, clientX: midPlotX, clientY: 120 });
      fireEvent.pointerUp(chart, { pointerId: 2, pointerType: "mouse", clientX: midPlotX, clientY: 120 });
    });
    expect(contextInput.value).not.toBe(beforeTap);
    const tapValue = Number(contextInput.value);
    expect(tapValue).toBeGreaterThanOrEqual(panned.min - 0.2);
    expect(tapValue).toBeLessThanOrEqual(panned.max + 0.2);

    // Two-pointer pinch zooms around the midpoint.
    await user.click(reset);
    const beforePinch = readView();
    act(() => {
      fireEvent.pointerDown(chart, { pointerId: 3, pointerType: "touch", clientX: 260, clientY: 120 });
      fireEvent.pointerDown(chart, { pointerId: 4, pointerType: "touch", clientX: 460, clientY: 120 });
      fireEvent.pointerMove(chart, { pointerId: 4, pointerType: "touch", clientX: 560, clientY: 120 });
      fireEvent.pointerUp(chart, { pointerId: 3, pointerType: "touch", clientX: 260, clientY: 120 });
      fireEvent.pointerUp(chart, { pointerId: 4, pointerType: "touch", clientX: 560, clientY: 120 });
    });
    const pinched = readView();
    expect(pinched.max - pinched.min).toBeCloseTo((beforePinch.max - beforePinch.min) * (200 / 300), 2);
  });

  it("zooms and pans the comparator cost curve and refits its y-axis", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash&cmp=minimax%2FMiniMax-M3");
    await screen.findAllByText("Session total");
    const chart = await screen.findByRole("img", { name: /Cumulative session cost curves for/ });
    const viewWidth = Number(chart.getAttribute("viewBox")?.split(" ")[2] ?? 680);
    const viewHeight = Number(chart.getAttribute("viewBox")?.split(" ")[3] ?? 240);
    stubChartRect(chart, viewWidth, viewHeight);
    const curveCard = chart.closest('[data-slot="card"]') as HTMLElement;
    const readView = () => ({
      min: Number(chart.getAttribute("data-view-min")),
      max: Number(chart.getAttribute("data-view-max")),
      yMin: Number(chart.getAttribute("data-y-min")),
      yMax: Number(chart.getAttribute("data-y-max")),
    });
    const full = readView();
    expect(full.min).toBe(0);
    expect(full.max).toBeGreaterThan(0);
    expect(full.yMax).toBeGreaterThan(full.yMin);

    await user.click(within(curveCard).getByRole("button", { name: "Zoom in" }));
    const zoomed = readView();
    expect(zoomed.max - zoomed.min).toBeCloseTo((full.max - full.min) * 0.75, 2);
    expect(zoomed.yMax).toBeLessThan(full.yMax);
    expect(chart.getAttribute("aria-label")).toMatch(/from .* to .* context tokens/);

    act(() => {
      fireEvent.pointerDown(chart, { pointerId: 1, pointerType: "mouse", button: 0, clientX: viewWidth / 2, clientY: 120 });
      fireEvent.pointerMove(chart, { pointerId: 1, pointerType: "mouse", clientX: viewWidth / 2 - 60, clientY: 120 });
      fireEvent.pointerUp(chart, { pointerId: 1, pointerType: "mouse", clientX: viewWidth / 2 - 60, clientY: 120 });
    });
    const panned = readView();
    expect(panned.min).toBeGreaterThan(zoomed.min);
    expect(panned.max - panned.min).toBeCloseTo(zoomed.max - zoomed.min, 3);

    await user.click(within(curveCard).getByRole("button", { name: "Reset zoom" }));
    expect(readView()).toMatchObject(full);
  });

  it("overlays both time-of-day price lines in the detail price explorer", async () => {
    const user = userEvent.setup();
    renderApp("/models/deepseek/deepseek-flash/");
    await screen.findByRole("heading", { level: 1, name: "DeepSeek V4.1 Flash" });
    const panel = document.querySelector<HTMLElement>(".price-explorer") as HTMLElement;
    const chart = within(panel).getByRole("img", { name: /Cumulative cost from 0 to 1\.0M context tokens in CNY/ });
    const lines = [...chart.querySelectorAll<SVGPathElement>(".cost-line")];
    expect(lines).toHaveLength(2);
    expect(lines.filter((line) => line.dataset.dashed === "true")).toHaveLength(1);
    expect(within(panel).getByTestId("explorer-tier-legend").textContent).toContain("off-peak");
    expect(within(panel).getByTestId("explorer-tier-legend").textContent).toContain("Peak ×2");

    await user.click(within(panel).getByLabelText("Time-of-day pricing"));
    await user.click(await screen.findByRole("option", { name: /Peak/ }));
    await waitFor(() => {
      const next = [...within(panel).getByRole("img", { name: /Cumulative cost from 0 to/ }).querySelectorAll<SVGPathElement>(".cost-line")];
      expect(next.find((line) => line.dataset.dashed === "false")).toHaveAttribute("data-tier-id", "peak");
      expect(next.find((line) => line.dataset.dashed === "true")).toHaveAttribute("data-tier-id", "off-peak");
    });
  });

  it("draws every compared model as a distinct colored curve with a matching legend", async () => {
    renderApp(
      "/calculator/?model=deepseek/deepseek-flash&cmp=minimax%2FMiniMax-M3&cmp=abacus%2FMiniMaxAI%2FMiniMax-M3",
    );
    await screen.findAllByText("Session total");
    const chart = await screen.findByRole("img", { name: /Cumulative session cost curves for/ });
    expect(chart).toHaveAttribute("aria-label", expect.stringContaining("MiniMax-M3"));
    expect(chart).toHaveAttribute("aria-label", expect.stringContaining("MiniMax M3 (Abacus)"));
    const lines = [...chart.querySelectorAll<SVGPathElement>(".cost-line")];
    // DeepSeek contributes two time-of-day curves (off-peak solid + peak dashed);
    // the two peers contribute one curve each.
    expect(lines).toHaveLength(4);
    expect(lines.filter((line) => line.dataset.dashed === "true")).toHaveLength(1);
    expect(lines.filter((line) => line.dataset.tierId === "peak")).toHaveLength(1);
    const colors = lines.map((line) => line.style.stroke);
    expect(new Set(colors).size).toBe(3);
    expect(colors).toEqual(expect.arrayContaining(["var(--brand)", "var(--comparison-1)", "var(--comparison-2)"]));

    const comparison = screen.getByRole("region", { name: "Model comparison" });
    const markers = [...comparison.querySelectorAll<HTMLElement>("[data-series-color]")];
    expect(markers.map((marker) => marker.getAttribute("data-series-color"))).toEqual(["0", "1", "2"]);
    expect(markers.map((marker) => marker.style.backgroundColor)).toEqual(
      expect.arrayContaining(["var(--brand)", "var(--comparison-1)", "var(--comparison-2)"]),
    );
    expect(comparison.querySelectorAll("picture.model-icon").length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText("DeepSeek V4.1 Flash").length).toBeGreaterThan(0);
    const curveCard = chart.closest('[data-slot="card"]') as HTMLElement;
    expect(curveCard.querySelectorAll("picture.model-icon").length).toBeGreaterThanOrEqual(4);
  });
});

describe("calculator custom models", () => {
  it("creates, edits and persists a versioned custom model", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();

    await user.click(screen.getByRole("button", { name: "New custom model" }));
    const name = await screen.findByLabelText("Display name");
    expect(name).toHaveValue("Custom model 1");
    await user.clear(name);
    await user.type(name, "My Custom Model");

    await waitFor(() => {
      const raw = JSON.parse(localStorage.getItem(CUSTOM_STORAGE_KEY) as string);
      expect(raw.format).toBe(CUSTOM_SET_FORMAT);
      expect(raw.version).toBe(1);
      expect(raw.models[0].displayName).toBe("My Custom Model");
    });
    expect(screen.getByText("Selected: custom:custom-model-1")).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.search).toContain("model=custom%3Acustom-model-1");
      expect(router.state.location.search).toContain("cfg=");
    });
  });

  it("restores a saved custom model from localStorage and selects it", async () => {
    const model = newCustomModel(
      { id: "stored-model", displayName: "Stored model", input: 2, output: 8, cacheRead: 0.2 },
      [],
    );
    saveCustomModels([model]);

    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    await user.click(screen.getByRole("button", { name: /^Stored model/ }));

    expect(await screen.findByLabelText("Display name")).toHaveValue("Stored model");
    expect(screen.getByText("Selected: custom:stored-model")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toContain("cfg="));
  });

  it("clones a catalog model and saves price edits", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();

    await user.click(screen.getByRole("button", { name: "Clone as custom model" }));
    const input = await screen.findByLabelText("Input (uncached)");
    expect(input).toHaveValue(1);
    await user.clear(input);
    await user.type(input, "9");

    await waitFor(() => {
      const raw = JSON.parse(localStorage.getItem(CUSTOM_STORAGE_KEY) as string);
      expect(raw.models[0].input).toBe(9);
    });
    expect(screen.getByLabelText("Display name")).toHaveValue("DeepSeek V4.1 Flash (custom)");
    await waitFor(() =>
      expect(router.state.location.search).toContain("model=custom%3Adeepseek-v4-1-flash-custom"),
    );
  });

  it("adds tiers and clamps multiplier inputs", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    await user.click(screen.getByRole("button", { name: "New custom model" }));

    const multiplier = await screen.findByLabelText("Input ×");
    await user.clear(multiplier);
    await user.type(multiplier, "0.5");
    await user.click(screen.getByRole("button", { name: "Add tier" }));
    expect(screen.getByLabelText("Input ×")).toHaveValue(1);

    expect(await screen.findByLabelText("Min context (K)")).toHaveValue(300);
    expect(screen.getByLabelText("Input / 1M")).toHaveValue(2);
    expect(screen.getByLabelText("Output / 1M")).toHaveValue(8);
    await waitFor(() => {
      const raw = JSON.parse(localStorage.getItem(CUSTOM_STORAGE_KEY) as string);
      expect(raw.models[0].tiers[0].minContextTokens).toBe(300_000);
    });
  });

  it("imports a single model from pasted JSON and rejects malformed input", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    const textarea = screen.getByLabelText("Paste model or catalog JSON");

    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          id: "pasted",
          provider: "demo",
          displayName: "Pasted model",
          input: 1,
          output: 2,
        }),
      },
    });
    await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));
    expect(await screen.findByText(/Imported 1 model/)).toBeInTheDocument();
    expect(await screen.findByLabelText("Display name")).toHaveValue("Pasted model");
    expect(screen.getByText("Selected: custom:pasted")).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "{broken" } });
    await user.click(screen.getByRole("button", { name: "Import pasted JSON" }));
    expect(await screen.findByText(/Import failed:/)).toBeInTheDocument();
    expect(screen.getByText("Comparator error")).toBeInTheDocument();
  });

  it("imports a full catalog file and makes its models searchable", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();

    const entries = Array.from({ length: 201 }, (_, index) => ({
      provider: "imported",
      id: "m-" + index,
      displayName: "Imported " + index,
      pricing: { baseline: { input: 1, output: 2 }, tiers: [] },
    }));
    const file = new File([JSON.stringify({ models: entries })], "catalog.json", {
      type: "application/json",
    });
    await user.upload(screen.getByLabelText("Import JSON file"), file);
    expect(await screen.findByText(/Imported a catalog with 201 models/)).toBeInTheDocument();

    const search = screen.getByLabelText("Search models for the comparator");
    await user.click(search);
    await user.type(search, "Imported 200");
    const option = await screen.findByRole("button", { name: /Imported 200/ });
    await user.click(option);
    expect(await screen.findByLabelText("Display name")).toHaveValue("Imported 200");
    expect(screen.getByText("Selected: custom:m-200")).toBeInTheDocument();
  });

  it("opens a cfg= share link and warns on a malformed cfg value", async () => {
    const model = newCustomModel(
      { id: "shared-model", displayName: "Shared model", input: 3, output: 6, cacheRead: 0.3 },
      [],
    );
    const cfg = encodeShareConfig(model);
    const first = renderApp("/calculator/?model=custom:shared-model&cfg=" + cfg);
    await first.findAllByText("Session total");
    openCalculatorLibrary();
    expect(await screen.findByText("Selected: custom:shared-model")).toBeInTheDocument();
    expect(await screen.findByLabelText("Display name")).toHaveValue("Shared model");
    first.unmount();

    const second = renderApp("/calculator/?cfg=not-base64!");
    expect(await screen.findByText(/not a valid configuration/)).toBeInTheDocument();
    await waitFor(
      () => expect(second.router.state.location.search).not.toContain("cfg=not-base64"),
      { timeout: 1000 },
    );
    expect(screen.getByText(/not a valid configuration/)).toBeInTheDocument();
  });

  it("falls back to a valid cfg model when the requested catalog model is unavailable", async () => {
    const model = newCustomModel(
      { id: "shared-fallback", displayName: "Shared fallback", input: 5, output: 10, cacheRead: 0.5 },
      [],
    );
    const cfg = encodeShareConfig(model);
    const { router } = renderApp("/calculator/?model=deepseek/missing-model&cfg=" + cfg);
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    expect(await screen.findByText("Selected: custom:shared-fallback")).toBeInTheDocument();
    expect(await screen.findByLabelText("Display name")).toHaveValue("Shared fallback");
    await waitFor(() =>
      expect(router.state.location.search).toContain("model=custom%3Ashared-fallback"),
    );
  });

  it("selects the first saved custom model by default on /calculator/ like v1", async () => {
    const stored = newCustomModel(
      { id: "first-saved", displayName: "First saved", input: 7, output: 14, cacheRead: 0.7 },
      [],
    );
    saveCustomModels([stored]);
    const { router } = renderApp("/calculator/");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    expect(await screen.findByText("Selected: custom:first-saved")).toBeInTheDocument();
    expect(await screen.findByLabelText("Display name")).toHaveValue("First saved");
    await waitFor(() =>
      expect(router.state.location.search).toContain("model=custom%3Afirst-saved"),
    );
  });

  it("keeps no selection after deleting the last custom model like v1", async () => {
    const model = newCustomModel({ id: "only-one", displayName: "Only one" }, []);
    saveCustomModels([model]);
    const user = userEvent.setup();
    renderApp("/calculator/?model=custom:only-one");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    await screen.findByLabelText("Display name");

    await user.click(screen.getByRole("button", { name: "Delete custom model" }));
    expect(await screen.findByText(/Custom model deleted/)).toBeInTheDocument();
    expect(screen.queryByText(/Selected:/)).not.toBeInTheDocument();
    expect(screen.getByText("Choose a model to begin.")).toBeInTheDocument();
  });

  it("clears the storage notice after a later save succeeds", async () => {
    const user = userEvent.setup();
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    const spy = vi.spyOn(Storage.prototype, "setItem");
    spy.mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    await user.click(screen.getByRole("button", { name: "New custom model" }));
    expect(await screen.findByText(/blocked site storage/)).toBeInTheDocument();
    spy.mockRestore();

    const name = screen.getByLabelText("Display name");
    await user.clear(name);
    await user.type(name, "Saved again");
    await waitFor(() => expect(screen.queryByText(/blocked site storage/)).not.toBeInTheDocument());
  });

  it("deletes a custom model and clears its stored payload", async () => {
    const model = newCustomModel({ id: "delete-me", displayName: "Delete me" }, []);
    saveCustomModels([model]);
    const user = userEvent.setup();
    renderApp("/calculator/?model=custom:delete-me");
    await screen.findAllByText("Session total");
    openCalculatorLibrary();
    await screen.findByLabelText("Display name");

    await user.click(screen.getByRole("button", { name: "Delete custom model" }));
    await waitFor(() => {
      const raw = JSON.parse(localStorage.getItem(CUSTOM_STORAGE_KEY) as string);
      expect(raw.models).toEqual([]);
    });
  });

  it("copies a share URL inside the URL budget", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    renderApp("/calculator/?model=deepseek/deepseek-flash");
    await screen.findAllByText("Session total");

    await user.click(screen.getByRole("button", { name: "Copy share URL" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const url = writeText.mock.calls[0][0] as string;
    expect(url).toContain("/calculator/?");
    expect(url).toContain("model=deepseek%2Fdeepseek-flash");
    expect(url.length).toBeLessThanOrEqual(MAX_SHARE_URL_LENGTH);
    expect(await screen.findByText(/Share URL copied/)).toBeInTheDocument();
  });
});
