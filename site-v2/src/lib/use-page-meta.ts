import { useEffect } from "react";
import { useLocation } from "react-router";
import { useI18n } from "@/i18n";
import { canonicalFor, parseRoute } from "@/lib/routes";

function setMeta(name: string, content: string): void {
  let element = document.querySelector<HTMLMetaElement>('meta[name="' + name + '"]');
  if (!element) {
    element = document.createElement("meta");
    element.name = name;
    document.head.append(element);
  }
  element.content = content;
}

export function usePageMeta(title: string, description: string): void {
  const location = useLocation();
  const { locale } = useI18n();
  useEffect(() => {
    document.title = title;
    setMeta("description", description);
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) {
      const route = parseRoute(location.pathname);
      let href = canonicalFor(location.pathname, location.search);
      if (locale !== "en" && route.name !== "detail" && route.name !== "not-found") {
        const url = new URL(href);
        url.searchParams.set("lang", locale);
        href = url.toString();
      }
      canonical.href = href;
    }
  }, [title, description, location.pathname, location.search, locale]);
}
