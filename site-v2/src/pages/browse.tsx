import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { ModelCard } from "@/components/model-card";
import { BrowseLoadingPanel, EmptyPanel, ErrorPanel } from "@/components/state-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { loadSearchIndex } from "@/data/catalog";
import type { SearchIndexRow } from "@/data/types";
import { useI18n } from "@/i18n";
import { formatCount } from "@/lib/format";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

const PAGE_SIZE = 24;
const ALL = "all";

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
      (row.family || "").toLowerCase().includes(needle)
    );
  });
}

function sortRows(rows: SearchIndexRow[], sort: string): SearchIndexRow[] {
  const sorted = [...rows];
  sorted.sort((a, b) => {
    if (sort === "provider") {
      const provider = a.provider.localeCompare(b.provider);
      return provider !== 0 ? provider : a.displayName.localeCompare(b.displayName);
    }
    if (sort === "context") {
      const context = compareNullable(b.contextWindow, a.contextWindow);
      return context !== 0 ? context : a.displayName.localeCompare(b.displayName);
    }
    if (sort === "input") {
      const input = compareNullable(a.pricing?.input, b.pricing?.input);
      return input !== 0 ? input : a.displayName.localeCompare(b.displayName);
    }
    const name = a.displayName.localeCompare(b.displayName);
    return name !== 0 ? name : a.provider.localeCompare(b.provider);
  });
  return sorted;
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
  const sortOptions = [
    { value: "name", label: t("browse.sortName") },
    { value: "provider", label: t("browse.sortProvider") },
    { value: "context", label: t("browse.sortContext") },
    { value: "input", label: t("browse.sortInput") },
  ];
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const kind = params.get("kind") || ALL;
  const sort = params.get("sort") || "name";
  const pageParam = Number(params.get("page") || "1");
  const state = useAsyncData(loadSearchIndex, []);
  const [queryInput, setQueryInput] = useState(q);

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

  const kinds = useMemo(() => {
    if (!state.data) return [{ value: ALL, label: t("browse.allKinds") }];
    const counts = new Map<string, number>();
    for (const row of state.data.models) counts.set(row.kind, (counts.get(row.kind) || 0) + 1);
    return [
      { value: ALL, label: t("browse.allKinds") },
      ...[...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([value, count]) => ({ value, label: value + " (" + formatCount(count) + ")" })),
    ];
  }, [state.data, t]);

  const filtered = useMemo(() => {
    if (!state.data) return [];
    return sortRows(filterRows(state.data.models, q, kind), sort);
  }, [state.data, q, kind, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number.isFinite(pageParam) ? pageParam : 1), totalPages);
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const first = filtered.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, filtered.length);

  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === ALL || (key === "sort" && value === "name")) next.delete(key);
    else next.set(key, value);
    if (key !== "page") next.delete("page");
    setParams(next);
  };

  const clear = () => {
    setQueryInput("");
    setParams(new URLSearchParams());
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

  return (
    <div className="space-y-6">
      <BrowseHeader />

      <Card>
        <CardContent className="grid gap-2 p-3 md:grid-cols-[minmax(0,1fr)_11rem_12rem_auto]">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute inset-y-0 start-2.5 my-auto size-4 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              aria-label={t("browse.filterLabel")}
              placeholder={t("browse.filterPlaceholder")}
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              className="ps-8"
            />
          </div>
          <Select items={kinds} value={kind} onValueChange={(value) => update("kind", value || ALL)}>
            <SelectTrigger aria-label={t("browse.kindLabel")} className="w-full">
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
          <Select items={sortOptions} value={sort} onValueChange={(value) => update("sort", value || "name")}>
            <SelectTrigger aria-label={t("browse.sortLabel")} className="w-full">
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
          <Button variant="ghost" onClick={clear} disabled={!q && kind === ALL && sort === "name"}>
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
                first: formatCount(first, locale),
                last: formatCount(last, locale),
                total: formatCount(filtered.length, locale),
              })}
        </p>
        <p className="text-xs text-muted-foreground">{t("browse.page", { page, totalPages })}</p>
      </div>

      {rows.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((model) => (
            <ModelCard key={model.provider + "/" + model.id} model={model} />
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

      {totalPages > 1 ? (
        <nav className="flex items-center justify-center gap-2" aria-label={t("browse.pagination")}>
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => update("page", String(page - 1))}
          >
            <ChevronLeftIcon className="rtl-flip" aria-hidden="true" />
            {t("browse.previous")}
          </Button>
          <span className="px-2 text-sm text-muted-foreground">{page} / {totalPages}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => update("page", String(page + 1))}
          >
            {t("browse.next")}
            <ChevronRightIcon className="rtl-flip" aria-hidden="true" />
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
