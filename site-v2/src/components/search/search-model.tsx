import { ChevronRightIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  createCommandController,
} from "@ui-sdk/react/command";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { loadSearchNames } from "@/data/catalog";
import type { NameRow } from "@/data/types";
import { modelPath } from "@/lib/routes";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { searchNamesWithTotal } from "@/search/name-search";
import { Button } from "@/components/ui/button";

type LoadState =
  | { status: "idle" | "loading"; models: NameRow[]; error: null }
  | { status: "success"; models: NameRow[]; error: null }
  | { status: "error"; models: NameRow[]; error: Error };

function monogram(model: NameRow): string {
  const name = model.displayName.trim();
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function SearchModel({
  open,
  onOpenChange,
  finalFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: () => HTMLElement | null;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 100);
  const controller = useMemo(() => createCommandController(), []);
  const [state, setState] = useState<LoadState>({ status: "idle", models: [], error: null });

  const load = () => {
    setState((current) => ({ ...current, status: "loading", error: null }));
    loadSearchNames().then(
      (index) =>
        setState({
          status: "success",
          models: index.models.map(([provider, id, displayName, kind, vendor, iconName]) => ({
            provider,
            id,
            displayName,
            kind,
            vendor,
            iconName,
          })),
          error: null,
        }),
      (error: unknown) =>
        setState((current) => ({
          status: "error",
          models: current.models,
          error: error instanceof Error ? error : new Error(String(error)),
        })),
    );
  };

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    if (state.status === "idle") load();
  }, [open, state.status]);

  const hasQuery = debouncedQuery.trim().length > 0;
  const { results, total } = useMemo(
    () => (hasQuery ? searchNamesWithTotal(state.models, debouncedQuery, 50) : { results: [], total: 0 }),
    [state.models, debouncedQuery, hasQuery],
  );

  useEffect(() => {
    if (!open) return;
    if (!hasQuery) {
      controller.setValue(null, { reason: "imperative" });
      return;
    }
    const first = results[0]?.model;
    if (first) controller.setValue(first.provider + "/" + first.id, { reason: "imperative" });
  }, [open, hasQuery, debouncedQuery, state.status, controller]);

  const moveToEnd = (edge: "first" | "last") => {
    const model = edge === "first" ? results[0]?.model : results[results.length - 1]?.model;
    if (model) controller.setValue(model.provider + "/" + model.id, { reason: "imperative" });
  };
  const moveToEndRef = useRef(moveToEnd);
  moveToEndRef.current = moveToEnd;
  const hasQueryRef = useRef(hasQuery);
  hasQueryRef.current = hasQuery;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter" && !hasQueryRef.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key !== "Home" && event.key !== "End") return;
      const content = document.querySelector('[data-slot="dialog-content"]');
      const target = event.target;
      if (content && target instanceof Node && target !== document.body && !content.contains(target)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      moveToEndRef.current(event.key === "Home" ? "first" : "last");
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent
        finalFocus={finalFocus}
        className="m-auto p-5 max-sm:inset-0 max-sm:m-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:rounded-none max-sm:border-0 max-sm:p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <DialogTitle>Search models</DialogTitle>
            <DialogDescription>
              Name search across the public catalog. Select a result to open its model page.
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            onClick={() => onOpenChange(false)}
            aria-label="Close search"
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
        <Command
          className="max-sm:min-h-0 max-sm:flex-1"
          query={query}
          onQueryChange={setQuery}
          filter={false}
          controller={controller}
          onAction={(value) => {
            const model = state.models.find((entry) => entry.provider + "/" + entry.id === value);
            if (!model) return;
            onOpenChange(false);
            navigate(modelPath(model.provider, model.id));
          }}
        >
          <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-border bg-card px-3">
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <CommandInput
              aria-label="Search models by name"
              placeholder="Type a model name…"
              autoFocus
            />
          </div>
          {state.status === "loading" || state.status === "idle" ? (
            <p role="status" className="px-4 py-6 text-sm text-muted-foreground">
              Loading the name index…
            </p>
          ) : null}
          {state.status === "error" ? (
            <div role="alert" className="flex flex-col items-start gap-3 px-4 py-6 text-sm">
              <p>Could not load the name index. {state.error.message}</p>
              <Button variant="outline" size="sm" onClick={load}>
                Retry
              </Button>
            </div>
          ) : null}
          {state.status === "success" && !hasQuery ? (
            <p className="px-1 py-8 text-sm text-muted-foreground">Type to search model names.</p>
          ) : null}
          {state.status === "success" && hasQuery ? (
            <>
              <CommandEmpty>
                {"No model name matches “" + debouncedQuery.trim() + "”."}
              </CommandEmpty>
              <CommandList className="max-sm:min-h-0 max-sm:flex-1">
                <CommandGroup>
                  <CommandGroupLabel>
                    {results.length < total
                      ? "Showing " + results.length + " of " + total + " matches"
                      : total + (total === 1 ? " match" : " matches")}
                    {" for “" + debouncedQuery.trim() + "”"}
                  </CommandGroupLabel>
                  <p role="status" aria-live="polite" className="sr-only">
                    {total} {total === 1 ? "model" : "models"} found
                  </p>
                  {results.map(({ model }) => {
                    const key = model.provider + "/" + model.id;
                    return (
                      <CommandItem key={key} value={key}>
                        <span className="monogram" aria-hidden="true">{monogram(model)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{model.displayName}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {model.provider}/{model.id} · {model.kind}
                          </span>
                        </span>
                        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </>
          ) : null}
        </Command>
      </DialogContent>
    </Dialog>
  );
}
