import {
  AlertTriangleIcon,
  CheckIcon,
  ClipboardIcon,
  DownloadIcon,
  ExternalLinkIcon,
  SearchIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useSearchParams } from "react-router";
import { ErrorPanel, LoadingPanel } from "@/components/state-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";
import { ICON_FORMATS, ICON_SIZES } from "@/lib/icons";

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

export function IconsPage() {
  usePageMeta(
    "Brand icon service — models-json",
    "Browse creator and vendor marks, inspect the static SVG/PNG/WebP/AVIF matrix, copy or download single icons, and build a ZIP for the current selection.",
  );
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
  const [previewInk, setPreviewInk] = useState<"light" | "dark">("light");
  const [previewSize, setPreviewSize] = useState(128);
  const [customSize, setCustomSize] = useState(64);
  const [customFormat, setCustomFormat] = useState("png");
  const [customQuality, setCustomQuality] = useState("0.85");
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
      [icon.iconName, icon.displayName, ...icon.vendorIds]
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
    const text = next.toString();
    if (text !== params.toString()) setParams(next, { replace: true });
  }, [detail, selection, params, setParams]);

  // Draw the custom-size canvas whenever the source, target size or ink mode changes.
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
      context.clearRect(0, 0, customSize, customSize);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, customSize, customSize);
    };
    image.src = source;
    return () => {
      cancelled = true;
    };
  }, [detail, customSize]);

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
      setStatus({ kind: "success", text: "SVG source copied to the clipboard." });
    } catch (error) {
      const svgText = await fetch(svg.stablePath).then((response) => response.text()).catch(() => "");
      setCopyFallback(svgText || null);
      setStatus({
        kind: "error",
        text:
          "Copy failed (" +
          (error instanceof Error ? error.message : String(error)) +
          "). Select the SVG source below manually.",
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
      setStatus({ kind: "success", text: "PNG (" + png.size + " px) copied to the clipboard." });
    } catch (error) {
      setStatus({
        kind: "error",
        text:
          "PNG copy unavailable (" +
          (error instanceof Error ? error.message : String(error)) +
          "); use the PNG download link instead.",
      });
    }
  }

  async function downloadSelectionZip(): Promise<void> {
    if (!detail || selectedVariants.length === 0) return;
    if (
      (selectedVariants.length > 512 || totalBytes > 25 * 1024 * 1024) &&
      typeof window !== "undefined" &&
      !window.confirm("This selection has " + selectedVariants.length + " files / " + totalBytes + " bytes. Build the ZIP anyway?")
    ) {
      return;
    }
    setStatus({ kind: "info", text: "Building ZIP in the browser…" });
    try {
      const { downloadZip } = await import("client-zip");
      const files: Array<{ name: string; input: Blob }> = [];
      for (const variant of selectedVariants) {
        const response = await fetch(variant.path, { credentials: "same-origin" });
        if (!response.ok) throw new Error("Could not read " + variant.path + " (HTTP " + response.status + ")");
        files.push({ name: variantFileName(detail.iconName, variant), input: await response.blob() });
      }
      for (const [name, path] of [
        ["LICENSE-lobe-icons", "/icons/LICENSE-lobe-icons"],
        ["NOTICE", "/icons/NOTICE"],
      ] as const) {
        const response = await fetch(path, { credentials: "same-origin" });
        if (!response.ok) throw new Error("Could not read " + path);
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
        text: "ZIP built with " + selectedVariants.length + " files (" + totalBytes + " bytes in variants).",
      });
    } catch (error) {
      setStatus({
        kind: "error",
        text:
          "ZIP failed (" +
          (error instanceof Error ? error.message : String(error)) +
          "). Your selection is preserved; retry or download files individually.",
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
          setStatus({ kind: "error", text: "This browser could not encode the custom render." });
          return;
        }
        if (blob.type !== mime) {
          setStatus({
            kind: "error",
            text:
              "This browser fell back to " +
              (blob.type || "an unknown type") +
              " instead of " +
              mime +
              "; the file is labeled with its real type. Use the static matrix for AVIF.",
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
            text: "Downloaded a browser re-rendered " + customSize + "px " + ext.toUpperCase() + " (not part of the static matrix).",
          });
        }
      },
      mime,
      customFormat === "png" ? undefined : Number(customQuality),
    );
  }

  if (manifestState.status === "loading") {
    return <LoadingPanel label="Loading the icon manifest" rows={4} />;
  }
  if (manifestState.status === "error" || !manifest) {
    return (
      <ErrorPanel
        title="Could not load the icon manifest"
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
  const png128 = detail?.variants.find((variant) => variant.format === "png" && variant.size === 128) ??
    detail?.variants.find((variant) => variant.format === "png" && variant.size === 512);

  return (
    <div className="space-y-6">
      <header className="max-w-3xl">
        <p className="section-label">Icon service</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight md:text-4xl">Brand icon service</h1>
        <p className="mt-2 text-muted-foreground">
          Creator and vendor marks from the creator-only catalog, rendered from one vendored vector into a static
          SVG / PNG / WebP / AVIF matrix. Browse, select rows, columns or cells, and build a ZIP entirely in your browser.
        </p>
      </header>

      <Alert>
        <AlertTriangleIcon aria-hidden="true" />
        <AlertTitle>Attribution and trademark notice</AlertTitle>
        <AlertDescription>
          {manifest.trademarkNotice}{" "}
          <a className="underline" href={manifest.license}>
            {manifest.license}
          </a>{" "}
          ·{" "}
          <a className="underline" href={manifest.notice}>
            {manifest.notice}
          </a>{" "}
          · Source:{" "}
          <a className="underline" href={manifest.sourceUrl} rel="noreferrer" target="_blank">
            LobeHub Icons
            <ExternalLinkIcon className="inline size-3" aria-hidden="true" />
          </a>
        </AlertDescription>
      </Alert>

      {status ? (
        <Alert variant={status.kind === "error" ? "destructive" : "default"}>
          <AlertTitle>{status.kind === "error" ? "Icon service error" : "Icon service"}</AlertTitle>
          <AlertDescription>
            <p role="status" aria-live="polite">{status.text}</p>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-base">Icons</CardTitle>
            <CardDescription>{filteredIcons.length} of {manifest.icons.length} creator marks.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute inset-y-2.5 start-2.5 size-4 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Filter icons"
                placeholder="Search iconName or vendor…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="ps-8"
              />
            </div>
            {filteredIcons.length === 0 ? (
              <p className="text-sm text-muted-foreground">No icon matches “{query.trim()}”.</p>
            ) : (
              <ul className="max-h-[28rem] space-y-1 overflow-y-auto pe-1">
                {filteredIcons.map((icon) => (
                  <li key={icon.iconName}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedName(icon.iconName);
                        setStatus(null);
                        setCopyFallback(null);
                      }}
                      aria-current={icon.iconName === selectedName ? "true" : undefined}
                      className={
                        "flex min-h-11 w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-start text-sm transition-colors " +
                        (icon.iconName === selectedName
                          ? "border-brand bg-muted/60 text-foreground"
                          : "border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground")
                      }
                    >
                      <span className="font-mono text-xs">{icon.iconName}</span>
                      <span className="truncate text-xs text-muted-foreground">{icon.displayName}</span>
                      <Badge variant="outline" className="ms-auto text-[0.625rem] uppercase">{icon.ink}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-6">
          {detailState.status === "loading" && !detail ? (
            <LoadingPanel label="Loading the selected icon" rows={2} />
          ) : detailState.status === "error" ? (
            <ErrorPanel
              title="Could not load this icon"
              error={detailState.error ?? new Error("Unknown icon error")}
              onRetry={detailState.retry}
            />
          ) : detail ? (
            <>
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle className="font-mono text-base">{detail.iconName}</CardTitle>
                      <CardDescription>
                        {detail.displayName} · {detail.kind} · {detail.ink} mark · viewBox {detail.viewBox} · source{" "}
                        {detail.sourceHash}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {[32, 64, 128, 256].map((size) => (
                        <Button
                          key={size}
                          type="button"
                          size="sm"
                          variant={previewSize === size ? "default" : "outline"}
                          onClick={() => setPreviewSize(size)}
                        >
                          {size}px
                        </Button>
                      ))}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <div
                      className="checkerboard flex min-h-36 min-w-36 items-center justify-center rounded-lg border border-border p-4"
                      style={{
                        backgroundImage:
                          "linear-gradient(45deg, var(--muted) 25%, transparent 25%), linear-gradient(-45deg, var(--muted) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--muted) 75%), linear-gradient(-45deg, transparent 75%, var(--muted) 75%)",
                        backgroundSize: "16px 16px",
                        backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
                      }}
                    >
                      {detail.ink === "mono" ? (
                        <span
                          className="model-icon-mask"
                          role="img"
                          aria-label={detail.displayName + " logo"}
                          style={{
                            width: previewSize,
                            height: previewSize,
                            color: previewInk === "dark" ? "#fafafa" : "#18181b",
                            WebkitMaskImage: "url(" + (svgVariant?.stablePath ?? "") + ")",
                            maskImage: "url(" + (svgVariant?.stablePath ?? "") + ")",
                          }}
                        />
                      ) : (
                        <img
                          src={previewSource}
                          width={previewSize}
                          height={previewSize}
                          alt={detail.displayName + " logo"}
                          style={{ display: "block", objectFit: "contain" }}
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-2 text-sm">
                      <p className="text-muted-foreground">{detail.attribution.trademark}</p>
                      <p className="text-xs text-muted-foreground">
                        {detail.attribution.license} · {detail.attribution.copyright} · Source{" "}
                        <span className="font-mono">{detail.attribution.sourceUrl}</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {detail.ink === "mono" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setPreviewInk(previewInk === "light" ? "dark" : "light")}
                          >
                            Preview ink: {previewInk}
                          </Button>
                        ) : null}
                        <a
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input px-2.5 text-sm hover:bg-muted/50"
                          href={svgVariant?.stablePath}
                          download={detail.iconName + "-vector.svg"}
                        >
                          <DownloadIcon className="size-3.5" aria-hidden="true" />
                          Download SVG
                        </a>
                        {png128 ? (
                          <a
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input px-2.5 text-sm hover:bg-muted/50"
                            href={png128.stablePath}
                            download={detail.iconName + "-" + png128.size + ".png"}
                          >
                            <DownloadIcon className="size-3.5" aria-hidden="true" />
                            Download {png128.size}px PNG
                          </a>
                        ) : null}
                        <Button type="button" size="sm" variant="outline" onClick={() => void copySvg()}>
                          <ClipboardIcon aria-hidden="true" />
                          Copy SVG
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => void copyPng()}>
                          <ClipboardIcon aria-hidden="true" />
                          Copy PNG
                        </Button>
                      </div>
                    </div>
                  </div>
                  {copyFallback ? (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">SVG source (clipboard unavailable):</p>
                      <textarea
                        readOnly
                        aria-label="SVG source fallback"
                        value={copyFallback}
                        rows={4}
                        className="w-full rounded-lg border border-border bg-muted/30 p-2 font-mono text-xs"
                        onFocus={(event) => event.currentTarget.select()}
                      />
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <CheckIcon className="size-3.5" aria-hidden="true" />
                    Static matrix files: {detail.variants.length} variants across {manifest.sizes.join(", ")} px and{" "}
                    {manifest.formats.join(", ")}. The stable paths /icons/{detail.iconName}/… are download aliases;
                    content-hashed paths are used by components.
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Matrix and selection</CardTitle>
                  <CardDescription>
                    Click a cell to toggle, a row/format or column/size header to toggle all, Shift-click or drag for a
                    rectangular range. SVG is one vector file shared by all sizes.
                  </CardDescription>
                </CardHeader>
                <CardContent className="min-w-0 space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("web")}>Web UI set</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("favicon")}>Favicon set</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("full")}>Full lossless set</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => applyPreset("clear")}>Clear</Button>
                    <p className="ms-auto text-sm text-muted-foreground" role="status" aria-live="polite">
                      {selectedVariants.length} file{selectedVariants.length === 1 ? "" : "s"} · {totalBytes} bytes selected
                    </p>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table className="icon-matrix-table">
                      <TableCaption>
                        Static icon matrix for {detail.displayName}. Rows are formats, columns are pixel sizes. Selection
                        state is shown with a checkmark; it is not color-only.
                      </TableCaption>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col" className="text-start">Format</TableHead>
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
                                      {pressed ? "✓" : format === "svg" ? "SVG" : "·"}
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
                    <Button type="button" onClick={() => void downloadSelectionZip()} disabled={selectedVariants.length === 0}>
                      <DownloadIcon aria-hidden="true" />
                      Download ZIP ({selectedVariants.length} files)
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      ZIP includes the selected variants, manifest.json, LICENSE-lobe-icons and NOTICE; built in this
                      browser with client-zip (lazy-loaded), no upload or server packaging.
                    </p>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Browser re-render (custom size)</CardTitle>
                  <CardDescription>
                    Canvas preview and download for custom sizes 16–1024 px in WebP/PNG; AVIF is attempted only when the
                    browser supports encoding. Custom renders are labeled as re-rendered and never replace the static matrix.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-[8rem_9rem_10rem_auto] sm:items-end">
                    <label className="space-y-1 text-sm">
                      <span className="text-xs text-muted-foreground">Size (px)</span>
                      <Input
                        type="number"
                        min={16}
                        max={1024}
                        aria-label="Custom icon size"
                        value={customSize}
                        onChange={(event) => setCustomSize(Math.max(16, Math.min(1024, Math.round(Number(event.target.value) || 64))))}
                      />
                    </label>
                    <div className="space-y-1 text-sm">
                      <span className="text-xs text-muted-foreground">Format</span>
                      <Select
                        items={[
                          { value: "png", label: "PNG" },
                          { value: "webp", label: "WebP" },
                          { value: "avif", label: "AVIF (if supported)" },
                        ]}
                        value={customFormat}
                        onValueChange={(value) => setCustomFormat(value || "png")}
                      >
                        <SelectTrigger aria-label="Custom render format" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="png">PNG</SelectItem>
                          <SelectItem value="webp">WebP</SelectItem>
                          <SelectItem value="avif">AVIF (if supported)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <label className="space-y-1 text-sm">
                      <span className="text-xs text-muted-foreground">Quality (WebP/AVIF)</span>
                      <Input
                        type="number"
                        min={0.1}
                        max={1}
                        step={0.05}
                        aria-label="Custom render quality"
                        value={customQuality}
                        onChange={(event) => setCustomQuality(String(Math.max(0.1, Math.min(1, Number(event.target.value) || 0.85))))}
                      />
                    </label>
                    <Button type="button" onClick={downloadCustomRender}>
                      <DownloadIcon aria-hidden="true" />
                      Download re-render
                    </Button>
                  </div>
                  <div className="flex items-center gap-4">
                    <canvas
                      ref={canvasRef}
                      width={customSize}
                      height={customSize}
                      aria-label={"Custom " + customSize + " px render preview"}
                      className="max-h-64 max-w-64 rounded-lg border border-border bg-muted/20"
                    />
                    <p className="max-w-md text-xs text-muted-foreground">
                      Canvas re-renders use the SVG vector with imageSmoothingQuality high. The browser's actual encoded
                      blob.type is checked before download; if an encoder is unavailable (for example AVIF) the file is
                      named with its real type and a message explains the fallback.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Select an icon to inspect its variants.</p>
          )}
        </div>
      </div>
    </div>
  );
}
