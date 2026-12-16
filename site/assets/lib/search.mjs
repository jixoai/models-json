// Dependency-free client-side search over the site search index.

export function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function tokenize(query) {
  return normalizeText(query).split(/\s+/).filter(Boolean);
}

function scoreField(text, token, weight) {
  if (!text) return 0;
  const index = text.indexOf(token);
  if (index === -1) return 0;
  let score = weight;
  if (text === token) score += 80;
  else if (text.startsWith(token)) score += 55;
  else if (index === 0) score += 35;
  else {
    const previous = text[index - 1];
    if (previous === ' ' || previous === '-' || previous === '_' || previous === '/' || previous === '.' || previous === ':') {
      score += 30;
    } else {
      score += 5;
    }
  }
  // Shorter, more specific fields rank slightly higher.
  score += Math.max(0, 20 - text.length / 8);
  return score;
}

export function scoreModel(model, tokens, providerName = '') {
  if (tokens.length === 0) return 0;
  const displayName = normalizeText(model.displayName);
  const id = normalizeText(model.id);
  const provider = normalizeText(model.provider);
  const providerLabel = normalizeText(providerName);
  const family = normalizeText(model.family);
  let total = 0;

  for (const token of tokens) {
    const best = Math.max(
      scoreField(displayName, token, 100),
      scoreField(id, token, 85),
      scoreField(providerLabel, token, 45),
      scoreField(provider, token, 40),
      scoreField(family, token, 25),
    );
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/**
 * Filter and rank models.
 * @param {Array<object>} models search-index entries
 * @param {object} options {q, provider, kind, providerNames, limit}
 * @returns {{total:number, results:Array<object>, tokens:string[]}}
 */
export function searchModels(models, options = {}) {
  const q = options.q ?? '';
  const provider = options.provider ?? '';
  const kind = options.kind ?? '';
  const limit = Number.isFinite(Number(options.limit)) ? Math.max(0, Number(options.limit)) : 100;
  const providerNames = options.providerNames || {};
  const tokens = tokenize(q);
  const scored = [];

  for (const model of models) {
    if (provider && model.provider !== provider) continue;
    if (kind && model.kind !== kind) continue;
    const score = scoreModel(model, tokens, providerNames[model.provider]);
    if (tokens.length > 0 && score === 0) continue;
    scored.push({ model, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const nameCompare = String(a.model.displayName).localeCompare(String(b.model.displayName), 'en', { sensitivity: 'base' });
    if (nameCompare !== 0) return nameCompare;
    const providerCompare = String(a.model.provider).localeCompare(String(b.model.provider));
    if (providerCompare !== 0) return providerCompare;
    return String(a.model.id).localeCompare(String(b.model.id));
  });

  return {
    total: scored.length,
    results: scored.slice(0, limit).map((entry) => entry.model),
    tokens,
  };
}

export function countByField(models, field) {
  const counts = {};
  for (const model of models) {
    const value = model[field] ?? 'unknown';
    counts[value] = (counts[value] || 0) + 1;
  }
  return counts;
}
