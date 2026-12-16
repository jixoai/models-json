// Path contract for the v2 site. Model ids may contain slashes; the first
// segment after /models/ is the provider and the rest join back into the id.

export type RouteMatch =
  | { name: "home" }
  | { name: "browse" }
  | { name: "detail"; provider: string; id: string }
  | { name: "calculator" }
  | { name: "not-found" };

export function normalizePathname(pathname: string): string {
  const clean = pathname || "/";
  return clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
}

export function parseRoute(pathname: string): RouteMatch {
  const clean = normalizePathname(pathname);
  if (clean === "" || clean === "/") return { name: "home" };
  if (clean === "/models") return { name: "browse" };
  if (clean === "/calculator") return { name: "calculator" };
  if (clean === "/search") return { name: "browse" };
  if (clean.startsWith("/models/")) {
    const parts = clean.slice("/models/".length).split("/").filter(Boolean);
    if (parts.length >= 2) {
      try {
        const provider = decodeURIComponent(parts[0]);
        const id = parts.slice(1).map((part) => decodeURIComponent(part)).join("/");
        if (provider && id) return { name: "detail", provider, id };
      } catch {
        return { name: "not-found" };
      }
    }
    return { name: "browse" };
  }
  return { name: "not-found" };
}

export function encodeModelId(id: string): string {
  return id
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

export function modelPath(provider: string, id: string): string {
  return "/models/" + encodeURIComponent(provider) + "/" + encodeModelId(id) + "/";
}

export function calculatorPath(params: { model?: string } = {}): string {
  const search = new URLSearchParams();
  if (params.model) search.set("model", params.model);
  const query = search.toString();
  return "/calculator/" + (query ? "?" + query : "");
}

export function browsePath(params: { q?: string; kind?: string; sort?: string; page?: number } = {}): string {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.kind) search.set("kind", params.kind);
  if (params.sort && params.sort !== "name") search.set("sort", params.sort);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return "/models/" + (query ? "?" + query : "");
}

export function canonicalFor(pathname: string): string {
  const clean = normalizePathname(pathname);
  if (clean === "/") return "https://models.jixoai.com/";
  if (clean === "/models" || clean === "/search") return "https://models.jixoai.com/models/";
  if (clean === "/calculator") return "https://models.jixoai.com/calculator/";
  if (clean.startsWith("/models/")) return "https://models.jixoai.com" + clean + "/";
  return "https://models.jixoai.com" + clean + "/";
}
