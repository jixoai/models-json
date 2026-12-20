import { currencySymbol, formatTokens } from "@/pricing/pricing";

export { currencySymbol, formatTokens };

export function formatMoney(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const absolute = Math.abs(value);
  if (absolute === 0) return "0";
  if (absolute < 0.001) return value.toFixed(6);
  if (absolute < 0.1) return value.toFixed(4);
  if (absolute < 10) return value.toFixed(3);
  if (absolute < 100) return value.toFixed(2);
  return value.toFixed(1);
}

export function formatCurrency(value: number | null | undefined, currency: string): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return currencySymbol(currency) + formatMoney(value);
}

export function currencyLabel(currency: string): string {
  const code = (currency || "USD").toUpperCase();
  const symbol = currencySymbol(code).trim();
  return symbol && symbol !== code ? symbol + " " + code : code;
}

export function formatCount(value: number | null | undefined, locale = "en-US"): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(locale || "en-US").format(value);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  return String(value);
}

export function formatBytes(bytes: number | null | undefined, locale = "en-US"): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return formatCount(bytes, locale) + " B";
  const useMb = bytes >= 1024 * 1024;
  const value = bytes / (useMb ? 1024 * 1024 : 1024);
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return (
    new Intl.NumberFormat(locale || "en-US", { maximumFractionDigits: digits }).format(value) +
    (useMb ? " MB" : " KB")
  );
}

export function formatTimestamp(value: string | null | undefined, locale = "en-US"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  // UTC keeps prerendered HTML and browser hydration identical regardless of
  // the build machine or browser timezone.
  return new Intl.DateTimeFormat(locale || "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

export function formatTimeTierWindow(
  window:
    | {
        timezone?: string | null;
        days?: string[];
        ranges?: Array<{ start: string; end: string }>;
        excludes?: string | null;
      }
    | null
    | undefined,
): string {
  if (!window) return "—";
  const days = window.days && window.days.length > 0 ? window.days.join(", ") : "—";
  const ranges =
    window.ranges && window.ranges.length > 0
      ? window.ranges.map((range) => range.start + "–" + range.end).join(", ")
      : "—";
  const excludes = window.excludes ? "; excludes " + window.excludes : "";
  return (window.timezone || "UTC") + " " + days + " " + ranges + excludes;
}

export function formatContext(tokens: number | null | undefined): string {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return "Unknown";
  return formatTokens(tokens) + " tokens";
}

/** Percent value with meaningful precision (trims trailing zeros). */
export function percent(value: number | null | undefined, digits = 2): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return String(Number(value.toFixed(digits))) + "%";
}
