import {
  CheckIcon,
  ClipboardIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PanelLeftIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { ErrorPanel, LoadingPanel } from "@/components/state-panel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useI18n } from "@/i18n";
import {
  DEFAULT_CORNER_RADIUS,
  backgroundShapePath,
  traceBackgroundShape,
  type IconBackgroundShape,
} from "@/lib/icon-artwork";
import { ICON_FORMATS, ICON_SIZES } from "@/lib/icons";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";

interface IconManifestIndexEntry {
  iconName: string;
  displayName: string;
  vendorIds: string[];
  kind: string;
  ink: string;
  license: string;
  viewBox: string;
  sourceHash: string;
  manifest: string;
}

interface IconManifestIndex {
  schemaVersion: number;
  sourceVersion: string;
  sourceUrl: string;
  generatedAt: string;
  license: string;
  notice: string;
  trademarkNotice: string;
  sizes: number[];
  formats: string[];
  icons: IconManifestIndexEntry[];
}

interface IconVariant {
  format: string;
  size?: number;
  path: string;
  stablePath: string;
  bytes: number;
  sha256: string;
}

interface IconManifestDetail {
  schemaVersion: number;
  iconName: string;
  displayName: string;
  vendorIds: string[];
  kind: string;
  ink: string;
  viewBox: string;
  sourceHash: string;
  sourceSha256: string;
  attribution: {
    license: string;
    copyright: string;
    source: string;
    sourceUrl: string;
    notice: string;
    trademark: string;
    trademarkNotice: string;
  };
  variants: IconVariant[];
}

const RASTER_FORMATS = ICON_FORMATS.filter((format) => format !== "svg") as Array<"png" | "webp" | "avif" | "avif-q60">;

async function fetchSameOriginJson<T>(url: string): Promise<T> {
  if (!url.startsWith("/icons/")) throw new Error("Refusing to fetch outside /icons/: " + url);
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) throw new Error("Request failed (" + response.status + "): " + url);
  return response.json() as Promise<T>;
}

function variantKey(format: string, size?: number): string {
  return format === "svg" ? "svg" : format + ":" + (size ?? 0);
}

function variantFileName(iconName: string, variant: IconVariant): string {
  if (variant.format === "svg") return iconName + "-vector.svg";
  if (variant.format === "avif-q60") return iconName + "-" + variant.size + "-q60.avif";
  return iconName + "-" + variant.size + "." + variant.format;
}

function webSelection(): Set<string> {
  const selection = new Set<string>(["svg"]);
  for (const size of [32, 64, 128]) selection.add("webp:" + size);
  return selection;
}

const MATRIX_FORMATS = ["svg", "png", "webp", "avif", "avif-q60"] as const;

type CustomBackground = "transparent" | "white" | "dark" | "custom";

function backgroundFill(mode: CustomBackground, customColor: string): string | null {
  if (mode === "transparent") return null;
  if (mode === "white") return "#ffffff";
  if (mode === "dark") return "#111113";
  return /^#[0-9a-f]{6}$/i.test(customColor) ? customColor : "#ffffff";
}

function isDarkHex(color: string): boolean {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!match) return false;
  const [r, g, b] = [match[1], match[2], match[3]].map((part) => Number.parseInt(part, 16));
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function iconVectorPath(icon: IconManifestIndexEntry): string {
  return "/icons/" + icon.iconName + "/" + icon.sourceHash + "/vector.svg";
}

function BackgroundShapeLayer({
  fill,
  shape,
  cornerRadius,
}: {
  fill: string | null;
  shape: IconBackgroundShape;
  cornerRadius: number;
}) {
  if (!fill) return null;
  return (
    <svg
      data-slot="icon-background-shape"
      data-shape={shape}
      className="pointer-events-none absolute inset-0 size-full"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={backgroundShapePath(100, shape, cornerRadius)} fill={fill} />
    </svg>
  );
}

function IconArtwork({
  detail,
  previewSource,
  maskImage,
  fill,
  shape,
  cornerRadius,
  previewInk,
  width,
  height,
  accessible,
  label,
  children,
}: {
  detail: IconManifestDetail;
  previewSource: string;
  maskImage: string;
  fill: string | null;
  shape: IconBackgroundShape;
  cornerRadius: number;
  previewInk: "light" | "dark";
  width: string | number;
  height: string | number;
  accessible?: boolean;
  label?: string;
  children?: ReactNode;
}) {
  const monochrome = detail.ink === "mono";
  return (
    <>
      <BackgroundShapeLayer fill={fill} shape={shape} cornerRadius={cornerRadius} />
      {monochrome ? (
        <span
          role={accessible ? "img" : undefined}
          aria-label={accessible ? label : undefined}
          aria-hidden={accessible ? undefined : true}
          className="model-icon-mask relative block max-h-none max-w-none shrink-0"
          style={{
            width,
            height,
            color: previewInk === "dark" ? "#fafafa" : "#18181b",
            WebkitMaskImage: "url(" + maskImage + ")",
            maskImage: "url(" + maskImage + ")",
          }}
        />
      ) : (
        <img
          src={previewSource}
          alt={accessible ? label || "" : ""}
          aria-hidden={accessible ? undefined : true}
          draggable={false}
          className="relative block max-h-none max-w-none shrink-0 object-contain"
          style={{ width, height }}
        />
      )}
      {children}
    </>
  );
}

