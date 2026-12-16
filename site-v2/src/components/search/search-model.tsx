import { ChevronRightIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { loadSearchIndex } from "@/data/catalog";
import type { SearchIndexRow } from "@/data/types";
import { modelPath } from "@/lib/routes";
import { searchNames } from "@/search/name-search";
import { Button } from "@/components/ui/button";

type LoadState =
  | { status: "idle" | "loading"; models: SearchIndexRow[]; error: null }
  | { status: "success"; models: SearchIndexRow[]; error: null }
  | { status: "error"; models: SearchIndexRow[]; error: Error };

function monogram(model: SearchIndexRow): string {
  const name = model.displayName.trim();
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function SearchModel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<LoadState>({ status: "idle", models: [], error: null });

  const load = () => {
    setState((current) => ({ ...current, status: "loading", error: null }));
    loadSearchIndex().then(
      (index) => setState({ status: "success", models: index.models, error: null }),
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

  const results = useMemo(() => searchNames(state.models, query, 50), [state.models, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent>
        <div>
          <DialogTitle>Search models</DialogTitle>
          <DialogDescription>
            Name search across the public catalog. Select a result to open its model page.
          </DialogDescription>
        </div>
        <Command
          query={query}
          onQueryChange={setQuery}
          filter={false}
          onAction={(value) => {
            const model = state.models.find((entry) => entry.provider + "/" + entry.id === value);
            if (!model) return;
            onOpenChange(false);
            navigate(modelPath(model.provider, model.id));
          }}
        >
          <div className="flex items-center gap-3 border-b border-border px-3">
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
          {state.status === "success" ? (
            <>
              <CommandEmpty>
                {query.trim() ? "No model name matches “" + query.trim() + "”." : "Type to search model names."}
              </CommandEmpty>
              <CommandList>
                <CommandGroup>
                  <CommandGroupLabel>
                    {results.length} {results.length === 1 ? "match" : "matches"}
                    {query.trim() ? " for “" + query.trim() + "”" : ""}
                  </CommandGroupLabel>
                  <p role="status" aria-live="polite" className="sr-only">
                    {results.length} {results.length === 1 ? "model" : "models"} found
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
