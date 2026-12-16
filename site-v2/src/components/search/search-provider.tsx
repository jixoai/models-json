import { SearchIcon } from "lucide-react";
import {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SearchModel = lazy(() =>
  import("@/components/search/search-model").then((module) => ({ default: module.SearchModel })),
);

interface SearchContextValue {
  openSearch: () => void;
}

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openSearch = useCallback(() => setOpen(true), []);
  const value = useMemo(() => ({ openSearch }), [openSearch]);

  return (
    <SearchContext.Provider value={value}>
      {children}
      {open ? (
        <Suspense fallback={null}>
          <SearchModel open={open} onOpenChange={setOpen} />
        </Suspense>
      ) : null}
    </SearchContext.Provider>
  );
}

export function useSearch(): SearchContextValue {
  const value = useContext(SearchContext);
  if (!value) throw new Error("useSearch must be used inside SearchProvider");
  return value;
}

export function SearchTrigger({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { openSearch } = useSearch();
  const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <Button
      type="button"
      variant="outline"
      onClick={openSearch}
      className={cn("justify-start gap-2 text-muted-foreground", compact && "justify-center px-0", className)}
      aria-label="Search models"
    >
      <SearchIcon aria-hidden="true" />
      {compact ? null : <span className="flex-1 text-start font-normal">Search models</span>}
      {compact ? null : <span className="kbd" aria-hidden="true">{isApple ? "⌘K" : "Ctrl K"}</span>}
    </Button>
  );
}
