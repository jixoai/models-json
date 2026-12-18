import { SearchIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { ModelCard } from "@/components/model-card";
import { BrowseLoadingPanel, EmptyPanel, ErrorPanel } from "@/components/state-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { loadSearchIndex } from "@/data/catalog";
import type { SearchIndexRow } from "@/data/types";
import { useI18n } from "@/i18n";
import { formatCount } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

const ALL = "all";

type GroupMode = "vendor" | "provider" | "kind" | "month" | "letter" | "family";
type SortMode = "name" | "newest" | "context" | "input" | "output" | "provider" | "vendor";

const GROUP_MODES: GroupMode[] = ["vendor", "provider", "kind", "month", "letter", "family"];
const SORT_MODES: SortMode[] = ["name", "newest", "context", "input", "output", "provider", "vendor"];

interface ModelGroup {
  id: string;
  key: string;
  label: string;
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

function filterRows(rows: SearchIndexRow[], query: string, kind: string): SearchIndexRow[] {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (kind !== ALL && row.kind !== kind) return false;
    if (!needle) return true;
    return (
      row.displayName.toLowerCase().includes(needle) ||
      row.id.toLowerCase().includes(needle) ||
      row.provider.toLowerCase().includes(needle) ||
      (row.vendor || "").toLowerCase().includes(needle) ||
      (row.family || "").toLowerCase().includes(needle)
    );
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
    if (sort === "input") {
      return compareNullable(a.pricing?.input, b.pricing?.input) || byName(a, b);
    }
    if (sort === "output") {
      return compareNullable(a.pricing?.output, b.pricing?.output) || byName(a, b);
    }
    if (sort === "newest") {
      const left = a.releaseDate || "";
      const right = b.releaseDate || "";
      if (left !== right) {
        if (!left) return 1;
        if (!right) return -1;
        return right.localeCompare(left);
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

function BrowseHeader() {
  const { t } = useI18n();
  return (
    <header className="max-w-3xl">
      <p className="section-label">{t("browse.label")}</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight md:text-4xl">{t("browse.title")}</h1>
      <p className="mt-2 text-muted-foreground">{t("browse.description")}</p>
    </header>
  );
}

export function BrowsePage() {
  const { t, locale } = useI18n();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const kind = params.get("kind") || ALL;
  const rawGroup = params.get("group") || "vendor";
  const groupMode: GroupMode = (GROUP_MODES as string[]).includes(rawGroup) ? (rawGroup as GroupMode) : "vendor";
  const rawSort = params.get("sort") || "name";
  const sort: SortMode = (SORT_MODES as string[]).includes(rawSort) ? (rawSort as SortMode) : "name";
  const state = useAsyncData(loadSearchIndex, []);
  const [queryInput, setQueryInput] = useState(q);
  const [activeGroup, setActiveGroup] = useState<string>("");
  const navRef = useRef<HTMLDivElement>(null);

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
      setParams(next, { replace: true, preventScrollReset: true });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [queryInput, q, params, setParams]);

  usePageMeta(
    q ? t("browse.searchTitle", { query: q }) : t("browse.metaTitle"),
    t("browse.metaDescription"),
  );

  const groupOptions = useMemo(
    () => [
      { value: "vendor", label: t("browse.groupVendor") },
      { value: "provider", label: t("browse.groupProvider") },
      { value: "kind", label: t("browse.groupKind") },
      { value: "month", label: t("browse.groupMonth") },
      { value: "letter", label: t("browse.groupLetter") },
      { value: "family", label: t("browse.groupFamily") },
    ],
    [t],
  );

  const sortOptions = useMemo(
    () => [
      { value: "name", label: t("browse.sortName") },
      { value: "newest", label: t("browse.sortNewest") },
      { value: "context", label: t("browse.sortContext") },
      { value: "input", label: t("browse.sortInput") },
      { value: "output", label: t("browse.sortOutput") },
      { value: "provider", label: t("browse.sortProvider") },
      { value: "vendor", label: t("browse.sortVendor") },
    ],
    [t],
  );

  const kinds = useMemo(() => {
    if (!state.data) return [{ value: ALL, label: t("browse.allKinds") }];
    const counts = new Map<string, number>();
    for (const row of state.data.models) counts.set(row.kind, (counts.get(row.kind) || 0) + 1);
    return [
      { value: ALL, label: t("browse.allKinds") },
      ...[...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([value, count]) => ({ value, label: value + " (" + formatCount(count, locale) + ")" })),
    ];
  }, [state.data, t, locale]);

  const filtered = useMemo(() => {
    if (!state.data) return [];
    return sortRows(filterRows(state.data.models, q, kind), sort);
  }, [state.data, q, kind, sort]);

  const groups = useMemo<ModelGroup[]>(() => {
    const buckets = new Map<string, SearchIndexRow[]>();
    for (const row of filtered) {
      let key: string;
      if (groupMode === "provider") key = row.provider;
      else if (groupMode === "kind") key = row.kind;
      else if (groupMode === "month") key = row.releaseDate ? row.releaseDate.slice(0, 7) : "__unknown";
      else if (groupMode === "letter") key = firstGrapheme(row.displayName);
      else if (groupMode === "family") key = row.family || "__unknown";
      else key = row.vendor || "__unknown";
      const list = buckets.get(key);
      if (list) list.push(row);
      else buckets.set(key, [row]);
    }
    const entries = [...buckets.entries()];
    if (groupMode === "month") {
      entries.sort((a, b) => {
        if (a[0] === "__unknown") return 1;
        if (b[0] === "__unknown") return -1;
        return b[0].localeCompare(a[0]);
      });
    } else {
      entries.sort((a, b) => {
        if (a[0] === "__unknown") return 1;
        if (b[0] === "__unknown") return -1;
        return a[0].localeCompare(b[0]);
      });
    }
    return entries.map(([key, rows], index) => ({
      id: "group-" + index,
      key,
      label:
        key === "__unknown"
          ? groupMode === "month"
            ? t("browse.unknownDate")
            : t("browse.ungrouped")
          : key,
      rows,
    }));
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

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === ALL || (key === "sort" && value === "name") || (key === "group" && value === "vendor")) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    next.delete("page");
    setParams(next, { preventScrollReset: true });
  };

  const clear = () => {
    setQueryInput("");
    const next = new URLSearchParams();
    const lang = params.get("lang");
    if (lang) next.set("lang", lang);
    setParams(next, { preventScrollReset: true });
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

  const hasFilters = Boolean(q) || kind !== ALL || sort !== "name" || groupMode !== "vendor";

  return (
    <div className="space-y-6">
      <BrowseHeader />

      <Card>
        <CardContent className="grid gap-2 p-3 md:grid-cols-[minmax(0,1fr)_10rem_11rem_11rem_auto] md:items-center">
          <InputGroup>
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
          <Select items={kinds} value={kind} onValueChange={(value) => update("kind", value || ALL)}>
            <SelectTrigger aria-label={t("browse.kindLabel")} className="h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kinds.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select items={groupOptions} value={groupMode} onValueChange={(value) => update("group", value || "vendor")}>
            <SelectTrigger aria-label={t("browse.groupLabel")} className="h-11 w-full">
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
          <Select items={sortOptions} value={sort} onValueChange={(value) => update("sort", value || "name")}>
            <SelectTrigger aria-label={t("browse.sortLabel")} className="h-11 w-full">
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
          <Button variant="ghost" className="h-11" onClick={clear} disabled={!hasFilters}>
            <XIcon aria-hidden="true" />
            {t("browse.clear")}
          </Button>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
          {filtered.length === 0
            ? t("browse.noMatch")
            : t("browse.showing", {
                first: formatCount(1, locale),
                last: formatCount(filtered.length, locale),
                total: formatCount(filtered.length, locale),
              })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("browse.groupCount", { count: formatCount(groups.length, locale) })}
        </p>
      </div>

      {groups.length > 0 ? (
        <div
          ref={navRef}
          className="glass-panel sticky top-[4.5rem] z-30 -mx-1 flex items-center gap-1.5 overflow-x-auto rounded-xl px-2 py-1.5 sm:top-[4.75rem] md:top-[5rem]"
          role="navigation"
          aria-label={t("browse.jumpTo")}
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
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors " +
                  (active
                    ? "bg-brand-muted text-foreground ring-1 ring-brand/40"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground")
                }
              >
                <span className="max-w-40 truncate">{group.label}</span>
                <span className="font-mono text-[0.65rem] opacity-70">{formatCount(group.rows.length, locale)}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {groups.length > 0 ? (
        <div className="space-y-10">
          {groups.map((group) => (
            <section key={group.id} id={group.id} aria-labelledby={group.id + "-title"} className="scroll-mt-36 space-y-3">
              <div className="flex items-baseline justify-between gap-3 border-b border-border/60 pb-2">
                <h2 id={group.id + "-title"} className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight">
                  <span className="truncate">{group.label}</span>
                  <Badge variant="secondary" className="font-mono text-[0.65rem]">
                    {formatCount(group.rows.length, locale)}
                  </Badge>
                </h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {group.rows.map((model) => (
                  <ModelCard key={model.provider + "/" + model.id} model={model} />
                ))}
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
  );
}
