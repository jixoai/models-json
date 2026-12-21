// Path contract for the v2 site.
//
// Model ids may contain slashes; the first segment after /models/ is the
// provider and the rest join back into the id. A segment is escaped with a
// reversible URL-safe codec: characters outside [A-Za-z0-9._-] become ~HH.
// The same text is used for the URL and the static shell directory, so a
// standard static server decodes the URL once and finds the file. A literal
// colon is never written into a directory name.

export type RouteMatch =
  | { name: "home" }
  | { name: "browse" }
  | { name: "detail"; provider: string; id: string }
  | { name: "calculator" }
  | { name: "icons" }
  | { name: "docs" }
  | { name: "not-found" };

const SAFE_SEGMENT_CHAR = /^[A-Za-z0-9._-]$/;

export function encodeModelSegment(segment: string): string {
  if (!segment || segment === "." || segment === "..") {
    throw new Error("unsafe model path segment: " + JSON.stringify(segment));
  }
  let out = "";
  for (let index = 0; index < segment.length; index += 1) {
    const char = segment[index];
    if (SAFE_SEGMENT_CHAR.test(char)) {
      out += char;
    } else {
      const code = segment.charCodeAt(index);
      out += code <= 0xff
        ? "~" + code.toString(16).toUpperCase().padStart(2, "0")
        : "~x" + code.toString(16).toUpperCase().padStart(4, "0");
    }
  }
  return out;
}

export function decodeModelSegment(segment: string): string {
  let out = "";
  for (let index = 0; index < segment.length; index += 1) {
    const char = segment[index];
    if (char !== "~") {
      out += char;
      continue;
    }
    if (segment[index + 1] === "x") {
      const hex = segment.slice(index + 2, index + 6);
      if (!/^[0-9A-Fa-f]{4}$/.test(hex)) {
        throw new Error("invalid model path escape: " + segment);
      }
      out += String.fromCharCode(Number.parseInt(hex, 16));
      index += 5;
      continue;
    }
    const hex = segment.slice(index + 1, index + 3);
    if (!/^[0-9A-Fa-f]{2}$/.test(hex)) {
      throw new Error("invalid model path escape: " + segment);
    }
    out += String.fromCharCode(Number.parseInt(hex, 16));
    index += 2;
  }
  return out;
}

export function normalizePathname(pathname: string): string {
  const clean = pathname || "/";
  return clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
}

export function parseRoute(pathname: string): RouteMatch {
  const clean = normalizePathname(pathname);
  if (clean === "" || clean === "/") return { name: "home" };
  if (clean === "/models") return { name: "browse" };
  if (clean === "/calculator") return { name: "calculator" };
  if (clean === "/icons") return { name: "icons" };
  if (clean === "/docs") return { name: "docs" };
  if (clean === "/search") return { name: "browse" };
  if (clean.startsWith("/models/")) {
    const parts = clean.slice("/models/".length).split("/").filter(Boolean);
    if (parts.length >= 2) {
      try {
        const provider = decodeModelSegment(parts[0]);
        const id = parts.slice(1).map((part) => decodeModelSegment(part)).join("/");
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
    .map((part) => encodeModelSegment(part))
    .join("/");
}

export function modelPath(provider: string, id: string): string {
  return "/models/" + encodeModelSegment(provider) + "/" + encodeModelId(id) + "/";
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

export function canonicalFor(pathname: string, search = ""): string {
  const clean = normalizePathname(pathname);
  const params = new URLSearchParams(search);
  const q = params.get("q");
  const query = q ? "?q=" + encodeURIComponent(q) : "";
  if (clean === "/") return "https://models.jixoai.com/";
  if (clean === "/models" || clean === "/search") return "https://models.jixoai.com/models/" + query;
  if (clean === "/calculator") return "https://models.jixoai.com/calculator/";
  if (clean === "/icons") return "https://models.jixoai.com/icons/";
  if (clean === "/docs") return "https://models.jixoai.com/docs/";
  if (clean.startsWith("/models/")) return "https://models.jixoai.com" + clean + "/";
  if (clean.endsWith(".html")) return "https://models.jixoai.com" + clean;
  return "https://models.jixoai.com" + clean + "/";
}
