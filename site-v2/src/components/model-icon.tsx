import { ICON_RECORDS } from "@/data/icons.generated";
import { closestVariant, srcsetFor, type IconRecordView, type IconSizeToken } from "@/lib/icons";
import { cn } from "@/lib/utils";

export interface ModelIconProps {
  iconName?: string | null;
  vendorId?: string | null;
  /** Human name used for fallback text and the non-decorative alt/label. */
  name?: string | null;
  size?: IconSizeToken;
  priority?: boolean;
  decorative?: boolean;
  className?: string;
}

const RECORDS = ICON_RECORDS as unknown as Record<string, IconRecordView>;

function firstGrapheme(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "?";
  return Array.from(trimmed)[0] ?? "?";
}

/**
 * Creator/vendor mark renderer. Color marks use a pre-rendered
 * <picture> (SVG → WebP srcset → PNG); mono marks use a CSS mask so they
 * inherit currentColor. Missing icons never hide catalog rows: they fall back
 * to a neutral monogram letter block.
 */
export function ModelIcon({
  iconName,
  vendorId,
  name,
  size = 32,
  priority = false,
  decorative = true,
  className,
}: ModelIconProps) {
  const labelName = (name || vendorId || iconName || "Model").trim();
  const record = iconName ? RECORDS[iconName] : undefined;

  if (!record) {
    return (
      <span
        className={cn("model-icon model-icon-fallback", className)}
        style={{
          width: size,
          height: size,
          fontSize: Math.max(10, Math.round(size * 0.38)),
        }}
        {...(decorative
          ? { "aria-hidden": true }
          : { role: "img", "aria-label": labelName + " logo" })}
        dir="auto"
      >
        {firstGrapheme(labelName)}
      </span>
    );
  }

  const svg = record.variants.find((variant) => variant.format === "svg");
  if (record.ink === "mono" && svg) {
    return (
      <span
        className={cn("model-icon model-icon-mask", className)}
        style={{
          width: size,
          height: size,
          WebkitMaskImage: "url(" + svg.path + ")",
          maskImage: "url(" + svg.path + ")",
        }}
        {...(decorative
          ? { "aria-hidden": true }
          : { role: "img", "aria-label": labelName + " logo" })}
      />
    );
  }

  const webpSrcset = srcsetFor(record.variants, "webp", size);
  const pngSrcset = srcsetFor(record.variants, "png", size);
  const pngFallback = closestVariant(record.variants, "png", size)?.path ?? "";
  const svgPath = svg?.path ?? "";

  return (
    <picture
      className={cn("model-icon", className)}
      style={{ width: size, height: size }}
    >
      {svgPath ? <source type="image/svg+xml" srcSet={svgPath} /> : null}
      {webpSrcset ? (
        <source type="image/webp" sizes={size + "px"} srcSet={webpSrcset} />
      ) : null}
      <img
        src={pngFallback}
        srcSet={pngSrcset || undefined}
        sizes={size + "px"}
        width={size}
        height={size}
        alt={decorative ? "" : labelName + " logo"}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        className="model-icon-img"
      />
    </picture>
  );
}
