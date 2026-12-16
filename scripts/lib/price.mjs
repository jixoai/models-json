// Exact decimal conversion helpers for upstream pricing strings.
// OpenRouter's models JSON publishes prices as USD-per-token decimal strings
// (e.g. "0.0000008"); our catalog's unit is USD per 1,000,000 tokens.
// Converting with floating-point multiplication introduces binary noise
// (0.0000008 * 1e6 === 0.7999999999999999), so we shift the decimal point
// using BigInt integer arithmetic and only convert to Number at the end.

const DECIMAL_RE = /^([+-]?)(\d+)(?:\.(\d+))?$/;

/**
 * Convert a decimal string in USD per token to a JSON-number USD per 1M tokens.
 * Returns null for malformed strings and for negative values. A negative value
 * in an upstream price field is a sentinel (e.g. OpenRouter's "-1" on routers),
 * not a price, so it is never emitted as a negative baseline.
 *
 * @param {unknown} raw
 * @returns {number | null}
 */
export function perMillionFromPerTokenString(raw) {
  if (typeof raw !== 'string') return null;
  const match = DECIMAL_RE.exec(raw.trim());
  if (!match) return null;
  const [, sign, intPart, fracPart = ''] = match;
  if (sign === '-') {
    // Treat "-0" as zero, anything negative as not a usable price.
    if (intPart.replace(/0/g, '') !== '' || fracPart.replace(/0/g, '') !== '') return null;
    return 0;
  }
  const digits = BigInt(intPart + fracPart);
  if (digits === 0n) return 0;
  // value = digits * 10^(6 - fracPart.length)
  const exponent = 6 - fracPart.length;
  if (exponent >= 0) {
    return Number((digits * 10n ** BigInt(exponent)).toString());
  }
  const scale = 10n ** BigInt(-exponent);
  const integer = digits / scale;
  const remainder = digits % scale;
  if (remainder === 0n) return Number(integer.toString());
  const frac = remainder.toString().padStart(-exponent, '0').replace(/0+$/, '');
  return Number(`${integer.toString()}.${frac}`);
}

/**
 * Build a normalized price line from a models.dev cost object. models.dev
 * prices are already USD per 1M tokens; negative or non-numeric fields are
 * skipped rather than fabricated.
 *
 * @param {unknown} cost
 * @param {Array<[string, string]>} fields source-key/destination-key pairs
 * @returns {Record<string, number> | null}
 */
export function priceLineFromFields(source, fields) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const line = {};
  for (const [sourceKey, targetKey] of fields) {
    const value = source[sourceKey];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      line[targetKey] = value;
    }
  }
  return Object.keys(line).length > 0 ? line : null;
}

export const MODELS_DEV_PRICE_FIELDS = [
  ['input', 'input'],
  ['output', 'output'],
  ['cache_read', 'cacheRead'],
  ['cache_write', 'cacheWrite'],
  ['reasoning', 'reasoning'],
  ['input_audio', 'inputAudio'],
  ['output_audio', 'outputAudio'],
];

export const OPENROUTER_PRICE_FIELDS = [
  ['prompt', 'input'],
  ['completion', 'output'],
  ['input_cache_read', 'cacheRead'],
  ['input_cache_write', 'cacheWrite'],
  ['internal_reasoning', 'reasoning'],
  ['audio', 'inputAudio'],
  ['audio_output', 'outputAudio'],
];

/**
 * Build a normalized price line from an OpenRouter pricing object (or one of
 * its context-tier `overrides` objects). Only token-denominated fields are
 * normalized; per-image / per-request / web-search facets stay in raw.
 */
export function priceLineFromOpenRouter(pricing, override) {
  if (!pricing || typeof pricing !== 'object' || Array.isArray(pricing)) return null;
  const source = override ?? pricing;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const line = {};
  for (const [sourceKey, targetKey] of OPENROUTER_PRICE_FIELDS) {
    const value = perMillionFromPerTokenString(source[sourceKey]);
    if (value !== null) line[targetKey] = value;
  }
  return Object.keys(line).length > 0 ? line : null;
}
