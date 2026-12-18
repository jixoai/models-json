// Shared icon helpers: size tokens, srcset candidate selection and the
// component-facing record shape. Runtime manifests for the /icons/ service
// page live under public/icons and are intentionally not imported here.

export const ICON_SIZES = [32, 48, 64, 96, 128, 192, 256, 512] as const;
export const ICON_SIZE_TOKENS = [16, 20, 24, 32, 40, 48, 64, 96, 128] as const;
export type IconSizeToken = (typeof ICON_SIZE_TOKENS)[number];
export const ICON_FORMATS = ["svg", "png", "webp", "avif", "avif-q60"] as const;
export type IconFormat = (typeof ICON_FORMATS)[number];

export interface IconVariant {
  format: string;
  size?: number;
  path: string;
  stablePath: string;
  bytes?: number;
  sha256?: string;
}

export interface IconRecordView {
  iconName: string;
  displayName?: string;
  vendorIds?: readonly string[];
  kind?: string;
  ink?: string;
  viewBox?: string;
  variants: readonly IconVariant[];
}

export function isIconSizeToken(value: number): value is IconSizeToken {
  return (ICON_SIZE_TOKENS as readonly number[]).includes(value);
}

/**
 * Candidate raster widths for a rendered icon box: widths from the smallest
 * matrix step >= size up to the smallest step >= 3 * size, at most 5 entries.
 * This keeps fixed-size icons on an exact `sizes="<n>px"` without shipping the
 * whole matrix to every page.
 */
export function candidateWidths(size: number, sizes: readonly number[] = ICON_SIZES): number[] {
  const target = Math.max(1, Math.ceil(size));
  const above = sizes.filter((width) => width >= target).sort((a, b) => a - b);
  if (above.length === 0) return [sizes[sizes.length - 1]];
  const three = sizes.find((width) => width >= target * 3) ?? above[above.length - 1];
  const capped = above.filter((width) => width <= three);
  return capped.slice(0, 5);
}

export function variantsForFormat(
  variants: readonly IconVariant[],
  format: string,
): IconVariant[] {
  return variants.filter((variant) => variant.format === format);
}

export function srcsetFor(
  variants: readonly IconVariant[],
  format: string,
  target: number,
): string {
  const bySize = new Map<number, IconVariant>();
  for (const variant of variants) {
    if (variant.format === format && typeof variant.size === "number") {
      bySize.set(variant.size, variant);
    }
  }
  const widths = candidateWidths(target);
  const entries: string[] = [];
  for (const width of widths) {
    const variant = bySize.get(width) ?? bySize.get([...bySize.keys()].sort((a, b) => Math.abs(a - width) - Math.abs(b - width))[0]);
    if (variant && !entries.includes(variant.path + " " + variant.size + "w")) {
      entries.push(variant.path + " " + variant.size + "w");
    }
  }
  return entries.join(", ");
}

export function closestVariant(
  variants: readonly IconVariant[],
  format: string,
  target: number,
): IconVariant | undefined {
  const matching = variantsForFormat(variants, format);
  if (matching.length === 0) return undefined;
  return matching.reduce((best, current) => {
    if (!best.size || !current.size) return best;
    return Math.abs(current.size - target) < Math.abs(best.size - target) ? current : best;
  });
}