export function IconsPage() {
  const { t } = useI18n();
  usePageMeta(t("icons.metaTitle"), t("icons.metaDescription"));
  const [params, setParams] = useSearchParams();
  const manifestState = useAsyncData(() => fetchSameOriginJson<IconManifestIndex>("/icons/manifest.json"), []);
  const manifest = manifestState.data;

  const [query, setQuery] = useState("");
  const [selectedName, setSelectedName] = useState(() => params.get("icon") || "");
  const [selection, setSelection] = useState<Set<string>>(() => {
    const formatParam = (params.get("formats") || "").trim();
    const sizeParam = (params.get("sizes") || "").trim();
    const formats = formatParam
      ? formatParam.split(",").map((value) => value.trim()).filter(Boolean)
      : [];
    const sizes = sizeParam
      ? sizeParam
          .split(",")
          .map((value) => Number(value.trim()))
          .filter((value) => Number.isFinite(value) && value > 0)
      : [];
    if (formats.length > 0) {
      const next = new Set<string>();
      for (const format of formats) {
        if (format === "svg") next.add("svg");
        else for (const size of sizes.length > 0 ? sizes : [32, 64, 128]) next.add(format + ":" + size);
      }
      return next;
    }
    return sizes.length > 0
      ? new Set(sizes.map((size) => "webp:" + size).concat("svg"))
      : webSelection();
  });
  const [status, setStatus] = useState<{ kind: "info" | "success" | "error"; text: string } | null>(null);
  const [copyFallback, setCopyFallback] = useState<string | null>(null);
  const [allZipBuilding, setAllZipBuilding] = useState(false);
  const [previewInk, setPreviewInk] = useState<"light" | "dark">(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light",
  );
  const [customSize, setCustomSize] = useState(512);
  const [customFormat, setCustomFormat] = useState("png");
  const [customQuality, setCustomQuality] = useState("0.85");
  const [customBackground, setCustomBackground] = useState<CustomBackground>("transparent");
  const [customBgColor, setCustomBgColor] = useState("#ffffff");
  const [customShape, setCustomShape] = useState<IconBackgroundShape>("square");
  const [customCornerRadius, setCustomCornerRadius] = useState(DEFAULT_CORNER_RADIUS);
  const [customScale, setCustomScale] = useState(100);
  const [viewMode, setViewMode] = useState<"preview" | "matrix">("preview");
  const [railOpen, setRailOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ active: boolean; anchor: { row: number; col: number } | null }>({
    active: false,
    anchor: null,
  });

  useEffect(() => {
    if (!manifest || selectedName) return;
    const picked =
      manifest.icons.find((icon) => icon.iconName === "deepseek") ?? manifest.icons[0];
    if (picked) setSelectedName(picked.iconName);
  }, [manifest, selectedName]);

  const selectedEntry = manifest?.icons.find((icon) => icon.iconName === selectedName) ?? null;
  const detailState = useAsyncData(
    () =>
      selectedEntry
        ? fetchSameOriginJson<IconManifestDetail>(selectedEntry.manifest)
        : Promise.resolve(null),
    [selectedEntry?.manifest],
  );
  const detail = detailState.data;

  const filteredIcons = useMemo(() => {
    const icons = manifest?.icons ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return icons;
    return icons.filter((icon) =>
      [icon.iconName, icon.displayName, icon.kind, ...icon.vendorIds]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [manifest, query]);

  useEffect(() => {
    if (!detail) return;
    const formats = new Set<string>();
    const sizes = new Set<number>();
    for (const variant of detail.variants) {
      if (!selection.has(variantKey(variant.format, variant.size))) continue;
      formats.add(variant.format);
      if (variant.size) sizes.add(variant.size);
    }
    const next = new URLSearchParams();
    next.set("icon", detail.iconName);
    if (formats.size > 0) next.set("formats", [...formats].join(","));
    if (sizes.size > 0) next.set("sizes", [...sizes].sort((a, b) => a - b).join(","));
    // Keep the locale parameter so LocaleProvider does not immediately add it
    // back and trigger an endless route replacement loop.
    const lang = params.get("lang");
    if (lang) next.set("lang", lang);
    const text = next.toString();
    if (text !== params.toString()) setParams(next, { replace: true });
  }, [detail, selection, params, setParams]);

  // Draw the custom-size canvas whenever the source, size, background, scale
  // or mono ink changes.
  useEffect(() => {
    if (!detail) return;
    const svgVariant = detail.variants.find((variant) => variant.format === "svg");
    const source = svgVariant?.path ?? detail.variants.find((variant) => variant.format === "webp")?.path;
    if (!source) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      canvas.width = customSize;
      canvas.height = customSize;
      const context = canvas.getContext("2d");
      if (!context) return;
      const fill = backgroundFill(customBackground, customBgColor);
      context.clearRect(0, 0, customSize, customSize);
      if (fill) {
        context.fillStyle = fill;
        traceBackgroundShape(context, customSize, customShape, customCornerRadius);
        context.fill();
      }
      const drawSize = (customSize * customScale) / 100;
      const offset = (customSize - drawSize) / 2;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      if (detail.ink === "mono") {
        const inkCanvas = document.createElement("canvas");
        inkCanvas.width = customSize;
        inkCanvas.height = customSize;
        const inkContext = inkCanvas.getContext("2d");
        if (!inkContext) return;
        inkContext.imageSmoothingEnabled = true;
        inkContext.imageSmoothingQuality = "high";
        inkContext.drawImage(image, offset, offset, drawSize, drawSize);
        inkContext.globalCompositeOperation = "source-in";
        inkContext.fillStyle = previewInk === "dark" ? "#fafafa" : "#18181b";
        inkContext.fillRect(0, 0, customSize, customSize);
        context.drawImage(inkCanvas, 0, 0);
      } else {
        context.drawImage(image, offset, offset, drawSize, drawSize);
      }
    };
    image.src = source;
    return () => {
      cancelled = true;
    };
  }, [detail, customSize, customBackground, customBgColor, customShape, customCornerRadius, customScale, previewInk]);

  function chooseBackground(mode: CustomBackground): void {
    setCustomBackground(mode);
    if (detail?.ink !== "mono") return;
    if (mode === "dark") setPreviewInk("dark");
    else if (mode === "white") setPreviewInk("light");
  }

  function chooseCustomBackground(color: string): void {
    setCustomBgColor(color);
    setCustomBackground("custom");
    if (detail?.ink === "mono") setPreviewInk(isDarkHex(color) ? "dark" : "light");
  }

  const selectedVariants = useMemo(
    () =>
      detail
        ? detail.variants.filter((variant) => selection.has(variantKey(variant.format, variant.size)))
        : [],
    [detail, selection],
  );
  const totalBytes = selectedVariants.reduce((sum, variant) => sum + variant.bytes, 0);

  function toggleKey(key: string, force?: boolean): void {
    setSelection((previous) => {
      const next = new Set(previous);
      const active = force ?? !next.has(key);
      if (active) next.add(key);
      else next.delete(key);
      return next;
    });
    setStatus(null);
  }

  function toggleFormatRow(format: string): void {
    const keys =
      format === "svg"
        ? ["svg"]
        : manifest!.sizes.map((size) => format + ":" + size);
    const allSelected = keys.every((key) => selection.has(key));
    setSelection((previous) => {
      const next = new Set(previous);
      for (const key of keys) {
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
    setStatus(null);
  }

  function toggleSizeColumn(size: number): void {
    const keys = MATRIX_FORMATS.filter((format) => format !== "svg").map((format) => format + ":" + size);
    const allSelected = keys.every((key) => selection.has(key));
    setSelection((previous) => {
      const next = new Set(previous);
      for (const key of keys) {
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
    setStatus(null);
  }

  function applyPreset(preset: "web" | "favicon" | "full" | "clear"): void {
    if (preset === "clear") {
      setSelection(new Set());
      setStatus(null);
      return;
    }
    if (preset === "web") {
      setSelection(webSelection());
      setStatus(null);
      return;
    }
    if (preset === "favicon") {
      setSelection(new Set(["png:32", "png:48", "png:192"]));
      setStatus(null);
      return;
    }
    const next = new Set<string>(["svg"]);
    for (const format of RASTER_FORMATS) {
      for (const size of ICON_SIZES) next.add(format + ":" + size);
    }
    setSelection(next);
    setStatus(null);
  }

  function selectRange(toRow: number, toCol: number, anchor: { row: number; col: number }): void {
    const rowMin = Math.min(anchor.row, toRow);
    const rowMax = Math.max(anchor.row, toRow);
    const colMin = Math.min(anchor.col, toCol);
    const colMax = Math.max(anchor.col, toCol);
    setSelection((previous) => {
      const next = new Set(previous);
      for (let row = rowMin; row <= rowMax; row += 1) {
        const format = MATRIX_FORMATS[row];
        for (let col = colMin; col <= colMax; col += 1) {
          const size = ICON_SIZES[col];
          next.add(format === "svg" ? "svg" : format + ":" + size);
        }
      }
      return next;
    });
    setStatus(null);
  }

  async function copySvg(): Promise<void> {
    const svg = detail?.variants.find((variant) => variant.format === "svg");
    if (!svg) return;
    try {
      const response = await fetch(svg.stablePath, { credentials: "same-origin" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const text = await response.text();
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
      setCopyFallback(null);
      setStatus({ kind: "success", text: t("icons.copiedSvg") });
    } catch (error) {
      const svgText = await fetch(svg.stablePath).then((response) => response.text()).catch(() => "");
      setCopyFallback(svgText || null);
      setStatus({
        kind: "error",
        text: t("icons.copyFailed", { error: error instanceof Error ? error.message : String(error) }),
      });
    }
  }

  async function copyPng(): Promise<void> {
    const png = detail?.variants.find((variant) => variant.format === "png" && variant.size === 128) ??
      detail?.variants.find((variant) => variant.format === "png" && variant.size === 512);
    if (!png) return;
    try {
      const response = await fetch(png.stablePath, { credentials: "same-origin" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const blob = await response.blob();
      const ItemCtor = (globalThis as unknown as {
        ClipboardItem?: {
          new (items: Record<string, Blob>): ClipboardItem;
          supports?: (type: string) => boolean;
        };
      }).ClipboardItem;
      if (!navigator.clipboard?.write || !ItemCtor) throw new Error("image clipboard unavailable");
      if (ItemCtor.supports && !ItemCtor.supports("image/png")) {
        throw new Error("image/png is not supported on this clipboard");
      }
      await navigator.clipboard.write([new ItemCtor({ "image/png": blob })]);
      setStatus({ kind: "success", text: t("icons.copiedPng", { size: png.size ?? 0 }) });
    } catch (error) {
      setStatus({
        kind: "error",
        text: t("icons.copyPngFailed", { error: error instanceof Error ? error.message : String(error) }),
      });
    }
  }

  async function downloadAllIconsZip(): Promise<void> {
    if (!manifest || allZipBuilding) return;
    setAllZipBuilding(true);
    setStatus({ kind: "info", text: t("icons.allZipBuilding") });
    try {
      const { downloadZip } = await import("client-zip");
      const files: Array<{ name: string; input: Blob }> = [];
      let variantBytes = 0;
      for (const icon of manifest.icons) {
        for (const suffix of ["vector.svg", "512.png"] as const) {
          const path = "/icons/" + icon.iconName + "/" + suffix;
          const response = await fetch(path, { credentials: "same-origin" });
          if (!response.ok) throw new Error(t("icons.fileReadFailed", { path, status: response.status }));
          const blob = await response.blob();
          files.push({ name: icon.iconName + "/" + suffix, input: blob });
          variantBytes += blob.size;
        }
      }
      for (const [name, path] of [
        ["LICENSE-lobe-icons", "/icons/LICENSE-lobe-icons"],
        ["NOTICE", "/icons/NOTICE"],
      ] as const) {
        const response = await fetch(path, { credentials: "same-origin" });
        if (!response.ok) throw new Error(t("icons.fileReadFailed", { path, status: response.status }));
        files.push({ name, input: await response.blob() });
      }
      files.push({
        name: "manifest.json",
        input: new Blob(
          [
            JSON.stringify(
              {
                schemaVersion: 1,
                pack: "all-icons",
                sourceVersion: manifest.sourceVersion,
                generatedAt: manifest.generatedAt,
                background: "transparent",
                formats: ["svg", "png"],
                pngSize: 512,
                license: manifest.license,
                notice: manifest.notice,
                icons: manifest.icons.map((icon) => ({
                  iconName: icon.iconName,
                  displayName: icon.displayName,
                  vendorIds: icon.vendorIds,
                  kind: icon.kind,
                  ink: icon.ink,
                  viewBox: icon.viewBox,
                  sourceHash: icon.sourceHash,
                  files: [icon.iconName + "/vector.svg", icon.iconName + "/512.png"],
                })),
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      });
      const response = downloadZip(files);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "models-json-icons.zip";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus({
        kind: "success",
        text: t("icons.allZipBuilt", { count: manifest.icons.length, bytes: variantBytes }),
      });
    } catch (error) {
      setStatus({
        kind: "error",
        text: t("icons.allZipFailed", { error: error instanceof Error ? error.message : String(error) }),
      });
    } finally {
      setAllZipBuilding(false);
    }
  }

  async function downloadSelectionZip(): Promise<void> {
    if (!detail || selectedVariants.length === 0) return;
    if (
      (selectedVariants.length > 512 || totalBytes > 25 * 1024 * 1024) &&
      typeof window !== "undefined" &&
      !window.confirm(t("icons.zipConfirm", { count: selectedVariants.length, bytes: totalBytes }))
    ) {
      return;
    }
    setStatus({ kind: "info", text: t("icons.zipBuilding") });
    try {
      const { downloadZip } = await import("client-zip");
      const files: Array<{ name: string; input: Blob }> = [];
      for (const variant of selectedVariants) {
        const response = await fetch(variant.path, { credentials: "same-origin" });
        if (!response.ok) throw new Error(t("icons.fileReadFailed", { path: variant.path, status: response.status }));
        files.push({ name: variantFileName(detail.iconName, variant), input: await response.blob() });
      }
      for (const [name, path] of [
        ["LICENSE-lobe-icons", "/icons/LICENSE-lobe-icons"],
        ["NOTICE", "/icons/NOTICE"],
      ] as const) {
        const response = await fetch(path, { credentials: "same-origin" });
        if (!response.ok) throw new Error(t("icons.fileReadFailed", { path, status: response.status }));
        files.push({ name, input: await response.blob() });
      }
      files.push({
        name: "manifest.json",
        input: new Blob(
          [
            JSON.stringify(
              {
                iconName: detail.iconName,
                sourceVersion: manifest?.sourceVersion ?? null,
                generatedAt: manifest?.generatedAt ?? null,
                variants: selectedVariants.map((variant) => ({
                  format: variant.format,
                  ...(variant.size ? { size: variant.size } : {}),
                  path: variant.path,
                  bytes: variant.bytes,
                  sha256: variant.sha256,
                })),
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      });
      const response = downloadZip(files);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = detail.iconName + "-icons.zip";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus({
        kind: "success",
        text: t("icons.zipBuilt", { count: selectedVariants.length, bytes: totalBytes }),
      });
    } catch (error) {
      setStatus({
        kind: "error",
        text: t("icons.zipFailed", { error: error instanceof Error ? error.message : String(error) }),
      });
    }
  }

  function downloadCustomRender(): void {
    const canvas = canvasRef.current;
    if (!canvas || !detail) return;
    const mime =
      customFormat === "webp" ? "image/webp" : customFormat === "avif" ? "image/avif" : "image/png";
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setStatus({ kind: "error", text: t("icons.customEncodeFailed") });
          return;
        }
        if (blob.type !== mime) {
          setStatus({
            kind: "error",
            text: t("icons.customFallback", { actual: blob.type || t("icons.unknownType"), expected: mime }),
          });
        }
        const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/avif" ? "avif" : "png";
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = detail.iconName + "-custom-" + customSize + "." + ext;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (blob.type === mime) {
          setStatus({
            kind: "success",
            text: t("icons.customDownloaded", { size: customSize, format: ext.toUpperCase() }),
          });
        }
      },
      mime,
      customFormat === "png" ? undefined : Number(customQuality),
    );
  }

  if (manifestState.status === "loading") {
    return <LoadingPanel label={t("icons.title")} rows={4} />;
  }
  if (manifestState.status === "error" || !manifest) {
    return (
      <ErrorPanel
        title={t("icons.loadError")}
        error={manifestState.error ?? new Error("Icon manifest is missing")}
        onRetry={manifestState.retry}
      />
    );
  }
  const svgVariant = detail?.variants.find((variant) => variant.format === "svg");
  const previewSource =
    svgVariant?.stablePath ??
    detail?.variants.find((variant) => variant.format === "webp" && variant.size === 128)?.stablePath ??
    detail?.variants.find((variant) => variant.format === "png" && variant.size === 128)?.stablePath ??
    "";
  const png128 =
    detail?.variants.find((variant) => variant.format === "png" && variant.size === 128) ??
    detail?.variants.find((variant) => variant.format === "png" && variant.size === 512);
  const fill = backgroundFill(customBackground, customBgColor);
  const maskImage = svgVariant?.stablePath ?? previewSource;

  const railContent = (
    <>
      <div className="shrink-0 p-3">
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute inset-y-0 start-2.5 my-auto size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label={t("icons.filterLabel")}
            placeholder={t("icons.filterPlaceholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-9 ps-8"
          />
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1" contentClassName="space-y-1 px-2 pb-3">
        {filteredIcons.length === 0 ? (
          <p className="px-1 py-2 text-sm text-muted-foreground">
            {t("icons.noMatches", { query: query.trim() })}
          </p>
        ) : (
          <ul className="space-y-1">
            {filteredIcons.map((icon) => {
              const active = icon.iconName === selectedName;
              return (
                <li key={icon.iconName}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedName(icon.iconName);
                      setStatus(null);
                      setCopyFallback(null);
                      setRailOpen(false);
                    }}
                    aria-current={active ? "true" : undefined}
                    className={
                      "flex min-h-11 w-full items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-start text-sm transition-colors " +
                      (active
                        ? "border-brand/60 bg-brand-muted/70 text-foreground shadow-[inset_0_1px_0_var(--glass-inner)]"
                        : "border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground")
                    }
                  >
                    {icon.ink === "mono" ? (
                      <span
                        className="model-icon-mask size-5 shrink-0"
                        aria-hidden="true"
                        style={{
                          WebkitMaskImage: "url(" + iconVectorPath(icon) + ")",
                          maskImage: "url(" + iconVectorPath(icon) + ")",
                        }}
                      />
                    ) : (
                      <img
                        src={iconVectorPath(icon)}
                        alt=""
                        aria-hidden="true"
                        loading="lazy"
                        className="size-5 shrink-0 object-contain"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs">{icon.iconName}</span>
                      <span className="block truncate text-[0.65rem] text-muted-foreground">{icon.displayName}</span>
                    </span>
                    <span className="shrink-0 text-[0.65rem] text-muted-foreground">{icon.ink}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </ScrollArea>
    </>
  );

  return (
    <div className="app-shell relative">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 bg-background/65 px-3 py-2.5 backdrop-blur lg:px-5">
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          className="lg:hidden"
          aria-label={t("icons.browse")}
          title={t("icons.browse")}
          onClick={() => setRailOpen(true)}
        >
          <PanelLeftIcon aria-hidden="true" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight sm:text-xl md:text-2xl">{t("icons.title")}</h1>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9"
          onClick={() => void downloadAllIconsZip()}
          disabled={allZipBuilding}
          aria-label={t("icons.downloadAllTitle")}
          title={t("icons.downloadAllTitle")}
        >
          <DownloadIcon aria-hidden="true" />
          <span className="hidden sm:inline">{t("icons.downloadAll", { count: manifest.icons.length })}</span>
        </Button>
        <div
          role="tablist"
          aria-label={t("icons.viewSwitch")}
          className="order-last inline-flex w-full shrink-0 rounded-xl border border-border/70 bg-muted/35 p-0.5 lg:order-none lg:ms-auto lg:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "preview"}
            onClick={() => setViewMode("preview")}
            className={
              "h-8 flex-1 rounded-lg px-3 text-xs font-medium transition-colors lg:flex-none " +
              (viewMode === "preview"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground")
            }
          >
            {t("icons.viewPreview")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "matrix"}
            onClick={() => setViewMode("matrix")}
            className={
              "h-8 flex-1 rounded-lg px-3 text-xs font-medium transition-colors lg:flex-none " +
              (viewMode === "matrix"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground")
            }
          >
            {t("icons.viewMatrix")}
          </button>
        </div>
      </header>

      {status ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-50 mx-auto flex max-w-lg flex-col gap-2 px-3">
          {status.kind === "error" ? (
            <Alert variant="destructive" className="pointer-events-auto bg-popover shadow-lg">
              <AlertDescription>
                <p role="status" aria-live="polite">{status.text}</p>
              </AlertDescription>
            </Alert>
          ) : (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto mx-auto max-w-full rounded-full border border-border/70 bg-popover/95 px-4 py-1.5 text-center text-xs text-muted-foreground shadow-lg backdrop-blur"
            >
              {status.text}
            </div>
          )}
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1">
        <aside className="hidden min-h-0 w-60 shrink-0 flex-col border-e border-border/60 bg-background/30 lg:flex">
          {railContent}
        </aside>

        {railOpen ? (
          <>
            <div
              className="absolute inset-0 z-30 bg-background/55 backdrop-blur-[2px] lg:hidden"
              onClick={() => setRailOpen(false)}
              aria-hidden="true"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label={t("icons.browse")}
              className="absolute inset-y-0 start-0 z-40 flex w-[min(20rem,100%)] flex-col border-e border-border/70 bg-background shadow-2xl lg:hidden"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
                <p className="text-sm font-semibold">{t("icons.browse")}</p>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("icons.close")}
                  title={t("icons.close")}
                  onClick={() => setRailOpen(false)}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </div>
              {railContent}
            </aside>
          </>
        ) : null}

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {detailState.status === "loading" && !detail ? (
            <ScrollArea className="min-h-0 flex-1" contentClassName="p-4">
              <LoadingPanel label={t("icons.loadingDetail")} rows={2} />
            </ScrollArea>
          ) : detailState.status === "error" ? (
            <ScrollArea className="min-h-0 flex-1" contentClassName="p-4">
              <ErrorPanel
                title={t("icons.iconLoadError")}
                error={detailState.error ?? new Error("Unknown icon error")}
                onRetry={detailState.retry}
              />
            </ScrollArea>
          ) : detail ? (
            viewMode === "matrix" ? (
              <ScrollArea className="min-h-0 flex-1" contentClassName="p-4">
                <div className="mx-auto max-w-[1500px]">
                  <Card className="shadow-none">
                    <CardHeader className="pb-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="text-base">{t("icons.matrixTitle")}</CardTitle>
                          <CardDescription className="mt-1 text-xs">{t("icons.matrixDesc")}</CardDescription>
                        </div>
                        <span className="font-mono text-xs text-muted-foreground">{detail.iconName}</span>
                      </div>
                    </CardHeader>
                    <CardContent className="min-w-0 space-y-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("web")}>
                          {t("icons.webSet")}
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("favicon")}>
                          {t("icons.faviconSet")}
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("full")}>
                          {t("icons.fullSet")}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => applyPreset("clear")}>
                          {t("icons.clear")}
                        </Button>
                        <p className="ms-auto text-xs text-muted-foreground" role="status" aria-live="polite">
                          {t("icons.selected", { count: selectedVariants.length, bytes: totalBytes })}
                        </p>
                      </div>
                      <div className="p-1">
                        <Table className="icon-matrix-table">
                          <TableCaption>
                            {t("icons.matrixCaption", { name: detail.displayName })}
                          </TableCaption>
                          <TableHeader>
                            <TableRow>
                              <TableHead scope="col" className="text-start">
                                {t("icons.formatColumn")}
                              </TableHead>
                              {ICON_SIZES.map((size) => (
                                <TableHead key={size} scope="col">
                                  <button
                                    type="button"
                                    className="min-h-11 px-1 text-xs underline-offset-2 hover:underline"
                                    onClick={() => toggleSizeColumn(size)}
                                  >
                                    {size}px
                                  </button>
                                </TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {MATRIX_FORMATS.map((format, row) => {
                              const rowLabel = format === "avif-q60" ? "AVIF q60" : format.toUpperCase();
                              return (
                                <TableRow key={format}>
                                  <TableHead scope="row" className="text-start">
                                    <button
                                      type="button"
                                      className="min-h-11 px-1 font-medium underline-offset-2 hover:underline"
                                      onClick={() => toggleFormatRow(format)}
                                    >
                                      {rowLabel}
                                    </button>
                                  </TableHead>
                                  {ICON_SIZES.map((size, col) => {
                                    const key = variantKey(format, size);
                                    const pressed = selection.has(key);
                                    const rangeClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
                                      if (event.shiftKey && dragRef.current.anchor) {
                                        selectRange(row, col, dragRef.current.anchor);
                                        return;
                                      }
                                      if (format === "svg") toggleKey("svg");
                                      else toggleKey(format + ":" + size);
                                      dragRef.current.anchor = { row, col };
                                    };
                                    return (
                                      <TableCell key={size}>
                                        <button
                                          type="button"
                                          className="icon-cell"
                                          aria-label={rowLabel + " " + size + " px"}
                                          aria-pressed={pressed}
                                          onMouseDown={(event) => {
                                            if (event.shiftKey) return;
                                            dragRef.current = { active: true, anchor: { row, col } };
                                          }}
                                          onMouseEnter={() => {
                                            const drag = dragRef.current;
                                            if (!drag.active || !drag.anchor) return;
                                            selectRange(row, col, drag.anchor);
                                          }}
                                          onMouseUp={() => {
                                            if (dragRef.current.active && dragRef.current.anchor) {
                                              selectRange(row, col, dragRef.current.anchor);
                                            }
                                            dragRef.current.active = false;
                                          }}
                                          onClick={rangeClick}
                                        >
                                          {pressed ? "✓" : format === "svg" ? "SVG" : ""}
                                        </button>
                                      </TableCell>
                                    );
                                  })}
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          onClick={() => void downloadSelectionZip()}
                          disabled={selectedVariants.length === 0}
                        >
                          <DownloadIcon aria-hidden="true" />
                          {t("icons.downloadZip", { files: selectedVariants.length })}
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-3 text-[0.7rem] text-muted-foreground">
                        <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" />
                        {t("icons.staticFiles", {
                          variants: detail.variants.length,
                          sizes: manifest.sizes.join(", "),
                          formats: manifest.formats.join(", "),
                        })}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </ScrollArea>
            ) : (
              <ScrollArea className="min-h-0 flex-1" contentClassName="p-4 lg:p-5">
                <div className="mx-auto grid max-w-[1500px] gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
                  <section className="min-w-0 space-y-3" aria-label={detail.displayName}>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/30">
                        {detail.ink === "mono" ? (
                          <span
                            className="model-icon-mask size-5"
                            aria-hidden="true"
                            style={{
                              WebkitMaskImage: "url(" + maskImage + ")",
                              maskImage: "url(" + maskImage + ")",
                            }}
                          />
                        ) : (
                          <img src={previewSource} alt="" aria-hidden="true" className="size-5 object-contain" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate text-base font-semibold tracking-tight">{detail.displayName}</h2>
                        <p className="mt-0.5 truncate font-mono text-[0.7rem] text-muted-foreground">
                          <span>{detail.iconName}</span>
                          <span className="px-1" aria-hidden="true">/</span>
                          <span>{detail.viewBox}</span>
                          <span className="px-1" aria-hidden="true">/</span>
                          <span>{detail.ink}</span>
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">{detail.kind}</span>
                        {detail.ink === "mono" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7"
                            onClick={() => setPreviewInk(previewInk === "light" ? "dark" : "light")}
                          >
                            {t("icons.previewInk", { ink: previewInk })}
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="p-0 sm:p-2">
                      <div className="flex flex-col items-center gap-5">
                        <div className="relative flex aspect-square w-full max-w-[23rem] items-center justify-center overflow-hidden rounded-2xl checkerboard">
                          <IconArtwork
                            detail={detail}
                            previewSource={previewSource}
                            maskImage={maskImage}
                            fill={fill}
                            shape={customShape}
                            cornerRadius={customCornerRadius}
                            previewInk={previewInk}
                            width={customScale + "%"}
                            height={customScale + "%"}
                            accessible
                            label={t("icons.logoAria", { name: detail.displayName })}
                          >
                            <canvas
                              ref={canvasRef}
                              width={customSize}
                              height={customSize}
                              aria-label={t("icons.customCanvasAria", { size: customSize })}
                              aria-hidden="true"
                              className="pointer-events-none absolute size-px opacity-0"
                            />
                          </IconArtwork>
                        </div>

                        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[0.65rem] text-muted-foreground">
                          <span>{t("icons.actualSize")}</span>
                          {[16, 32, 64].map((size) => {
                            const scaled = Math.max(1, Math.round((size * customScale) / 100));
                            return (
                              <span key={size} className="flex items-center gap-1.5">
                                <span
                                  className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-md checkerboard"
                                  style={{ width: size, height: size }}
                                >
                                  <IconArtwork
                                    detail={detail}
                                    previewSource={previewSource}
                                    maskImage={maskImage}
                                    fill={fill}
                                    shape={customShape}
                                    cornerRadius={customCornerRadius}
                                    previewInk={previewInk}
                                    width={scaled}
                                    height={scaled}
                                  />
                                </span>
                                <span className="price-figure">{size}px</span>
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-5 space-y-3 border-t border-border/50 pt-4">
                        <div className="flex flex-wrap items-center gap-2">
                          {svgVariant ? (
                            <a
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-sm hover:bg-muted/50"
                              href={svgVariant.stablePath}
                              download={detail.iconName + "-vector.svg"}
                            >
                              <DownloadIcon className="size-3.5" aria-hidden="true" />
                              {t("icons.downloadSvg")}
                            </a>
                          ) : null}
                          {png128 ? (
                            <a
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-sm hover:bg-muted/50"
                              href={png128.stablePath}
                              download={detail.iconName + "-" + png128.size + ".png"}
                            >
                              <DownloadIcon className="size-3.5" aria-hidden="true" />
                              {t("icons.downloadPng", { size: png128.size ?? 512 })}
                            </a>
                          ) : null}
                          <Button type="button" size="sm" variant="outline" onClick={() => void copySvg()}>
                            <ClipboardIcon aria-hidden="true" />
                            {t("icons.copySvg")}
                          </Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => void copyPng()}>
                            <ClipboardIcon aria-hidden="true" />
                            {t("icons.copyPng")}
                          </Button>
                        </div>
                        {copyFallback ? (
                          <div className="space-y-1">
                            <p className="text-xs text-muted-foreground">{t("icons.svgSourceLabel")}</p>
                            <textarea
                              readOnly
                              aria-label={t("icons.svgSourceAria")}
                              value={copyFallback}
                              rows={4}
                              className="w-full rounded-lg bg-muted/30 p-2 font-mono text-xs"
                              onFocus={(event) => event.currentTarget.select()}
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </section>

                  <aside className="min-w-0 space-y-3 xl:sticky xl:top-0">
                    <Card className="shadow-none">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-sm">{t("icons.customTitle")}</CardTitle>
                        <CardDescription className="text-xs leading-relaxed">{t("icons.customDesc")}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <Label htmlFor="icon-custom-size" className="text-xs text-muted-foreground">
                              {t("icons.customSize")}
                            </Label>
                            <Input
                              id="icon-custom-size"
                              type="number"
                              min={16}
                              max={1024}
                              aria-label={t("icons.customSize")}
                              value={customSize}
                              onChange={(event) =>
                                setCustomSize(
                                  Math.max(16, Math.min(1024, Math.round(Number(event.target.value) || 128))),
                                )
                              }
                              className="price-figure"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="icon-custom-format" className="text-xs text-muted-foreground">
                              {t("icons.customFormat")}
                            </Label>
                            <Select
                              items={[
                                { value: "png", label: "PNG" },
                                { value: "webp", label: "WebP" },
                                { value: "avif", label: t("icons.avifIfSupported") },
                              ]}
                              value={customFormat}
                              onValueChange={(value) => setCustomFormat(value || "png")}
                            >
                              <SelectTrigger
                                id="icon-custom-format"
                                aria-label={t("icons.customFormat")}
                                className="w-full"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="png">PNG</SelectItem>
                                <SelectItem value="webp">WebP</SelectItem>
                                <SelectItem value="avif">{t("icons.avifIfSupported")}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        {customFormat !== "png" ? (
                          <div className="space-y-1.5">
                            <Label htmlFor="icon-custom-quality" className="text-xs text-muted-foreground">
                              {t("icons.customQuality")}
                            </Label>
                            <Input
                              id="icon-custom-quality"
                              type="number"
                              min={0.1}
                              max={1}
                              step={0.05}
                              aria-label={t("icons.customQuality")}
                              value={customQuality}
                              onChange={(event) =>
                                setCustomQuality(
                                  String(Math.max(0.1, Math.min(1, Number(event.target.value) || 0.85))),
                                )
                              }
                              className="price-figure"
                            />
                          </div>
                        ) : null}

                        <div className="space-y-1.5">
                          <Label className="text-xs text-muted-foreground">{t("icons.customBackground")}</Label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant={customBackground === "transparent" ? "secondary" : "outline"}
                              aria-pressed={customBackground === "transparent"}
                              className="justify-start"
                              onClick={() => chooseBackground("transparent")}
                            >
                              <span
                                className="checkerboard size-3.5 rounded-[4px] border border-border"
                                aria-hidden="true"
                              />
                              {t("icons.bgTransparent")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={customBackground === "white" ? "secondary" : "outline"}
                              aria-pressed={customBackground === "white"}
                              className="justify-start"
                              onClick={() => chooseBackground("white")}
                            >
                              <span
                                className="size-3.5 rounded-[4px] border border-border bg-white"
                                aria-hidden="true"
                              />
                              {t("icons.bgWhite")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={customBackground === "dark" ? "secondary" : "outline"}
                              aria-pressed={customBackground === "dark"}
                              className="justify-start"
                              onClick={() => chooseBackground("dark")}
                            >
                              <span
                                className="size-3.5 rounded-[4px] border border-border bg-[#111113]"
                                aria-hidden="true"
                              />
                              {t("icons.bgDark")}
                            </Button>
                            <label
                              className={
                                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors " +
                                (customBackground === "custom"
                                  ? "border-primary bg-secondary text-secondary-foreground"
                                  : "border-border bg-background hover:bg-muted")
                              }
                              onClick={() => chooseBackground("custom")}
                            >
                              <input
                                type="color"
                                aria-label={t("icons.bgCustom")}
                                value={customBgColor}
                                onChange={(event) => chooseCustomBackground(event.target.value)}
                                className="size-4 cursor-pointer rounded border-0 bg-transparent p-0"
                              />
                              {t("icons.bgCustom")}
                            </label>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs text-muted-foreground">
                            {t("icons.backgroundShape")}
                          </Label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant={customShape === "square" ? "secondary" : "outline"}
                              aria-pressed={customShape === "square"}
                              className="justify-start"
                              onClick={() => setCustomShape("square")}
                            >
                              <svg className="size-3.5 shrink-0" viewBox="0 0 100 100" aria-hidden="true">
                                <path d={backgroundShapePath(100, "square", 0)} fill="currentColor" />
                              </svg>
                              {t("icons.shapeSquare")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={customShape === "superellipse" ? "secondary" : "outline"}
                              aria-pressed={customShape === "superellipse"}
                              className="justify-start"
                              onClick={() => setCustomShape("superellipse")}
                            >
                              <svg className="size-3.5 shrink-0" viewBox="0 0 100 100" aria-hidden="true">
                                <path
                                  d={backgroundShapePath(100, "superellipse", customCornerRadius)}
                                  fill="currentColor"
                                />
                              </svg>
                              {t("icons.shapeSuperellipse")}
                            </Button>
                          </div>
                        </div>

                        {customShape === "superellipse" ? (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <Label htmlFor="icon-custom-radius" className="text-xs text-muted-foreground">
                                {t("icons.cornerRadius")}
                              </Label>
                              <span className="price-figure text-xs text-muted-foreground">
                                {customCornerRadius}%
                              </span>
                            </div>
                            <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-3">
                              <input
                                type="range"
                                aria-label={t("icons.cornerRadiusAria")}
                                min={0}
                                max={50}
                                step={1}
                                value={customCornerRadius}
                                onChange={(event) =>
                                  setCustomCornerRadius(
                                    Math.max(0, Math.min(50, Math.round(Number(event.target.value) || 0))),
                                  )
                                }
                                className="range-input h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-[var(--brand)]"
                              />
                              <Input
                                id="icon-custom-radius"
                                type="number"
                                min={0}
                                max={50}
                                step={1}
                                value={customCornerRadius}
                                onChange={(event) =>
                                  setCustomCornerRadius(
                                    Math.max(0, Math.min(50, Math.round(Number(event.target.value) || 0))),
                                  )
                                }
                                className="price-figure text-end"
                              />
                            </div>
                          </div>
                        ) : null}

                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="icon-custom-scale" className="text-xs text-muted-foreground">
                              {t("icons.foregroundScale")}
                            </Label>
                            <span className="price-figure text-xs text-muted-foreground">{customScale}%</span>
                          </div>
                          <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-3">
                            <input
                              type="range"
                              aria-label={t("icons.foregroundScaleAria")}
                              min={10}
                              max={200}
                              step={1}
                              value={customScale}
                              onChange={(event) => setCustomScale(Number(event.target.value))}
                              className="range-input h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-[var(--brand)]"
                            />
                            <Input
                              id="icon-custom-scale"
                              type="number"
                              min={10}
                              max={200}
                              step={1}
                              value={customScale}
                              onChange={(event) =>
                                setCustomScale(
                                  Math.max(10, Math.min(200, Math.round(Number(event.target.value) || 100))),
                                )
                              }
                              className="price-figure text-end"
                            />
                          </div>
                        </div>

                        <Button type="button" onClick={downloadCustomRender} className="h-10 w-full">
                          <DownloadIcon aria-hidden="true" />
                          {t("icons.downloadRerender")}
                        </Button>
                        <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                          {t("icons.customNote")}
                        </p>
                      </CardContent>
                    </Card>

                    <div className="space-y-2.5 p-1 text-xs">
                      <p className="leading-relaxed text-muted-foreground">{detail.attribution.trademark}</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {detail.attribution.license}, {detail.attribution.copyright}
                      </p>
                      <p className="break-all text-[0.7rem] text-muted-foreground">
                        {t("icons.sourceLabel")}{" "}
                        <span className="font-mono">{detail.attribution.sourceUrl}</span>
                      </p>
                      <div className="flex items-start gap-2 border-t border-border/50 pt-2.5 text-[0.65rem] text-muted-foreground">
                        <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          {t("icons.staticFiles", {
                            variants: detail.variants.length,
                            sizes: manifest.sizes.join(", "),
                            formats: manifest.formats.join(", "),
                          })}
                        </span>
                      </div>
                      <details className="border-t border-border/50 pt-2.5 text-[0.7rem] text-muted-foreground">
                        <summary className="cursor-pointer font-medium text-foreground">
                          {t("icons.noticeTitle")}
                        </summary>
                        <div className="mt-2 space-y-1.5 leading-relaxed">
                          <p>{manifest.trademarkNotice}</p>
                          <p className="flex flex-wrap gap-x-3 gap-y-1">
                            <a className="underline" href={manifest.license}>
                              {manifest.license}
                            </a>
                            <a className="underline" href={manifest.notice}>
                              {manifest.notice}
                            </a>
                            <a
                              className="underline"
                              href={manifest.sourceUrl}
                              rel="noreferrer"
                              target="_blank"
                            >
                              {t("icons.source")}
                              <ExternalLinkIcon className="ml-1 inline size-3" aria-hidden="true" />
                            </a>
                          </p>
                        </div>
                      </details>
                    </div>
                  </aside>
                </div>
              </ScrollArea>
            )
          ) : (
            <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              {t("icons.selectPrompt")}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
