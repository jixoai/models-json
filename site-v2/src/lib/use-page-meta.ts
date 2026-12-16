import { useEffect } from "react";
import { useLocation } from "react-router";
import { canonicalFor } from "@/lib/routes";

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
  useEffect(() => {
    document.title = title;
    setMeta("description", description);
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = canonicalFor(location.pathname, location.search);
  }, [title, description, location.pathname]);
}
