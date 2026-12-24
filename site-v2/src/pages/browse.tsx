import { CheckIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { ModelCard } from "@/components/model-card";
import { BrowseLoadingPanel, EmptyPanel, ErrorPanel } from "@/components/state-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { loadSearchIndex } from "@/data/catalog";
import type { SearchIndexRow } from "@/data/types";
import { convertCurrency } from "@/pricing/pricing";
import { useI18n } from "@/i18n";
import { formatCount, formatTokens } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

const ALL = "all";
const DEFAULT_SORT = "newest";

type GroupMode =
  | "vendor"
  | "provider"
  | "kind"
  | "modality"
  | "month"
  | "letter"
  | "family"
  | "price"
  | "context";
type SortMode =
  | "newest"
  | "oldest"
  | "name"
  | "context"
  | "contextAsc"
  | "input"
  | "output"
  | "provider"
  | "vendor";
type CapabilityFilter =
  | "reasoning"
  | "tools"
  | "vision"
  | "structured"
  | "web"
  | "system"
  | "midSystem"
  | "effort"
  | "open"
  | "tiers"
  | "time";

const GROUP_MODES: GroupMode[] = [
  "vendor",
  "provider",
  "kind",
  "modality",
  "month",
  "letter",
  "family",
  "price",
  "context",
];
const SORT_MODES: SortMode[] = [
  "newest",
  "oldest",
  "name",
  "context",
  "contextAsc",
  "input",
  "output",
  "provider",
  "vendor",
];
const MODALITY_ORDER = ["text", "image", "audio", "video", "pdf"];
const PRICE_LIMITS = ["1", "5", "10"];
const CONTEXT_LIMITS = ["32000", "128000", "262144", "1048576"];

interface ModelGroup {
  id: string;
  key: string;
  label: string;
  order: number;
  rows: SearchIndexRow[];
}

function compareNullable(a: number | null | undefined, b: number | null | undefined): number {
  const left = typeof a === "number" && Number.isFinite(a) ? a : null;
  const right = typeof b === "number" && Number.isFinite(b) ? b : null;
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right;
}

function sortedModalities(list: string[] | undefined): string[] {
  const unique = [...new Set((list || []).filter((value) => typeof value === "string" && value))];
  return unique.sort(
    (a, b) => MODALITY_ORDER.indexOf(a) - MODALITY_ORDER.indexOf(b) || a.localeCompare(b),
  );
}

function inputModalities(row: SearchIndexRow): string[] {
  return row.modalities?.input?.length ? row.modalities.input : ["text"];
}

function outputModalities(row: SearchIndexRow): string[] {
  return row.modalities?.output?.length ? row.modalities.output : ["text"];
}

function modalityKey(row: SearchIndexRow): string {
  return sortedModalities(outputModalities(row)).join("+") || "__unknown";
}

function priceInUsd(row: SearchIndexRow, value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return convertCurrency(value, row.pricing?.currency || "USD", "USD");
}

function pricedAt(row: SearchIndexRow): number | null {
  if (!row.pricing) return null;
  const input = priceInUsd(row, row.pricing.input);
  const output = priceInUsd(row, row.pricing.output);
  if (input == null && output == null) return null;
  return Math.max(input ?? 0, output ?? 0);
}

function hasCapability(row: SearchIndexRow, capability: CapabilityFilter): boolean {
  if (capability === "vision") return inputModalities(row).includes("image");
  if (capability === "tiers") return (row.pricing?.tierCount ?? 0) > 0;
  if (capability === "time") return (row.pricing?.timeTierCount ?? 0) > 0;
  const flags = new Set(row.capabilities || []);
  if (capability === "reasoning") return flags.has("reasoning");
  if (capability === "tools") return flags.has("toolCall");
  if (capability === "structured") return flags.has("structuredOutput");
  if (capability === "web") return flags.has("webSearch");
  if (capability === "system") return flags.has("systemMessages");
  if (capability === "midSystem") return flags.has("midConversationSystemMessages");
  if (capability === "effort") return flags.has("reasoningEffort");
  if (capability === "open") return flags.has("openWeights");
  return false;
}

function filterRows(
  rows: SearchIndexRow[],
  filters: {
    query: string;
    kind: string;
    vendor: string;
    provider: string;
    input: string;
    output: string;
    capability: string;
    maxPrice: string;
    minContext: string;
  },
): SearchIndexRow[] {
  const needle = filters.query.trim().toLowerCase();
  const priceLimit = filters.maxPrice !== ALL ? Number(filters.maxPrice) : null;
  const minContext = filters.minContext !== ALL ? Number(filters.minContext) : null;
  return rows.filter((row) => {
    if (filters.kind !== ALL && row.kind !== filters.kind) return false;
    if (filters.vendor !== ALL && (row.vendor || "") !== filters.vendor) return false;
    if (filters.provider !== ALL && row.provider !== filters.provider) return false;
    if (filters.input !== ALL && !inputModalities(row).includes(filters.input)) return false;
    if (filters.output !== ALL && !outputModalities(row).includes(filters.output)) return false;
    if (
      filters.capability !== ALL &&
      !hasCapability(row, filters.capability as CapabilityFilter)
    ) {
      return false;
    }
    if (filters.maxPrice !== ALL) {
      const price = pricedAt(row);
      if (price === null) return false;
      if (filters.maxPrice === "free" ? price !== 0 : price > (priceLimit ?? 0)) return false;
    }
    if (minContext !== null && (row.contextWindow ?? 0) < minContext) return false;
    if (!needle) return true;
    return [
      row.displayName,
      row.id,
      row.provider,
      row.vendor || "",
      row.family || "",
      row.kind,
      ...inputModalities(row),
      ...outputModalities(row),
      ...(row.capabilities || []),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

function sortRows(rows: SearchIndexRow[], sort: SortMode): SearchIndexRow[] {
  const sorted = [...rows];
  const byName = (a: SearchIndexRow, b: SearchIndexRow) =>
    a.displayName.localeCompare(b.displayName) || a.provider.localeCompare(b.provider);
  sorted.sort((a, b) => {
    if (sort === "provider") return a.provider.localeCompare(b.provider) || byName(a, b);
    if (sort === "vendor") return (a.vendor || "").localeCompare(b.vendor || "") || byName(a, b);
    if (sort === "context") return compareNullable(b.contextWindow, a.contextWindow) || byName(a, b);
    if (sort === "contextAsc") {
      return compareNullable(a.contextWindow, b.contextWindow) || byName(a, b);
    }
    if (sort === "input") {
      return (
        compareNullable(priceInUsd(a, a.pricing?.input), priceInUsd(b, b.pricing?.input)) ||
        byName(a, b)
      );
    }
    if (sort === "output") {
      return (
        compareNullable(priceInUsd(a, a.pricing?.output), priceInUsd(b, b.pricing?.output)) ||
        byName(a, b)
      );
    }
    if (sort === "newest" || sort === "oldest") {
      const left = a.releaseDate || "";
      const right = b.releaseDate || "";
      if (left !== right) {
        if (!left) return 1;
        if (!right) return -1;
        return sort === "newest" ? right.localeCompare(left) : left.localeCompare(right);
      }
      return byName(a, b);
    }
    return byName(a, b);
  });
  return sorted;
}

function firstGrapheme(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "#";
  return (Array.from(trimmed)[0] ?? "#").toLocaleUpperCase();
}

function priceBand(row: SearchIndexRow): { key: string; order: number } {
  const price = pricedAt(row);
  if (price === null) return { key: "unpriced", order: 5 };
  if (price === 0) return { key: "free", order: 0 };
  if (price < 1) return { key: "under1", order: 1 };
  if (price <= 5) return { key: "1to5", order: 2 };
  if (price <= 10) return { key: "5to10", order: 3 };
  return { key: "over10", order: 4 };
}

function contextBand(row: SearchIndexRow): { key: string; order: number } {
  const context = row.contextWindow;
  if (!context || context <= 0) return { key: "unknown", order: 9 };
  if (context <= 32_000) return { key: "le32k", order: 0 };
  if (context <= 128_000) return { key: "le128k", order: 1 };
  if (context <= 1_000_000) return { key: "le1m", order: 2 };
  return { key: "over1m", order: 3 };
}

function BrowseHeader() {
  const { t } = useI18n();
  return (
    <header className="space-y-1">
      <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">{t("browse.title")}</h1>
      <p className="text-muted-foreground">{t("browse.description")}</p>
    </header>
  );
}

export function BrowsePage() {
  const { t, locale } = useI18n();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const kind = params.get("kind") || ALL;
  const vendor = params.get("vendor") || ALL;
  const provider = params.get("provider") || ALL;
  const inputModality = params.get("in") || ALL;
  const outputModality = params.get("out") || ALL;
  const capability = params.get("cap") || ALL;
  const maxPrice = params.get("maxPrice") || ALL;
  const minContext = params.get("minContext") || ALL;
  const rawGroup = params.get("group") || "vendor";
  const groupMode: GroupMode = (GROUP_MODES as string[]).includes(rawGroup)
    ? (rawGroup as GroupMode)
    : "vendor";
  const rawSort = params.get("sort") || DEFAULT_SORT;
  const sort: SortMode = (SORT_MODES as string[]).includes(rawSort)
    ? (rawSort as SortMode)
    : "newest";
  const state = useAsyncData(loadSearchIndex, []);
  const [queryInput, setQueryInput] = useState(q);
  const [activeGroup, setActiveGroup] = useState<string>("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const navRef = useRef<HTMLDivElement>(null);
  const GROUP_PREVIEW_LIMIT = 12;
  const toggleGroup = (id: string) => {
    setExpandedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    setQueryInput(q);
  }, [q]);

  useEffect(() => {
    if (queryInput === q) return;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(params);
      if (queryInput) next.set("q", queryInput);
      else next.delete("q");
      next.delete("page");
      setParams(next, { replace: true });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [queryInput, q, params, setParams]);

  usePageMeta(
    q ? t("browse.searchTitle", { query: q }) : t("browse.metaTitle"),
    t("browse.metaDescription"),
  );

  const kindChips = useMemo(() => {
    const total = state.data?.models.length ?? 0;
    if (!state.data) return [{ value: ALL, label: t("browse.allKinds"), count: 0 }];
    const counts = new Map<string, number>();
    for (const row of state.data.models) counts.set(row.kind, (counts.get(row.kind) || 0) + 1);
    return [
      { value: ALL, label: t("browse.allKinds"), count: total },
      ...[...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([value, count]) => ({ value, label: value, count })),
    ];
  }, [state.data, t]);

  const optionSets = useMemo(() => {
    const models = state.data?.models ?? [];
    const vendors = [...new Set(models.map((model) => model.vendor).filter((value): value is string => Boolean(value)))].sort();
    const providers = [...new Set(models.map((model) => model.provider))].sort();
    const modalities = new Set<string>();
    for (const model of models) {
      for (const modality of [...inputModalities(model), ...outputModalities(model)]) modalities.add(modality);
    }
    return {
      vendorOptions: [
        { value: ALL, label: t("browse.allCreators") },
        ...vendors.map((value) => ({ value, label: value })),
      ],
      providerOptions: [
        { value: ALL, label: t("browse.allProviders") },
        ...providers.map((value) => ({ value, label: value })),
      ],
      modalityOptions: [
        { value: ALL, label: t("browse.allModalities") },
        ...sortedModalities([...modalities]).map((value) => ({ value, label: value })),
      ],
    };
  }, [state.data, t]);

  const capabilityOptions = useMemo(
    () => [
      { value: ALL, label: t("browse.allCapabilities") },
      { value: "reasoning", label: t("model.reasoning") },
      { value: "effort", label: t("model.reasoningEffort") },
      { value: "tools", label: t("model.toolCall") },
      { value: "vision", label: t("browse.capVision") },
      { value: "structured", label: t("model.structuredOutput") },
      { value: "web", label: t("model.webSearch") },
      { value: "system", label: t("model.systemMessages") },
      { value: "midSystem", label: t("model.midConversationSystemMessages") },
      { value: "open", label: t("model.openWeights") },
      { value: "tiers", label: t("browse.capTiered") },
      { value: "time", label: t("calc.timeOfDay") },
    ],
    [t],
  );

  const priceOptions = useMemo(
    () => [
      { value: ALL, label: t("browse.anyPrice") },
      { value: "free", label: t("browse.freePrice") },
      ...PRICE_LIMITS.map((limit) => ({ value: limit, label: "≤ $" + limit + " / 1M" })),
    ],
    [t],
  );

  const contextOptions = useMemo(
    () => [
      { value: ALL, label: t("browse.anyContext") },
      ...CONTEXT_LIMITS.map((limit) => ({
        value: limit,
        label: t("model.atLeastTokens", { tokens: formatTokens(Number(limit)) }),
      })),
    ],
    [t],
  );

  const groupOptions = useMemo(
    () => [
      { value: "vendor", label: t("browse.groupVendor") },
      { value: "provider", label: t("browse.groupProvider") },
      { value: "kind", label: t("browse.groupKind") },
      { value: "modality", label: t("browse.groupModality") },
      { value: "month", label: t("browse.groupMonth") },
      { value: "letter", label: t("browse.groupLetter") },
      { value: "family", label: t("browse.groupFamily") },
      { value: "price", label: t("browse.groupPrice") },
      { value: "context", label: t("browse.groupContext") },
    ],
    [t],
  );

  const sortOptions = useMemo(
    () => [
      { value: "newest", label: t("browse.sortNewest") },
      { value: "oldest", label: t("browse.sortOldest") },
      { value: "name", label: t("browse.sortName") },
      { value: "context", label: t("browse.sortContext") },
      { value: "contextAsc", label: t("browse.sortContextAsc") },
      { value: "input", label: t("browse.sortInput") },
      { value: "output", label: t("browse.sortOutput") },
      { value: "provider", label: t("browse.sortProvider") },
      { value: "vendor", label: t("browse.sortVendor") },
    ],
    [t],
  );

  const filtered = useMemo(() => {
    if (!state.data) return [];
    return sortRows(
      filterRows(state.data.models, {
        query: q,
        kind,
        vendor,
        provider,
        input: inputModality,
        output: outputModality,
        capability,
        maxPrice,
        minContext,
      }),
      sort,
    );
  }, [state.data, q, kind, vendor, provider, inputModality, outputModality, capability, maxPrice, minContext, sort]);

  const groups = useMemo<ModelGroup[]>(() => {
    const buckets = new Map<string, ModelGroup>();
    for (const row of filtered) {
      let key: string;
      let label = "";
      let order = 0;
      if (groupMode === "provider") {
        key = row.provider;
      } else if (groupMode === "kind") {
        key = row.kind;
      } else if (groupMode === "modality") {
        key = modalityKey(row);
        label = key === "__unknown" ? t("browse.ungrouped") : key.replace(/\+/g, ", ");
      } else if (groupMode === "month") {
        key = row.releaseDate ? row.releaseDate.slice(0, 7) : "__unknown";
      } else if (groupMode === "letter") {
        key = firstGrapheme(row.displayName);
      } else if (groupMode === "family") {
        key = row.family || "__unknown";
      } else if (groupMode === "price") {
        const band = priceBand(row);
        key = band.key;
        order = band.order;
        label =
          key === "unpriced"
            ? t("model.unpriced")
            : key === "free"
              ? t("browse.freePrice")
              : key === "under1"
                ? "< $1 / 1M"
                : key === "1to5"
                  ? "$1–5 / 1M"
                  : key === "5to10"
                    ? "$5–10 / 1M"
                    : "$10+ / 1M";
      } else if (groupMode === "context") {
        const band = contextBand(row);
        key = band.key;
        order = band.order;
        label =
          key === "unknown"
            ? t("browse.ungrouped")
            : (key === "le32k"
                ? "≤ 32K"
                : key === "le128k"
                  ? "≤ 128K"
                  : key === "le1m"
                    ? "≤ 1M"
                    : "> 1M") +
              " " +
              t("model.tokensUnit");
      } else {
        key = row.vendor || "__unknown";
      }
      let group = buckets.get(key);
      if (!group) {
        const fallbackLabel =
          key === "__unknown"
            ? groupMode === "month"
              ? t("browse.unknownDate")
              : t("browse.ungrouped")
            : key;
        group = { id: "", key, label: label || fallbackLabel, order, rows: [] };
        buckets.set(key, group);
      }
      group.rows.push(row);
    }
    const entries = [...buckets.values()];
    if (groupMode === "month") {
      entries.sort((a, b) => {
        if (a.key === "__unknown") return 1;
        if (b.key === "__unknown") return -1;
        return b.key.localeCompare(a.key);
      });
    } else if (groupMode === "price" || groupMode === "context") {
      entries.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
    } else {
      entries.sort((a, b) => {
        if (a.key === "__unknown") return 1;
        if (b.key === "__unknown") return -1;
        return a.label.localeCompare(b.label);
      });
    }
    return entries.map((group, index) => ({ ...group, id: "group-" + index }));
  }, [filtered, groupMode, t]);

  useEffect(() => {
    setActiveGroup(groups[0]?.id ?? "");
    if (groups.length === 0) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = groups[0].id;
      for (const group of groups) {
        const element = document.getElementById(group.id);
        if (element && element.getBoundingClientRect().top <= 168) current = group.id;
        else if (element) break;
      }
      setActiveGroup((previous) => (previous === current ? previous : current));
    };
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [groups]);

  const jumpTo = useCallback((id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    setActiveGroup(id);
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    const chip = navRef.current?.querySelector<HTMLElement>('[data-group="' + id + '"]');
    chip?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);

  const defaults: Record<string, string> = {
    vendor: ALL,
    provider: ALL,
    in: ALL,
    out: ALL,
    cap: ALL,
    maxPrice: ALL,
    minContext: ALL,
    sort: DEFAULT_SORT,
    group: "vendor",
  };

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === ALL || (defaults[key] && value === defaults[key])) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    next.delete("page");
    setParams(next);
  };

  const clear = () => {
    setQueryInput("");
    const next = new URLSearchParams();
    const lang = params.get("lang");
    if (lang) next.set("lang", lang);
    setParams(next);
  };

  if (state.status === "loading") {
    return (
      <div className="space-y-6">
        <BrowseHeader />
        <BrowseLoadingPanel label={t("browse.loading")} />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="space-y-6">
        <BrowseHeader />
        <ErrorPanel title={t("browse.errorTitle")} error={state.error ?? new Error("Unknown error")} onRetry={state.retry} />
      </div>
    );
  }

  const hasFilters =
    Boolean(q) ||
    kind !== ALL ||
    vendor !== ALL ||
    provider !== ALL ||
    inputModality !== ALL ||
    outputModality !== ALL ||
    capability !== ALL ||
    maxPrice !== ALL ||
    minContext !== ALL ||
    sort !== DEFAULT_SORT ||
    groupMode !== "vendor";
  const activeFilterCount = [
    vendor,
    provider,
    inputModality,
    outputModality,
    capability,
    maxPrice,
    minContext,
  ].filter((value) => value !== ALL).length;

  return (
    <div className="space-y-5">
      <BrowseHeader />

      <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start">
        <aside
          className={
            "min-w-0 " +
            (filtersOpen ? "block" : "hidden lg:block") +
            " lg:sticky lg:top-20"
          }
          aria-label={t("browse.filters")}
        >
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t("browse.filterLabel")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <FilterSelect
                id="browse-vendor"
                label={t("browse.groupVendor")}
                items={optionSets.vendorOptions}
                value={vendor}
                onChange={(value) => update("vendor", value || ALL)}
              />
              <FilterSelect
                id="browse-provider"
                label={t("browse.groupProvider")}
                items={optionSets.providerOptions}
                value={provider}
                onChange={(value) => update("provider", value || ALL)}
              />
              <FilterSelect
                id="browse-in"
                label={t("browse.inputModality")}
                items={optionSets.modalityOptions}
                value={inputModality}
                onChange={(value) => update("in", value || ALL)}
              />
              <FilterSelect
                id="browse-out"
                label={t("browse.outputModality")}
                items={optionSets.modalityOptions}
                value={outputModality}
                onChange={(value) => update("out", value || ALL)}
              />
              <FilterSelect
                id="browse-cap"
                label={t("browse.capabilityLabel")}
                items={capabilityOptions}
                value={capability}
                onChange={(value) => update("cap", value || ALL)}
              />
              <FilterSelect
                id="browse-price"
                label={t("browse.priceLabel")}
                items={priceOptions}
                value={maxPrice}
                onChange={(value) => update("maxPrice", value || ALL)}
              />
              <FilterSelect
                id="browse-context"
                label={t("browse.contextFilterLabel")}
                items={contextOptions}
                value={minContext}
                onChange={(value) => update("minContext", value || ALL)}
              />
              <Button variant="outline" className="h-10 w-full" onClick={clear} disabled={!hasFilters}>
                <XIcon aria-hidden="true" />
                {t("browse.clear")}
              </Button>
            </CardContent>
          </Card>
        </aside>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="min-w-48 flex-1">
              <InputGroupAddon className="pointer-events-none">
                <SearchIcon className="size-4" aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                aria-label={t("browse.filterLabel")}
                placeholder={t("browse.filterPlaceholder")}
                value={queryInput}
                onChange={(event) => setQueryInput(event.target.value)}
              />
            </InputGroup>
            <Select
              items={groupOptions}
              value={groupMode}
              onValueChange={(value) => update("group", value || "vendor")}
            >
              <SelectTrigger aria-label={t("browse.groupLabel")} className="h-11 w-32 sm:w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groupOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              items={sortOptions}
              value={sort}
              onValueChange={(value) => update("sort", value || DEFAULT_SORT)}
            >
              <SelectTrigger aria-label={t("browse.sortLabel")} className="h-11 w-36 sm:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sortOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              className="h-11 lg:hidden"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <SlidersHorizontalIcon aria-hidden="true" />
              {t("browse.filters")}
              {activeFilterCount > 0 ? (
                <span className="font-mono text-xs">{formatCount(activeFilterCount, locale)}</span>
              ) : null}
            </Button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("browse.kindLabel")}>
            {kindChips.map((chip) => {
              const active = chip.value === kind;
              return (
                <button
                  key={chip.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => update("kind", chip.value)}
                  className={
                    "inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors sm:h-8 " +
                    (active
                      ? "border-brand/50 bg-brand-muted text-foreground"
                      : "border-border/70 bg-background/40 text-muted-foreground hover:bg-muted/60 hover:text-foreground")
                  }
                >
                  {active ? <CheckIcon className="size-3" aria-hidden="true" /> : null}
                  <span>{chip.label}</span>
                  <span className="font-mono text-[0.65rem] opacity-70">{formatCount(chip.count, locale)}</span>
                </button>
              );
            })}
          </div>

          <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {filtered.length === 0
              ? t("browse.noMatch")
              : t("browse.showing", {
                  first: formatCount(1, locale),
                  last: formatCount(filtered.length, locale),
                  total: formatCount(filtered.length, locale),
                })}
          </p>

          {groups.length > 0 ? (
            <div
              ref={navRef}
              className="glass-panel sticky top-[4.5rem] z-30 -mx-1 rounded-xl px-2 py-1.5 md:top-[5rem]"
              role="navigation"
              aria-label={t("browse.jumpTo")}
            >
              <ScrollArea
                orientation="horizontal"
                className="w-full"
                contentClassName="flex items-center gap-1.5"
              >
                {groups.map((group) => {
                  const active = group.id === activeGroup;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      data-group={group.id}
                      onClick={() => jumpTo(group.id)}
                      aria-current={active ? "true" : undefined}
                      className={
                        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors sm:h-8 " +
                        (active
                          ? "bg-brand-muted text-foreground ring-1 ring-brand/40"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground")
                      }
                    >
                      <span className="whitespace-nowrap">{group.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">{formatCount(group.rows.length, locale)}</span>
                    </button>
                  );
                })}
              </ScrollArea>
            </div>
          ) : null}

          {groups.length > 0 ? (
            <div className="space-y-8">
              {groups.map((group) => (
                <section key={group.id} id={group.id} aria-labelledby={group.id + "-title"} className="scroll-mt-36 space-y-3">
                  <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                    <h2 id={group.id + "-title"} className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight">
                      <span className="truncate">{group.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {formatCount(group.rows.length, locale)}
                      </span>
                    </h2>
                  </div>
                  <div className="space-y-3">
                    {(expandedGroups.has(group.id)
                      ? group.rows
                      : group.rows.slice(0, GROUP_PREVIEW_LIMIT)
                    ).map((model) => (
                      <ModelCard key={model.provider + "/" + model.id} model={model} layout="row" />
                    ))}
                    {group.rows.length > GROUP_PREVIEW_LIMIT ? (
                      <button
                        type="button"
                        className="text-sm font-medium text-foreground underline-offset-2 hover:underline"
                        aria-expanded={expandedGroups.has(group.id)}
                        onClick={() => toggleGroup(group.id)}
                      >
                        {expandedGroups.has(group.id)
                          ? t("browse.showLess")
                          : t("browse.showMore")}
                      </button>
                    ) : null}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <EmptyPanel
              title={t("browse.emptyTitle")}
              action={<Button variant="outline" onClick={clear}>{t("browse.clearFilters")}</Button>}
            >
              {q ? t("browse.nothingMatched", { query: q }) : t("browse.tryKind")}
            </EmptyPanel>
          )}
        </div>
      </div>
    </div>
  );
}

function FilterSelect({
  id,
  label,
  items,
  value,
  onChange,
}: {
  id: string;
  label: string;
  items: Array<{ value: string; label: string }>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-xs text-muted-foreground">{label}</label>
      <Select items={items} value={value} onValueChange={(next) => onChange(next || items[0]?.value || ALL)}>
        <SelectTrigger id={id} aria-label={label} className="h-11 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
