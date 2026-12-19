import { SearchIcon } from "lucide-react";
import {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

const SearchModel = lazy(() =>
  import("@/components/search/search-model").then((module) => ({ default: module.SearchModel })),
);

interface SearchContextValue {
  openSearch: (trigger?: HTMLElement | null) => void;
  registerTrigger: (element: HTMLElement) => () => void;
}

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggers = useRef(new Set<HTMLElement>());
  const returnFocus = useRef<HTMLElement | null>(null);

  const registerTrigger = useCallback((element: HTMLElement) => {
    triggers.current.add(element);
    return () => triggers.current.delete(element);
  }, []);

  const primaryTrigger = useCallback(() => {
    for (const element of triggers.current) {
      if (element.isConnected) return element;
    }
    return null;
  }, []);

  const openSearch = useCallback(
    (trigger?: HTMLElement | null) => {
      const active = document.activeElement;
      returnFocus.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : trigger ?? primaryTrigger();
      setMounted(true);
      setOpen(true);
    },
    [primaryTrigger],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) setOpen(false);
        else openSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, openSearch]);

  const value = useMemo(() => ({ openSearch, registerTrigger }), [openSearch, registerTrigger]);
  const finalFocus = useCallback(() => returnFocus.current, []);

  return (
    <SearchContext.Provider value={value}>
      {children}
      {mounted ? (
        <Suspense fallback={null}>
          <SearchModel open={open} onOpenChange={setOpen} finalFocus={finalFocus} />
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

export function SearchTrigger({
  className,
  variant = "header",
}: {
  className?: string;
  variant?: "header" | "hero";
}) {
  const { t } = useI18n();
  const { openSearch, registerTrigger } = useSearch();
  const ref = useRef<HTMLInputElement>(null);
  const [isApple, setIsApple] = useState(false);
  const hero = variant === "hero";

  useEffect(() => {
    setIsApple(typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  useEffect(() => {
    if (ref.current) return registerTrigger(ref.current);
    return undefined;
  }, [registerTrigger]);

  return (
    <InputGroup
      onClick={() => openSearch(ref.current)}
      className={cn(
        "cursor-pointer bg-card/45 shadow-[inset_0_1px_0_var(--glass-rim),0_1px_2px_var(--glass-contact)]",
        hero ? "h-12 w-full max-w-xl rounded-2xl" : "w-11 sm:w-60",
        className,
      )}
    >
      <InputGroupAddon
        className={cn(
          "pointer-events-none",
          !hero && "max-sm:w-full max-sm:justify-center max-sm:px-0",
        )}
      >
        <SearchIcon className="size-4" aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        ref={ref}
        readOnly
        type="text"
        aria-label={t("nav.search")}
        placeholder={t("nav.search")}
        value=""
        onChange={() => {}}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openSearch(ref.current);
          }
        }}
        className={cn("pointer-events-none cursor-pointer", !hero && "max-sm:hidden")}
      />
      <InputGroupAddon align="inline-end" className={cn("pointer-events-none", hero ? "flex" : "hidden sm:flex")}>
        <span className="kbd" aria-hidden="true">{isApple ? "⌘K" : "Ctrl K"}</span>
      </InputGroupAddon>
    </InputGroup>
  );
}
