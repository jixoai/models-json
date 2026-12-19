import { createContext, useContext, type ReactNode } from "react";
import type { CatalogMeta, CatalogModelDetail } from "./types";

export interface InitialSiteData {
  meta?: CatalogMeta;
  model?: CatalogModelDetail | null;
}

const SiteDataContext = createContext<InitialSiteData | null>(null);

export function SiteDataProvider({
  value,
  children,
}: {
  value: InitialSiteData | null;
  children: ReactNode;
}) {
  return <SiteDataContext.Provider value={value}>{children}</SiteDataContext.Provider>;
}

export function useInitialSiteData(): InitialSiteData | null {
  return useContext(SiteDataContext);
}
