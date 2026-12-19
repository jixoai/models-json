// Runtime i18n: twelve static message catalogs bundled or loaded from the
// same origin, `?lang=` URL state, localStorage persistence, interpolation and
// Intl.PluralRules plural selection. There is no runtime translation service.

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router";
import { isHydrating } from "@/lib/hydration";
import localesData from "./locales.json";
import en from "./messages/en.json";
import zhCN from "./messages/zh-CN.json";
import zhTW from "./messages/zh-TW.json";
import ja from "./messages/ja.json";
import ko from "./messages/ko.json";
import fr from "./messages/fr.json";
import de from "./messages/de.json";
import ru from "./messages/ru.json";
import es from "./messages/es.json";
import ar from "./messages/ar.json";
import ptBR from "./messages/pt-BR.json";
import it from "./messages/it.json";

export interface LocaleMeta {
  code: string;
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
  status: string;
  reviewStatus: string;
}

export const LOCALES = localesData as LocaleMeta[];
export const DEFAULT_LOCALE = "en";
export const LOCALE_STORAGE_KEY = "models-json.site-v2.locale";
export const LOCALE_CODES = LOCALES.map((locale) => locale.code);

type PluralMessage = Record<string, string>;
type MessageValue = string | PluralMessage;
type Catalog = Record<string, MessageValue>;

const MESSAGES: Record<string, Catalog> = {
  en: en as Catalog,
  "zh-CN": zhCN as Catalog,
  "zh-TW": zhTW as Catalog,
  ja: ja as Catalog,
  ko: ko as Catalog,
  fr: fr as Catalog,
  de: de as Catalog,
  ru: ru as Catalog,
  es: es as Catalog,
  ar: ar as Catalog,
  "pt-BR": ptBR as Catalog,
  it: it as Catalog,
};

export function isLocaleCode(value: string | null | undefined): value is string {
  return Boolean(value) && LOCALE_CODES.includes(value as string);
}

export function localeMeta(code: string): LocaleMeta {
  return LOCALES.find((locale) => locale.code === code) ?? LOCALES[0];
}

export function resolveMessage(locale: string, key: string): MessageValue | undefined {
  return MESSAGES[locale]?.[key] ?? MESSAGES.en[key];
}

export function translate(
  locale: string,
  key: string,
  params?: Record<string, string | number>,
): string {
  const raw = resolveMessage(locale, key);
  if (raw === undefined) return key;
  let template: string;
  if (typeof raw === "string") {
    template = raw;
  } else {
    const count = Number(params?.count ?? 0);
    const category = new Intl.PluralRules(locale).select(count);
    template =
      raw[category] ??
      raw.other ??
      raw.one ??
      raw[Object.keys(raw)[0]] ??
      key;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

function initialLocale(search: string): string {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  const param = new URLSearchParams(search).get("lang");
  if (isLocaleCode(param)) return param;
  try {
    const stored = typeof localStorage === "undefined" ? null : localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocaleCode(stored)) return stored;
  } catch {
    // Storage may be unavailable; fall back to English.
  }
  return DEFAULT_LOCALE;
}

interface I18nContextValue {
  locale: string;
  meta: LocaleMeta;
  dir: "ltr" | "rtl";
  setLocale: (code: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const hydrationPendingRef = useRef(isHydrating());
  const suppressUrlSyncRef = useRef(false);
  const [locale, setLocaleState] = useState(() =>
    isHydrating() ? DEFAULT_LOCALE : initialLocale(location.search),
  );
  const localeRef = useRef(locale);
  localeRef.current = locale;

  // External links/back-forward with an explicit lang parameter update state.
  // During hydration the static HTML is English, so sync the real locale
  // (URL/storage) in this effect and let the second render update the DOM.
  useEffect(() => {
    if (hydrationPendingRef.current) {
      hydrationPendingRef.current = false;
      const desired = initialLocale(location.search);
      if (desired !== localeRef.current) {
        suppressUrlSyncRef.current = true;
        setLocaleState(desired);
      }
      return;
    }
    const param = new URLSearchParams(location.search).get("lang");
    if (param && isLocaleCode(param) && param !== localeRef.current) {
      setLocaleState(param);
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, param);
      } catch {
        // ignore unavailable storage
      }
    }
  }, [location.search]);

  // Keep the URL and document language/direction in sync with the active
  // locale: English is unprefixed, every other locale keeps `lang=` on every
  // internal navigation, and `?lang=en` canonicalizes to the bare URL.
  useEffect(() => {
    if (suppressUrlSyncRef.current) {
      suppressUrlSyncRef.current = false;
      return;
    }
    const meta = localeMeta(locale);
    document.documentElement.lang = locale;
    document.documentElement.dir = meta.dir === "rtl" ? "rtl" : "ltr";
    const params = new URLSearchParams(location.search);
    const current = params.get("lang");
    if (locale === DEFAULT_LOCALE) {
      if (current === null) return;
      params.delete("lang");
    } else {
      if (current === locale) return;
      params.set("lang", locale);
    }
    const query = params.toString();
    navigate(
      { pathname: location.pathname, search: query ? "?" + query : "", hash: location.hash },
      { replace: true },
    );
  }, [locale, location.pathname, location.search, location.hash, navigate]);

  const value = useMemo<I18nContextValue>(() => {
    const meta = localeMeta(locale);
    return {
      locale,
      meta,
      dir: meta.dir === "rtl" ? "rtl" : "ltr",
      setLocale: (code: string) => {
        if (!isLocaleCode(code)) return;
        setLocaleState(code);
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, code);
        } catch {
          // ignore unavailable storage
        }
      },
      t: (key, params) => translate(locale, key, params),
    };
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside LocaleProvider");
  return value;
}
