// Name-only scoring for the SearchModel overlay. Provider, family and
// description are deliberately excluded; ties are deterministic.

import type { NameRow } from "@/data/types";

export function normalizeText(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function tokenize(query: string): string[] {
  return normalizeText(query).split(/\s+/).filter(Boolean);
}

export function scoreName(name: string, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const text = normalizeText(name);
  if (!text) return 0;
  let total = 0;
  for (const token of tokens) {
    const index = text.indexOf(token);
    if (index === -1) return 0;
    let score = 100;
    if (text === token) score += 80;
    else if (text.startsWith(token)) score += 55;
    else if (index === 0) score += 35;
    else {
      const previous = text[index - 1];
      if (previous === " " || previous === "-" || previous === "_" || previous === "/" || previous === "." || previous === ":") {
        score += 30;
      } else {
        score += 5;
      }
    }
    score += Math.max(0, 20 - text.length / 8);
    total += score;
  }
  return total;
}

export function rankNames<T extends NameRow>(
  models: T[],
  query: string,
): Array<{ model: T; score: number }> {
  const tokens = tokenize(query);
  const scored: Array<{ model: T; score: number }> = [];
  for (const model of models) {
    const score = scoreName(model.displayName, tokens);
    if (tokens.length > 0 && score === 0) continue;
    scored.push({ model, score });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const name = a.model.displayName.localeCompare(b.model.displayName);
    if (name !== 0) return name;
    const provider = a.model.provider.localeCompare(b.model.provider);
    if (provider !== 0) return provider;
    return a.model.id.localeCompare(b.model.id);
  });
  return scored;
}

export function searchNames<T extends NameRow>(
  models: T[],
  query: string,
  limit = 50,
): Array<{ model: T; score: number }> {
  return rankNames(models, query).slice(0, Math.max(0, limit));
}

export function searchNamesWithTotal<T extends NameRow>(
  models: T[],
  query: string,
  limit = 50,
): { results: Array<{ model: T; score: number }>; total: number } {
  const ranked = rankNames(models, query);
  return { results: ranked.slice(0, Math.max(0, limit)), total: ranked.length };
}
