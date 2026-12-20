// Shared formatting helpers for the static site.

import { formatTokens } from './pricing.mjs';

export { formatTokens };

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeAttr(value) {
  return escapeHtml(value);
}

/** Attachment fmtMoney(): 0, then 6/4/3/2/1 decimals by magnitude. */
export function formatMoney(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const absolute = Math.abs(value);
  if (absolute === 0) return '0';
  if (absolute < 0.001) return value.toFixed(6);
  if (absolute < 0.1) return value.toFixed(4);
  if (absolute < 10) return value.toFixed(3);
  if (absolute < 100) return value.toFixed(2);
  return value.toFixed(1);
}

export function currencySymbol(currency) {
  const symbols = {
    USD: '$', CNY: '¥', TWD: 'NT$', JPY: 'JP¥', KRW: '₩', EUR: '€', RUB: '₽',
    SAR: '﷼', AED: 'د.إ', BRL: 'R$', GBP: '£', HKD: 'HK$', INR: '₹',
    CAD: 'C$', AUD: 'A$', SGD: 'S$', CHF: 'Fr.',
  };
  return symbols[currency] ?? (currency ? currency + ' ' : '');
}

export function formatCurrency(value, currency) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return currencySymbol(currency) + formatMoney(value);
}

export function currencyLabel(currency) {
  const code = String(currency || 'USD').toUpperCase();
  const symbol = currencySymbol(code).trim();
  return symbol && symbol !== code ? symbol + ' ' + code : code;
}

export function formatCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatDate(value) {
  if (!value) return '—';
  return String(value);
}

export function formatContext(tokens) {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens <= 0) return 'Unknown';
  return formatTokens(tokens) + ' tokens';
}

export function percent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toFixed(1).replace(/\.0$/, '') + '%';
}
