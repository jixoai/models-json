import { useCallback, useEffect, useRef, useState } from "react";
import { isHydrating } from "@/lib/hydration";

export type Theme = "light" | "dark";
export const THEME_STORAGE_KEY = "models-json.site-v2.theme";

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export function initialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Storage can be unavailable; fall through to the system preference.
  }
  if (typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

export function useTheme(): { theme: Theme; toggle: () => void } {
  const hydrationRef = useRef(isHydrating());
  const [theme, setTheme] = useState<Theme>(() => (isHydrating() ? "light" : initialTheme()));

  useEffect(() => {
    if (hydrationRef.current) {
      hydrationRef.current = false;
      const actual = initialTheme();
      if (actual !== theme) {
        setTheme(actual);
        return;
      }
    }
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Storage can be unavailable; the in-memory theme still applies.
    }
  }, [theme]);

  const toggle = useCallback(() => setTheme((value) => (value === "dark" ? "light" : "dark")), []);
  return { theme, toggle };
}
