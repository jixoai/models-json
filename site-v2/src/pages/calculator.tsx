import {
  AlertTriangleIcon,
  CalculatorIcon,
  CopyIcon,
  DownloadIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  SearchIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { CostCurve } from "@/components/cost-curve";
import { ErrorPanel, EmptyPanel, LoadingPanel } from "@/components/state-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_FX_RATE,
  calcModelCost,
  normalizeModelConfig,
  tierBoundaryRows,
  type NormalizedModel,
  type PricingMode,
} from "@/pricing/pricing";
import {
  MAX_SHARE_URL_LENGTH,
  buildShareUrl,
  calculatorSyncParams,
  clearStoredCustomModels,
  customModelToExport,
  customSetToExport,
  decodeShareConfig,
  defaultContextK,
  editableNumber,
  encodeShareConfig,
  findImportedEntry,
  importJsonText,
  loadCustomModels,
  newCustomModel,
  normalizeFxInput,
  normalizeImportedModel,
  normalizeMultiplierInput,
  numberOr,
  numberOrNull,
  parsePricingMode,
  readStoredCustomModels,
  removeCustomModel,
  saveCustomModels,
  upsertCustomModel,
  type CustomTierExport,
  type ShareUrlState,
} from "@/calculator/storage";
import { loadMeta, loadModel, loadSearchIndex } from "@/data/catalog";
import type { SearchIndexRow } from "@/data/types";
import { formatCurrency, formatTimeTierWindow, formatTokens } from "@/lib/format";
import { modelPath } from "@/lib/routes";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";
import { searchNames } from "@/search/name-search";

const currencyOptions = [
  { value: "USD", label: "USD" },
  { value: "CNY", label: "CNY" },
];

type StatusKind = "info" | "success" | "warning" | "error";

interface StatusMessage {
  kind: StatusKind;
  messages: string[];
}

function keyOf(model: Pick<SearchIndexRow, "provider" | "id">): string {
  return model.provider + "/" + model.id;
}

function splitKey(key: string): { provider: string; id: string } | null {
  const index = key.indexOf("/");
  if (index <= 0 || index === key.length - 1) return null;
  return { provider: key.slice(0, index), id: key.slice(index + 1) };
}

function numberValue(value: string, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function modeOptionsFor(model: NormalizedModel | null): Array<{ value: PricingMode; label: string }> {
  const options: Array<{ value: PricingMode; label: string }> = [
    { value: "auto", label: "Automatic" },
  ];
  if (model?.tiers.length) options.push({ value: "tiers", label: "Catalog tiers" });
  if (model?.multiplier.enabled) {
    options.push({ value: "multiplier", label: "Long-context multiplier" });
  }
  options.push({ value: "base", label: "Baseline only" });
  return options;
}

function timeTierOptionsFor(model: NormalizedModel | null): Array<{ value: string; label: string }> {
  return (model?.timeTiers ?? []).map((tier) => ({
    value: tier.id,
    label:
      (tier.id === "off-peak" ? "Off-peak" : tier.id === "peak" ? "Peak" : tier.id) +
      (tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
      (tier.default ? " (default)" : ""),
  }));
}

function defaultTimeTierId(model: NormalizedModel | null): string {
  const tiers = model?.timeTiers ?? [];
  return tiers.find((tier) => tier.default)?.id ?? tiers[0]?.id ?? "";
}

function appliedTierLabel(result: ReturnType<typeof calcModelCost>): string {
  const tier = result.prices.appliedTier;
  const timeTier = result.prices.appliedTimeTier;
  const timeLabel = timeTier
    ? (timeTier.id === "off-peak" ? "Off-peak" : timeTier.id === "peak" ? "Peak" : timeTier.id) +
      (timeTier.multiplier && timeTier.multiplier !== 1 ? " ×" + timeTier.multiplier : "")
    : "";
  if (!tier) return timeLabel || "Baseline";
  const baseLabel =
    tier.kind === "catalog-tier"
      ? "≥ " + formatTokens(tier.minContextTokens) + " tokens tier"
      : "> " +
        formatTokens(tier.minContextTokens) +
        " tokens · ×" +
        (tier.inputMultiplier ?? 1) +
        " input / ×" +
        (tier.outputMultiplier ?? 1) +
        " output";
  return timeLabel ? timeLabel + " · " + baseLabel : baseLabel;
}

function maxContextK(model: NormalizedModel | null): number | null {
  return model?.maxContextTokens ? model.maxContextTokens / 1000 : null;
}

function downloadJson(filename: string, value: unknown): boolean {
  try {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

interface CustomPatch {
  displayName?: string;
  provider?: string;
  currency?: string;
  input?: number | null;
  output?: number | null;
  cacheRead?: number | null;
  cacheWrite?: number | null;
  contextWindow?: number | null;
  maxContextTokens?: number | null;
  multiplier?: Partial<NormalizedModel["multiplier"]>;
  tiers?: CustomTierExport[];
}

export function CalculatorPage() {
  usePageMeta(
    "Token price calculator — models-json",
    "Calculate the cost of a model turn from published prices, context size, cache hit rate and output volume. Import a catalog, add custom models, and share a cfg= link.",
  );

  const [params, setParams] = useSearchParams();
  const requestedKey = params.get("model") || "";
  const cfgParam = params.get("cfg") || "";
  const cfgDecoded = useMemo(
    () => (cfgParam ? decodeShareConfig(cfgParam) : null),
    [cfgParam],
  );
  const cfgNoticeEligible = !requestedKey || requestedKey.startsWith("custom:");
  const [cfgErrorNotice, setCfgErrorNotice] = useState<string | null>(() =>
    cfgNoticeEligible && cfgDecoded?.error ? cfgDecoded.error : null,
  );

  const initialConfigRef = useRef<{ draft: NormalizedModel | null } | null>(null);
  if (!initialConfigRef.current) {
    const cfgModel = cfgDecoded?.model ?? null;
    const draft = requestedKey.startsWith("custom:")
      ? cfgModel?.id === requestedKey.slice("custom:".length)
        ? cfgModel
        : null
      : !requestedKey
        ? cfgModel
        : null;
    initialConfigRef.current = { draft };
  }
  const initialDraft = initialConfigRef.current.draft;

  const [customModels, setCustomModels] = useState<NormalizedModel[]>(() => loadCustomModels());
  const [modelKey, setModelKey] = useState(
    () =>
      requestedKey ||
      (initialDraft
        ? "custom:" + initialDraft.id
        : customModels[0]
          ? "custom:" + customModels[0].id
          : ""),
  );
  const [customDraft, setCustomDraft] = useState<NormalizedModel | null>(() => initialDraft);
  const [storageNotice, setStorageNotice] = useState<string | null>(
    () => readStoredCustomModels().error,
  );
  const customModelsRef = useRef(customModels);
  customModelsRef.current = customModels;
  // After deleting the last custom model v1 keeps no selection instead of
  // auto-selecting a featured catalog model; this ref blocks the default pick.
  const keepEmptySelectionRef = useRef(false);
  const cfgFallbackAppliedRef = useRef(false);

  const [pickerRequested, setPickerRequested] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [importText, setImportText] = useState("");
  const [importedEntries, setImportedEntries] = useState<Array<Record<string, unknown>>>([]);
  const [importedRows, setImportedRows] = useState<SearchIndexRow[]>([]);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialContextParam = params.get("ctx");
  const initialContext = initialContextParam !== null ? numberOrNull(initialContextParam) : null;
  const [contextK, setContextK] = useState(() =>
    initialContext !== null ? String(initialContext) : "200",
  );
  const [hitRatePct, setHitRatePct] = useState(() => {
    const value = params.get("hit");
    return value === null ? "98" : String(Math.max(0, Math.min(100, numberOr(value, 98))));
  });
  const [outPerTurnK, setOutPerTurnK] = useState(() => {
    const value = params.get("out");
    return value === null ? "4" : String(Math.max(0, numberOr(value, 4)));
  });
  const [displayCurrency, setDisplayCurrency] = useState(() =>
    params.get("cur") === "CNY" ? "CNY" : "USD",
  );
  const [fxRate, setFxRate] = useState(() => {
    const value = params.get("fx");
    return String(value === null ? DEFAULT_FX_RATE : normalizeFxInput(value));
  });
  const initialUrlMode = parsePricingMode(params.get("mode"));
  const [mode, setMode] = useState<PricingMode>(() => initialUrlMode ?? "auto");
  const initialTimeTier = params.get("tt") || "";
  const [timeTierId, setTimeTierId] = useState(initialTimeTier);
  const requestedTimeTierRef = useRef(initialTimeTier);
  const contextFromUrlRef = useRef(initialContext !== null);
  const modeFromUrlRef = useRef(initialUrlMode !== null);

  const metaState = useAsyncData(loadMeta, []);
  const indexState = useAsyncData(
    () => (pickerRequested ? loadSearchIndex() : Promise.resolve(null)),
    [pickerRequested],
  );
  const defaultKey = metaState.data?.featured?.[0] ? keyOf(metaState.data.featured[0]) : "";

  const isCustomKey = modelKey.startsWith("custom:");
  const customId = isCustomKey ? modelKey.slice("custom:".length) : "";
  const storedCustom = isCustomKey
    ? customModels.find((model) => model.id === customId) ?? null
    : null;
  const activeCustom = isCustomKey
    ? customDraft && customDraft.id === customId
      ? customDraft
      : storedCustom
    : null;

  const selected = !isCustomKey ? splitKey(modelKey) : null;
  const modelState = useAsyncData(
    () => (selected ? loadModel(selected.provider, selected.id) : Promise.resolve(null)),
    [selected?.provider, selected?.id],
  );
  const catalogModel = useMemo(
    () =>
      modelState.data
        ? normalizeModelConfig(modelState.data, { custom: false }).model
        : null,
    [modelState.data],
  );
  const activeModel = isCustomKey ? activeCustom : catalogModel;
  const activeSelectionKey = isCustomKey
    ? activeCustom
      ? "custom:" + activeCustom.id
      : ""
    : modelKey;

  useEffect(() => {
    if (!modelKey && defaultKey && !keepEmptySelectionRef.current) setModelKey(defaultKey);
  }, [modelKey, defaultKey]);

  // A valid cfg= link still opens when the requested model cannot be loaded
  // (v1 falls back to the shared configuration instead of an empty page).
  useEffect(() => {
    const cfgModel = cfgDecoded?.model ?? null;
    if (!cfgModel || cfgFallbackAppliedRef.current) return;
    let modelUnavailable = false;
    if (isCustomKey) {
      modelUnavailable = !activeCustom;
    } else if (modelKey) {
      modelUnavailable =
        (modelState.status === "success" && (!modelState.data || !catalogModel)) ||
        modelState.status === "error";
    }
    if (!modelUnavailable) return;
    cfgFallbackAppliedRef.current = true;
    keepEmptySelectionRef.current = false;
    setModelKey("custom:" + cfgModel.id);
    setCustomDraft(cfgModel);
    setStatus({
      kind: "info",
      messages: ["The requested model is unavailable; opened the shared configuration instead."],
    });
  }, [cfgDecoded, isCustomKey, activeCustom, modelKey, modelState.status, modelState.data, catalogModel]);

  // Keep a malformed-cfg notice visible even after the 200 ms URL rewrite
  // drops the unusable cfg= parameter (v1 shows it until the next action).
  useEffect(() => {
    if (cfgParam && cfgNoticeEligible) setCfgErrorNotice(cfgDecoded?.error ?? null);
  }, [cfgParam, cfgDecoded?.error, cfgNoticeEligible]);

  // Reconcile external URL changes (back/forward, pasted links) without
  // fighting our own debounced URL sync: only a requestedKey/cfg change that
  // happened outside this component may move the selection.
  const lastUrlRef = useRef({ model: requestedKey, cfg: cfgParam });
  const lastSyncedUrlRef = useRef<{ model: string; cfg: string } | null>(null);
  const currentModelKeyRef = useRef(modelKey);
  currentModelKeyRef.current = modelKey;
  useEffect(() => {
    const previous = lastUrlRef.current;
    lastUrlRef.current = { model: requestedKey, cfg: cfgParam };
    if (requestedKey === previous.model && cfgParam === previous.cfg) return;
    if (
      lastSyncedUrlRef.current?.model === requestedKey &&
      lastSyncedUrlRef.current.cfg === cfgParam
    ) {
      return;
    }
    if (requestedKey === currentModelKeyRef.current) {
      if (requestedKey.startsWith("custom:")) {
        const id = requestedKey.slice("custom:".length);
        const decoded = decodeShareConfig(cfgParam);
        if (decoded.model?.id === id) setCustomDraft(decoded.model);
      }
      return;
    }
    if (!requestedKey) {
      setModelKey("");
      setCustomDraft(null);
      return;
    }
    setModelKey(requestedKey);
    if (requestedKey.startsWith("custom:")) {
      const id = requestedKey.slice("custom:".length);
      const decoded = decodeShareConfig(cfgParam);
      setCustomDraft(decoded.model?.id === id ? decoded.model : null);
    } else {
      setCustomDraft(null);
    }
  }, [requestedKey, cfgParam]);

  const lastInitializedSelectionRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeModel) return;
    if (lastInitializedSelectionRef.current === activeSelectionKey) return;
    lastInitializedSelectionRef.current = activeSelectionKey;
    if (!contextFromUrlRef.current) {
      setContextK(editableNumber(defaultContextK(activeModel)));
    }
    contextFromUrlRef.current = false;
    const requestedMode = modeFromUrlRef.current ? initialUrlMode : null;
    modeFromUrlRef.current = false;
    const allowed = modeOptionsFor(activeModel).map((option) => option.value);
    setMode(requestedMode && allowed.includes(requestedMode) ? requestedMode : "auto");
    const allowedTimeTiers = (activeModel.timeTiers ?? []).map((tier) => tier.id);
    const requestedTimeTier = requestedTimeTierRef.current;
    requestedTimeTierRef.current = "";
    setTimeTierId(
      allowedTimeTiers.includes(requestedTimeTier)
        ? requestedTimeTier
        : defaultTimeTierId(activeModel),
    );
    // The selection key is the model identity; price edits must not reset
    // the inputs. The refs make the URL-provided values apply only once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSelectionKey]);

  useEffect(() => {
    if (!activeModel) return;
    const allowed = modeOptionsFor(activeModel).map((option) => option.value);
    if (!allowed.includes(mode)) setMode("auto");
  }, [activeModel, mode]);

  const options = useMemo(
    () => ({
      contextK: Math.max(0, numberValue(contextK, 0)),
      hitRatePct: numberValue(hitRatePct, 98),
      outPerTurnK: Math.max(0, numberValue(outPerTurnK, 4)),
      displayCurrency,
      fxRate: numberValue(fxRate, DEFAULT_FX_RATE),
      mode,
      timeTierId: timeTierId || undefined,
    }),
    [contextK, hitRatePct, outPerTurnK, displayCurrency, fxRate, mode, timeTierId],
  );
  const result = activeModel ? calcModelCost(activeModel, options) : null;
  const rows = activeModel && result ? tierBoundaryRows(activeModel, options) : [];
  const maxK = maxContextK(activeModel);
  const contextExceedsMax = Boolean(maxK && options.contextK > maxK);

  const importedKeys = useMemo(() => new Set(importedRows.map(keyOf)), [importedRows]);
  const pickerSource = useMemo(() => {
    const catalogRows = (indexState.data?.models || []).filter(
      (model) => !importedKeys.has(keyOf(model)),
    );
    return [...importedRows, ...catalogRows];
  }, [importedKeys, importedRows, indexState.data]);

  const matches = useMemo(() => {
    if (pickerQuery.trim()) {
      return searchNames(pickerSource, pickerQuery, 6).map((entry) => entry.model);
    }
    const featured = metaState.data?.featured || [];
    const seen = new Set<string>();
    const merged: SearchIndexRow[] = [];
    for (const model of [...importedRows.slice(0, 3), ...featured]) {
      const key = keyOf(model);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(model);
      if (merged.length >= 6) break;
    }
    return merged;
  }, [pickerQuery, pickerSource, importedRows, metaState.data]);

  const shareState = useMemo<ShareUrlState | null>(
    () =>
      activeModel
        ? {
            model: isCustomKey && activeCustom ? "custom:" + activeCustom.id : modelKey,
            cfg: isCustomKey && activeCustom ? encodeShareConfig(activeCustom) : null,
            ...options,
            timeTierId: timeTierId || null,
          }
        : null,
    [activeModel, activeCustom, isCustomKey, modelKey, options, timeTierId],
  );
  const share = useMemo(
    () =>
      shareState
        ? buildShareUrl(
            typeof window === "undefined" ? "https://models.jixoai.com" : window.location.origin,
            shareState,
          )
        : null,
    [shareState],
  );

  const currentSearch = params.toString();
  useEffect(() => {
    if (!shareState) return;
    const timer = setTimeout(() => {
      const origin =
        typeof window === "undefined" ? "https://models.jixoai.com" : window.location.origin;
      const nextParams = calculatorSyncParams(shareState, origin);
      if (!nextParams) return;
      const next = nextParams.toString();
      if (next !== currentSearch) {
        lastSyncedUrlRef.current = {
          model: nextParams.get("model") || "",
          cfg: nextParams.get("cfg") || "",
        };
        setParams(new URLSearchParams(next), { replace: true });
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [shareState, currentSearch, setParams]);

  const warnings: string[] = [];
  if (result) {
    if (result.warnings.includes("input-missing")) warnings.push("Input price is missing; it is treated as 0.");
    if (result.warnings.includes("output-missing")) warnings.push("Output price is missing; it is treated as 0.");
    if (result.warnings.includes("cache-missing")) {
      warnings.push("Cache-read price is missing; cache hits are priced as uncached input.");
    }
  }
  if (activeModel && activeModel.input === null && activeModel.output === null) {
    warnings.push("This model has no usable baseline price. Enter custom prices or clone it as a custom model.");
  }
  if (contextExceedsMax) {
    warnings.push("Context exceeds this model's published maximum; the result is an extrapolation.");
  }
  const timeTiers = activeModel?.timeTiers ?? [];
  if (timeTiers.length > 0) {
    const selectedTimeTier =
      timeTiers.find((tier) => tier.id === timeTierId) ??
      timeTiers.find((tier) => tier.default) ??
      timeTiers[0];
    const peak = timeTiers.find((tier) => tier.id === "peak") ?? timeTiers.find((tier) => !tier.default) ?? null;
    const selectedLabel =
      selectedTimeTier.id === "off-peak"
        ? "Off-peak"
        : selectedTimeTier.id === "peak"
          ? "Peak"
          : selectedTimeTier.id;
    warnings.push(
      "Official time-of-day pricing is published: this result uses the " +
        selectedLabel +
        " tier. " +
        (peak && peak.window
          ? "Peak applies during " + formatTimeTierWindow(peak.window) + ". "
          : "") +
        "Use the Time-of-day pricing selector to compare off-peak and peak; the calculator never silently applies the off-peak line.",
    );
  }

  function commitCustomModels(next: NormalizedModel[]): void {
    customModelsRef.current = next;
    setCustomModels(next);
    if (saveCustomModels(next)) {
      setStorageNotice(null);
    } else {
      setStorageNotice("This browser blocked localStorage; custom models are kept in memory only.");
    }
  }

  function selectCatalogRow(row: SearchIndexRow): void {
    const key = keyOf(row);
    if (importedKeys.has(key)) {
      const raw = findImportedEntry(importedEntries, row.provider, row.id);
      if (!raw) {
        setStatus({
          kind: "error",
          messages: ["The imported model " + key + " is no longer available in this session."],
        });
        return;
      }
      const model = normalizeImportedModel(
        raw,
        row.provider,
        "Imported catalog · " + row.provider,
      );
      if (!model) {
        setStatus({
          kind: "error",
          messages: ["The imported model " + key + " has no usable identity."],
        });
        return;
      }
      setModelKey("custom:" + model.id);
      setCustomDraft(model);
      keepEmptySelectionRef.current = false;
      setCfgErrorNotice(null);
      setStatus({
        kind: "info",
        messages: [
          "Loaded " +
            key +
            " from the imported catalog. Edit a field or save it to your custom set.",
        ],
      });
      return;
    }
    setModelKey(key);
    setCustomDraft(null);
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
  }

  function selectStoredCustom(model: NormalizedModel): void {
    setModelKey("custom:" + model.id);
    setCustomDraft(null);
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
    setStatus({ kind: "info", messages: ["Editing " + model.displayName + "."] });
  }

  function applyCustomPatch(patch: CustomPatch): void {
    if (!activeCustom) return;
    const base = customModelToExport(activeCustom);
    const raw = {
      ...base,
      ...patch,
      multiplier: patch.multiplier ? { ...base.multiplier, ...patch.multiplier } : base.multiplier,
      tiers: patch.tiers ?? base.tiers,
    };
    const normalized = normalizeModelConfig(raw, {
      custom: true,
      sourceLabel: activeCustom.sourceLabel,
    });
    if (!normalized.model) return;
    const nextModel = normalized.model;
    const withoutOldKey = removeCustomModel(customModelsRef.current, activeCustom.key);
    commitCustomModels(upsertCustomModel(withoutOldKey, nextModel));
    if (customDraft && customDraft.id === activeCustom.id) setCustomDraft(null);
  }

  function addTier(): void {
    if (!activeCustom) return;
    const last = activeCustom.tiers[activeCustom.tiers.length - 1];
    const base = last ? last.minContextTokens : 200_000;
    const factor = 2;
    const tier: CustomTierExport = {
      minContextTokens: base + 100_000,
      input: activeCustom.input === null ? null : activeCustom.input * factor,
      output: activeCustom.output === null ? null : activeCustom.output * factor,
      cacheRead: activeCustom.cacheRead === null ? null : activeCustom.cacheRead * factor,
      cacheWrite: activeCustom.cacheWrite === null ? null : activeCustom.cacheWrite * factor,
    };
    applyCustomPatch({ tiers: [...activeCustom.tiers, tier] });
  }

  function updateTier(index: number, patch: Partial<CustomTierExport>): void {
    if (!activeCustom) return;
    const tiers = activeCustom.tiers.map((tier, tierIndex) =>
      tierIndex === index ? { ...tier, ...patch } : tier,
    );
    applyCustomPatch({ tiers });
  }

  function removeTier(index: number): void {
    if (!activeCustom) return;
    applyCustomPatch({ tiers: activeCustom.tiers.filter((_, tierIndex) => tierIndex !== index) });
  }

  function deleteActiveCustom(): void {
    if (!activeCustom) return;
    const remaining = removeCustomModel(customModelsRef.current, activeCustom.key);
    commitCustomModels(remaining);
    setCustomDraft(null);
    if (remaining.length > 0) {
      keepEmptySelectionRef.current = false;
      setModelKey("custom:" + remaining[0].id);
      setStatus({
        kind: "info",
        messages: ["Deleted. Selected " + remaining[0].displayName + "."],
      });
    } else {
      keepEmptySelectionRef.current = true;
      setModelKey("");
      setStatus({
        kind: "info",
        messages: ["Custom model deleted. Search for a catalog model or create a new one."],
      });
    }
  }

  function removeStoredCustom(model: NormalizedModel): void {
    const remaining = removeCustomModel(customModelsRef.current, model.key);
    commitCustomModels(remaining);
    if (activeCustom?.key === model.key) {
      if (remaining.length > 0) {
        keepEmptySelectionRef.current = false;
        setModelKey("custom:" + remaining[0].id);
      } else {
        keepEmptySelectionRef.current = true;
        setModelKey("");
      }
      setCustomDraft(null);
    }
    setStatus({ kind: "info", messages: ["Removed " + model.key + "."] });
  }

  function createCustom(): void {
    const model = newCustomModel(
      { displayName: "Custom model " + (customModelsRef.current.length + 1) },
      customModelsRef.current,
    );
    commitCustomModels(upsertCustomModel(customModelsRef.current, model));
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
    setModelKey("custom:" + model.id);
    setCustomDraft(null);
    setStatus({
      kind: "success",
      messages: ["Created a custom model. Edit its prices below."],
    });
  }

  function saveAsCustom(): void {
    if (!activeCustom) return;
    if (customModelsRef.current.some((model) => model.key === activeCustom.key)) {
      setStatus({ kind: "info", messages: [activeCustom.displayName + " is already saved."] });
      return;
    }
    commitCustomModels(upsertCustomModel(customModelsRef.current, activeCustom));
    setCustomDraft(null);
    setStatus({
      kind: "success",
      messages: ["Saved " + activeCustom.displayName + " to your custom models."],
    });
  }

  function cloneActive(): void {
    if (!activeModel) return;
    const model = newCustomModel(
      {
        displayName: activeModel.displayName + " (custom)",
        provider: activeModel.provider,
        currency: activeModel.currency,
        input: activeModel.input,
        output: activeModel.output,
        cacheRead: activeModel.cacheRead,
        cacheWrite: activeModel.cacheWrite,
        tiers: activeModel.tiers.map((tier) => ({ ...tier })),
        ...(activeModel.timeTiers && activeModel.timeTiers.length > 0
          ? { timeTiers: activeModel.timeTiers.map((tier) => ({ ...tier })) }
          : {}),
        multiplier: {
          enabled: activeModel.tiers.length ? false : activeModel.multiplier?.enabled || false,
          thresholdTokens: activeModel.multiplier?.thresholdTokens || 272_000,
          inputMultiplier: activeModel.multiplier?.inputMultiplier || 2,
          outputMultiplier: activeModel.multiplier?.outputMultiplier || 1.5,
        },
        contextWindow: activeModel.contextWindow,
        maxContextTokens: activeModel.maxContextTokens,
      },
      customModelsRef.current,
    );
    commitCustomModels(upsertCustomModel(customModelsRef.current, model));
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
    setModelKey("custom:" + model.id);
    setCustomDraft(null);
    setStatus({
      kind: "success",
      messages: ["Cloned to a custom model. Prices are now editable."],
    });
  }

  function applyImport(text: string): void {
    const outcome = importJsonText(text, customModelsRef.current);
    if (outcome.kind === "invalid") {
      setStatus({ kind: "error", messages: outcome.errors });
      return;
    }
    if (outcome.kind === "catalog") {
      setImportedEntries(outcome.entries);
      setImportedRows(outcome.rows);
      setPickerRequested(true);
      setStatus({
        kind: "info",
        messages: [
          "Imported a catalog with " +
            outcome.rows.length +
            " models for this session. Use the model picker to select one; editing saves it to your custom set.",
        ],
      });
      return;
    }
    commitCustomModels(outcome.models);
    const first = outcome.imported[0];
    if (first) {
      keepEmptySelectionRef.current = false;
      setCfgErrorNotice(null);
      setModelKey("custom:" + first.id);
      setCustomDraft(null);
    }
    const notes = [...outcome.errors, ...outcome.warnings].slice(0, 2);
    setStatus({
      kind: outcome.errors.length ? "warning" : "success",
      messages: [
        "Imported " +
          outcome.imported.length +
          " model" +
          (outcome.imported.length === 1 ? "" : "s") +
          ".",
        ...notes,
      ],
    });
  }

  async function handleFile(file: File | null): Promise<void> {
    if (!file) return;
    try {
      applyImport(await file.text());
    } catch (error) {
      setStatus({
        kind: "error",
        messages: ["Import failed: " + (error instanceof Error ? error.message : String(error))],
      });
    }
  }

  function exportCustomSet(): void {
    if (customModels.length === 0) {
      setStatus({ kind: "warning", messages: ["No custom models to export."] });
      return;
    }
    if (!downloadJson("models-json-custom-models.json", customSetToExport(customModels))) {
      setStatus({ kind: "error", messages: ["Could not create the export file."] });
      return;
    }
    setStatus({
      kind: "success",
      messages: [
        "Exported " +
          customModels.length +
          " custom model" +
          (customModels.length === 1 ? "" : "s") +
          ".",
      ],
    });
  }

  function exportActiveModel(): void {
    if (!activeCustom) return;
    const filename = "models-json-" + activeCustom.id + ".json";
    if (!downloadJson(filename, customModelToExport(activeCustom))) {
      setStatus({ kind: "error", messages: ["Could not create the export file."] });
      return;
    }
    setStatus({ kind: "success", messages: ["Exported " + filename + "."] });
  }

  async function copyShareUrl(): Promise<void> {
    if (!share) return;
    if (!share.withinBudget) {
      setStatus({ kind: "error", messages: [share.error || "The share URL is over budget."] });
      return;
    }
    try {
      await navigator.clipboard.writeText(share.url);
      setStatus({
        kind: "success",
        messages: [
          "Share URL copied. It includes the model, prices, context, hit rate, output, currency, fx and mode.",
        ],
      });
    } catch {
      setStatus({
        kind: "warning",
        messages: ["Copy failed. Select the URL below and copy it manually."],
      });
    }
  }

  const modeOptions = modeOptionsFor(activeModel);
  const timeTierOptions = timeTierOptionsFor(activeModel);

  return (
    <div className="space-y-6">
      <header className="max-w-3xl">
        <p className="section-label">Calculator</p>
        <h1 className="mt-1 flex items-center gap-2 text-3xl font-semibold tracking-tight md:text-4xl">
          <CalculatorIcon className="size-7 text-muted-foreground" aria-hidden="true" />
          Token price calculator
        </h1>
        <p className="mt-2 text-muted-foreground">
          The Owner price-chart formula, unchanged: mixed input price at the cache hit rate, plus output cost.
          Prices are per 1,000,000 tokens; context and output are in thousands of tokens.
        </p>
      </header>

      {storageNotice ? (
        <Alert variant="destructive">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertTitle>Stored custom models</AlertTitle>
          <AlertDescription>
            <p>{storageNotice}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  clearStoredCustomModels();
                  customModelsRef.current = [];
                  setCustomModels([]);
                  setCustomDraft(null);
                  setStorageNotice(null);
                }}
              >
                Reset stored custom models
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setStorageNotice(null)}>
                Dismiss
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      {cfgErrorNotice ? (
        <Alert>
          <AlertTriangleIcon aria-hidden="true" />
          <AlertTitle>Shared configuration</AlertTitle>
          <AlertDescription>
            {cfgErrorNotice} The link still opens; pick a model or create a custom one.
          </AlertDescription>
        </Alert>
      ) : null}
      {cfgParam && isCustomKey && !activeCustom && !cfgDecoded?.error ? (
        <Alert>
          <AlertTriangleIcon aria-hidden="true" />
          <AlertTitle>Shared configuration</AlertTitle>
          <AlertDescription>
            The shared cfg= link did not contain a usable model.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Model</CardTitle>
          <CardDescription>Search the catalog by name, or pick a featured model.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative max-w-xl">
            <SearchIcon className="pointer-events-none absolute inset-y-0 start-2.5 my-auto size-4 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search models for the calculator"
              placeholder="Search by model name…"
              value={pickerQuery}
              onFocus={() => setPickerRequested(true)}
              onChange={(event) => {
                setPickerRequested(true);
                setPickerQuery(event.target.value);
              }}
              className="ps-8"
            />
          </div>
          {pickerRequested && indexState.status === "loading" ? (
            <p role="status" className="text-sm text-muted-foreground">Loading the model index…</p>
          ) : null}
          {indexState.status === "error" ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>Could not load the model index.</span>
              <Button variant="outline" size="sm" onClick={indexState.retry}>
                <RefreshCwIcon aria-hidden="true" />
                Retry
              </Button>
            </div>
          ) : null}
          {matches.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {matches.map((entry) => {
                const key = keyOf(entry);
                const selectedKey = importedKeys.has(key) ? "custom:" + entry.id : key;
                return (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant={selectedKey === modelKey ? "default" : "outline"}
                    onClick={() => selectCatalogRow(entry)}
                  >
                    {entry.displayName}
                    {importedKeys.has(key) ? <Badge variant="secondary">imported</Badge> : null}
                  </Button>
                );
              })}
            </div>
          ) : pickerQuery.trim() && pickerRequested && indexState.status === "success" ? (
            <p className="text-sm text-muted-foreground">No model name matches “{pickerQuery.trim()}”.</p>
          ) : null}
          {modelKey ? (
            <p className="font-mono text-xs text-muted-foreground">Selected: {modelKey}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Choose a model to begin.</p>
          )}
          {activeModel ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <strong>{activeModel.displayName}</strong>
              <Badge variant="outline" className="text-[0.625rem] uppercase tracking-wide">{activeModel.kind}</Badge>
              <span className="text-muted-foreground">{activeModel.sourceLabel}</span>
              <span className="text-muted-foreground">{activeModel.currency} prices</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Custom models</CardTitle>
          <CardDescription>
            Saved in this browser. Import a full catalog or a single model, edit prices, tiers and multipliers, then export JSON.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={createCustom}>
              <PlusIcon aria-hidden="true" />
              New custom model
            </Button>
            <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
              <UploadIcon aria-hidden="true" />
              Import JSON
            </Button>
            <Button type="button" variant="outline" onClick={exportCustomSet}>
              <DownloadIcon aria-hidden="true" />
              Export custom set
            </Button>
            <Button type="button" variant="outline" onClick={exportActiveModel} disabled={!activeCustom}>
              <DownloadIcon aria-hidden="true" />
              Export this model
            </Button>
            <Button type="button" onClick={copyShareUrl} disabled={!shareState}>
              <CopyIcon aria-hidden="true" />
              Copy share URL
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              aria-label="Import JSON file"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                event.target.value = "";
                void handleFile(file);
              }}
            />
          </div>

          {status ? (
            status.kind === "error" || status.kind === "warning" ? (
              <Alert variant={status.kind === "error" ? "destructive" : "default"}>
                <AlertTriangleIcon aria-hidden="true" />
                <AlertTitle>{status.kind === "error" ? "Calculator error" : "Calculator notice"}</AlertTitle>
                <AlertDescription>
                  <ul className="list-inside list-disc">
                    {status.messages.map((message) => <li key={message}>{message}</li>)}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : (
              <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
                {status.messages.join(" ")}
              </p>
            )
          ) : null}

          <details className="rounded-lg border border-border/70 p-3">
            <summary className="cursor-pointer text-sm font-medium">Paste model or catalog JSON</summary>
            <div className="mt-3 space-y-2">
              <Textarea
                aria-label="Paste model or catalog JSON"
                placeholder='{"models":[...]} or a single model object'
                value={importText}
                onChange={(event) => setImportText(event.target.value)}
                rows={5}
              />
              <Button type="button" variant="outline" onClick={() => applyImport(importText)}>
                Import pasted JSON
              </Button>
            </div>
          </details>

          {importedRows.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>
                {importedRows.length} imported catalog model{importedRows.length === 1 ? "" : "s"} available in the picker (this session only).
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setImportedEntries([]);
                  setImportedRows([]);
                }}
              >
                Clear imported catalog
              </Button>
            </div>
          ) : null}

          {customModels.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No custom models yet. Import a catalog/single-model JSON or create one.
            </p>
          ) : (
            <ul className="space-y-2">
              {customModels.map((model) => {
                const active = isCustomKey && activeCustom?.key === model.key;
                return (
                  <li key={model.key} className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      onClick={() => selectStoredCustom(model)}
                    >
                      {model.displayName}
                      <span className="font-mono text-[0.65rem] opacity-70">{model.provider}/{model.id}</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={"Remove " + model.displayName}
                      onClick={() => removeStoredCustom(model)}
                    >
                      <Trash2Icon aria-hidden="true" />
                      Remove
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}

          {activeCustom && !storedCustom ? (
            <Button type="button" variant="outline" onClick={saveAsCustom}>
              <SaveIcon aria-hidden="true" />
              Save this model to custom models
            </Button>
          ) : null}

          {share ? (
            <div className="space-y-2">
              <Label htmlFor="share-url">Share URL</Label>
              <Input id="share-url" aria-label="Share URL" readOnly value={share.url} onFocus={(event) => event.target.select()} />
              <p className={share.withinBudget ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
                URL length: {share.length} / {MAX_SHARE_URL_LENGTH} characters.
              </p>
              {share.withinBudget ? null : (
                <p className="text-sm text-destructive">{share.error}</p>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {modelState.status === "loading" && !isCustomKey ? (
        <LoadingPanel label="Loading the selected model" rows={2} />
      ) : null}
      {modelState.status === "error" && !isCustomKey ? (
        <ErrorPanel title="Could not load the selected model" error={modelState.error ?? new Error("Unknown error")} onRetry={modelState.retry} />
      ) : null}

      {modelState.status === "success" && !isCustomKey && modelKey && !modelState.data ? (
        <EmptyPanel title="Model not found" action={<Link className={buttonVariants({ variant: "outline" })} to="/models/">Browse models</Link>}>
          No catalog entry matches {modelKey}.
        </EmptyPanel>
      ) : null}

      {isCustomKey && !activeCustom ? (
        <EmptyPanel
          title="Custom model not found"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button type="button" onClick={createCustom}>New custom model</Button>
              <Link className={buttonVariants({ variant: "outline" })} to="/models/">Browse models</Link>
            </div>
          }
        >
          No saved or shared custom model matches {customId || "this link"}.
        </EmptyPanel>
      ) : null}

      {activeModel && result ? (
        <>
          {isCustomKey ? (
            <Card>
              <CardHeader>
                <CardTitle>Custom model prices</CardTitle>
                <CardDescription>
                  Edits save to this browser. Blank price fields are treated as missing; blank tier fields fall back to the baseline.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Display name" htmlFor="custom-display-name">
                    <Input
                      key={"custom-name-" + (activeCustom?.id ?? "") + "-" + (activeCustom?.sourceLabel ?? "")}
                      id="custom-display-name"
                      defaultValue={activeCustom?.displayName ?? ""}
                      onChange={(event) => applyCustomPatch({ displayName: event.target.value })}
                    />
                  </Field>
                  <Field label="Provider" htmlFor="custom-provider">
                    <Input
                      key={"custom-provider-" + (activeCustom?.id ?? "")}
                      id="custom-provider"
                      defaultValue={activeCustom?.provider ?? ""}
                      onChange={(event) => applyCustomPatch({ provider: event.target.value.trim() || "custom" })}
                    />
                  </Field>
                  <Field label="Currency" htmlFor="custom-currency">
                    <Select
                      items={currencyOptions}
                      value={activeCustom?.currency ?? "USD"}
                      onValueChange={(value) => applyCustomPatch({ currency: value || "USD" })}
                    >
                      <SelectTrigger id="custom-currency" aria-label="Custom model currency" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {currencyOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Max context (K tokens)" htmlFor="custom-max-context">
                    <Input
                      id="custom-max-context"
                      type="number"
                      min="0"
                      step="1"
                      value={activeCustom?.maxContextTokens ? editableNumber(activeCustom.maxContextTokens / 1000) : ""}
                      onChange={(event) => {
                        const value = numberOrNull(event.target.value);
                        applyCustomPatch({ maxContextTokens: value === null ? null : value * 1000 });
                      }}
                    />
                  </Field>
                </div>

                <div>
                  <h3 className="text-sm font-medium">Base prices per 1M tokens</h3>
                  <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Field label="Input (uncached)" htmlFor="custom-input">
                      <Input
                        id="custom-input"
                        type="number"
                        min="0"
                        step="0.0001"
                        value={editableNumber(activeCustom?.input)}
                        onChange={(event) => applyCustomPatch({ input: numberOrNull(event.target.value) })}
                      />
                    </Field>
                    <Field label="Output" htmlFor="custom-output">
                      <Input
                        id="custom-output"
                        type="number"
                        min="0"
                        step="0.0001"
                        value={editableNumber(activeCustom?.output)}
                        onChange={(event) => applyCustomPatch({ output: numberOrNull(event.target.value) })}
                      />
                    </Field>
                    <Field label="Cache read (hit)" htmlFor="custom-cache-read">
                      <Input
                        id="custom-cache-read"
                        type="number"
                        min="0"
                        step="0.0001"
                        value={editableNumber(activeCustom?.cacheRead)}
                        onChange={(event) => applyCustomPatch({ cacheRead: numberOrNull(event.target.value) })}
                      />
                    </Field>
                    <Field label="Cache write" htmlFor="custom-cache-write">
                      <Input
                        id="custom-cache-write"
                        type="number"
                        min="0"
                        step="0.0001"
                        value={editableNumber(activeCustom?.cacheWrite)}
                        onChange={(event) => applyCustomPatch({ cacheWrite: numberOrNull(event.target.value) })}
                      />
                    </Field>
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-medium">
                    Long-context multiplier <span className="font-normal text-muted-foreground">(applies only when context &gt; threshold)</span>
                  </h3>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Checkbox
                      id="multiplier-enabled"
                      checked={Boolean(activeCustom?.multiplier.enabled)}
                      onCheckedChange={(checked) =>
                        applyCustomPatch({ multiplier: { enabled: checked === true } })
                      }
                    />
                    <Label htmlFor="multiplier-enabled">Apply input/output multipliers above the threshold</Label>
                  </div>
                  <div className="mt-3 grid gap-4 sm:grid-cols-3">
                    <Field label="Threshold (K tokens)" htmlFor="multiplier-threshold">
                      <DraftNumberInput
                        id="multiplier-threshold"
                        min="1"
                        step="0.0001"
                        value={editableNumber((activeCustom?.multiplier.thresholdTokens ?? 272_000) / 1000)}
                        onCommit={(text) =>
                          applyCustomPatch({
                            multiplier: {
                              thresholdTokens: Math.max(1, numberOr(text, 272)) * 1000,
                            },
                          })
                        }
                      />
                    </Field>
                    <Field label="Input ×" htmlFor="multiplier-input">
                      <DraftNumberInput
                        id="multiplier-input"
                        min="1"
                        step="0.1"
                        value={editableNumber(activeCustom?.multiplier.inputMultiplier)}
                        onCommit={(text) =>
                          applyCustomPatch({
                            multiplier: { inputMultiplier: normalizeMultiplierInput(text) },
                          })
                        }
                      />
                    </Field>
                    <Field label="Output ×" htmlFor="multiplier-output">
                      <DraftNumberInput
                        id="multiplier-output"
                        min="1"
                        step="0.1"
                        value={editableNumber(activeCustom?.multiplier.outputMultiplier)}
                        onCommit={(text) =>
                          applyCustomPatch({
                            multiplier: { outputMultiplier: normalizeMultiplierInput(text) },
                          })
                        }
                      />
                    </Field>
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-medium">
                    Catalog-style tiers <span className="font-normal text-muted-foreground">(context ≥ minContextTokens; blank fields fall back to baseline)</span>
                  </h3>
                  <div className="mt-2 space-y-3">
                    {activeCustom?.tiers.length ? null : (
                      <p className="text-sm text-muted-foreground">No tiers yet.</p>
                    )}
                    {activeCustom?.tiers.map((tier, index) => (
                      <div key={index} className="grid gap-3 rounded-lg border border-border/70 p-3 sm:grid-cols-2 lg:grid-cols-6">
                        <Field label="Min context (K)" htmlFor={"tier-" + index + "-min"}>
                          <DraftNumberInput
                            id={"tier-" + index + "-min"}
                            min="0"
                            step="1"
                            value={editableNumber(tier.minContextTokens / 1000)}
                            onCommit={(text) => {
                              const value = numberOrNull(text);
                              if (value !== null) {
                                updateTier(index, { minContextTokens: Math.round(value * 1000) });
                              }
                            }}
                          />
                        </Field>
                        <Field label="Input / 1M" htmlFor={"tier-" + index + "-input"}>
                          <Input
                            id={"tier-" + index + "-input"}
                            type="number"
                            min="0"
                            step="0.0001"
                            value={editableNumber(tier.input)}
                            onChange={(event) => updateTier(index, { input: numberOrNull(event.target.value) })}
                          />
                        </Field>
                        <Field label="Output / 1M" htmlFor={"tier-" + index + "-output"}>
                          <Input
                            id={"tier-" + index + "-output"}
                            type="number"
                            min="0"
                            step="0.0001"
                            value={editableNumber(tier.output)}
                            onChange={(event) => updateTier(index, { output: numberOrNull(event.target.value) })}
                          />
                        </Field>
                        <Field label="Cache read / 1M" htmlFor={"tier-" + index + "-cache-read"}>
                          <Input
                            id={"tier-" + index + "-cache-read"}
                            type="number"
                            min="0"
                            step="0.0001"
                            value={editableNumber(tier.cacheRead)}
                            onChange={(event) => updateTier(index, { cacheRead: numberOrNull(event.target.value) })}
                          />
                        </Field>
                        <Field label="Cache write / 1M" htmlFor={"tier-" + index + "-cache-write"}>
                          <Input
                            id={"tier-" + index + "-cache-write"}
                            type="number"
                            min="0"
                            step="0.0001"
                            value={editableNumber(tier.cacheWrite)}
                            onChange={(event) => updateTier(index, { cacheWrite: numberOrNull(event.target.value) })}
                          />
                        </Field>
                        <div className="flex items-end">
                          <Button type="button" size="sm" variant="ghost" onClick={() => removeTier(index)}>
                            <Trash2Icon aria-hidden="true" />
                            Remove tier
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={addTier}>
                      <PlusIcon aria-hidden="true" />
                      Add tier
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={deleteActiveCustom}>
                      <Trash2Icon aria-hidden="true" />
                      Delete custom model
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Catalog prices</CardTitle>
                <CardDescription>
                  Catalog prices are read-only. Clone this model to edit prices or add your own tiers.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <ReadOnlyFact
                    label={timeTiers.length > 0 ? "Off-peak input / 1M" : "Input / 1M"}
                    value={formatCurrency(activeModel.input, activeModel.currency)}
                  />
                  <ReadOnlyFact
                    label={timeTiers.length > 0 ? "Off-peak output / 1M" : "Output / 1M"}
                    value={formatCurrency(activeModel.output, activeModel.currency)}
                  />
                  <ReadOnlyFact label="Cache read / 1M" value={formatCurrency(activeModel.cacheRead, activeModel.currency)} />
                  <ReadOnlyFact label="Cache write / 1M" value={formatCurrency(activeModel.cacheWrite, activeModel.currency)} />
                  <ReadOnlyFact label="Currency" value={activeModel.currency} />
                  <ReadOnlyFact label="Max context" value={maxK ? formatTokens(maxK * 1000) + " tokens" : "—"} />
                  {timeTiers.map((tier) => (
                    <ReadOnlyFact
                      key={tier.id}
                      label={
                        (tier.id === "off-peak" ? "Off-peak" : tier.id === "peak" ? "Peak" : tier.id) +
                        (tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
                        " input / output"
                      }
                      value={
                        formatCurrency(tier.input, activeModel.currency) +
                        " / " +
                        formatCurrency(tier.output, activeModel.currency)
                      }
                    />
                  ))}
                </div>
                {timeTiers.length > 0 ? (
                  <div className="space-y-1 text-sm text-muted-foreground">
                    {timeTiers.map((tier) => (
                      <p key={tier.id}>
                        {tier.id === "off-peak" ? "Off-peak" : tier.id === "peak" ? "Peak" : tier.id}
                        {(tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
                          " window: " +
                          formatTimeTierWindow(tier.window)}
                      </p>
                    ))}
                    <p>The full model page links to the official pricing source.</p>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={cloneActive}>
                    <PlusIcon aria-hidden="true" />
                    Clone as custom model
                  </Button>
                  <Link
                    className={buttonVariants({ variant: "outline" })}
                    to={modelPath(activeModel.provider, activeModel.id)}
                  >
                    Open full model page
                  </Link>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="sm:hidden">
            <Card>
              <CardContent className="flex items-center justify-between gap-3 py-4">
                <div>
                  <p className="text-xs text-muted-foreground">Total per turn</p>
                  <p className="price-figure text-2xl font-semibold">
                    {formatCurrency(result.metrics.totalCost, result.displayCurrency)}
                  </p>
                </div>
                <Badge variant="outline">{appliedTierLabel(result)}</Badge>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{activeModel.displayName}</CardTitle>
              <CardDescription className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">{activeModel.provider}/{activeModel.id}</span>
                <Badge variant="outline" className="text-[0.625rem] uppercase tracking-wide">{activeModel.kind}</Badge>
                <span>{activeModel.currency} prices · {appliedTierLabel(result)}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Context (K tokens)" htmlFor="context-k">
                <Input id="context-k" type="number" min="0" step="1" value={contextK} onChange={(event) => setContextK(event.target.value)} />
              </Field>
              <Field label="Cache hit rate (%)" htmlFor="hit-rate">
                <Input id="hit-rate" type="number" min="0" max="100" step="1" value={hitRatePct} onChange={(event) => setHitRatePct(event.target.value)} />
              </Field>
              <Field label="Output per turn (K tokens)" htmlFor="out-per-turn">
                <Input id="out-per-turn" type="number" min="0" step="1" value={outPerTurnK} onChange={(event) => setOutPerTurnK(event.target.value)} />
              </Field>
              <Field label="Display currency" htmlFor="currency">
                <Select items={currencyOptions} value={displayCurrency} onValueChange={(value) => setDisplayCurrency(value || "USD")}>
                  <SelectTrigger id="currency" aria-label="Display currency" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencyOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="USD → CNY rate" htmlFor="fx-rate">
                <Input id="fx-rate" type="number" min="0.0001" step="0.01" value={fxRate} onChange={(event) => setFxRate(event.target.value)} disabled={displayCurrency !== "CNY"} />
              </Field>
              <Field label="Pricing mode" htmlFor="pricing-mode">
                <Select items={modeOptions} value={mode} onValueChange={(value) => setMode((value || "auto") as PricingMode)}>
                  <SelectTrigger id="pricing-mode" aria-label="Pricing mode" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {modeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {timeTierOptions.length > 0 ? (
                <Field label="Time-of-day pricing" htmlFor="time-tier">
                  <Select
                    items={timeTierOptions}
                    value={timeTierId}
                    onValueChange={(value) => setTimeTierId(value || defaultTimeTierId(activeModel))}
                  >
                    <SelectTrigger id="time-tier" aria-label="Time-of-day pricing" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {timeTierOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
            </CardContent>
          </Card>

          {warnings.length > 0 ? (
            <Alert>
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>Notes on this calculation</AlertTitle>
              <AlertDescription>
                <ul className="list-inside list-disc">
                  {warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ResultStat className="hidden sm:block" label="Total per turn" value={formatCurrency(result.metrics.totalCost, result.displayCurrency)} emphasis />
            <ResultStat label="Input cost" value={formatCurrency(result.metrics.inputCost, result.displayCurrency)} />
            <ResultStat label="Output cost" value={formatCurrency(result.metrics.outputCost, result.displayCurrency)} />
            <ResultStat label="Mixed input / 1M" value={formatCurrency(result.metrics.mixedInputPricePer1M, result.displayCurrency)} />
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <CardHeader>
                <CardTitle>Cost curve</CardTitle>
                <CardDescription>
                  Single-turn cost across the published context window. Dashed lines mark price tiers.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CostCurve
                  model={activeModel}
                  options={options}
                  currentContextK={result.contextK}
                  currentCost={result.metrics.totalCost}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Effective prices</CardTitle>
                <CardDescription>Per 1,000,000 tokens at this context size.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <Row label="Cache hit" value={formatCurrency(result.money.hit, result.displayCurrency)} />
                <Row label="Input (miss)" value={formatCurrency(result.money.miss, result.displayCurrency)} />
                <Row label="Output" value={formatCurrency(result.money.out, result.displayCurrency)} />
                <Row label="Applied tier" value={appliedTierLabel(result)} />
                <Row label="Per-1M equivalent" value={formatCurrency(result.metrics.per1mEquivalent, result.displayCurrency)} />
                <Row label="Effective hit rate" value={(result.metrics.hitRate * 100).toFixed(0) + "%"} />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Tier boundaries</CardTitle>
              <CardDescription>Each row applies the same inputs at a tier boundary.</CardDescription>
            </CardHeader>
            <CardContent className="min-w-0">
              <Table>
                <TableCaption>Single-turn totals at each published pricing boundary.</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Boundary</TableHead>
                    <TableHead className="text-end">Context</TableHead>
                    <TableHead className="text-end">Input / 1M</TableHead>
                    <TableHead className="text-end">Output / 1M</TableHead>
                    <TableHead className="text-end">Cache hit / 1M</TableHead>
                    <TableHead className="text-end">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.label + row.contextK}>
                      <TableCell>{row.label}</TableCell>
                      <TableCell className="text-end">{formatTokens(row.contextK * 1000)} tokens</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(row.prices.miss, row.displayCurrency)}</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(row.prices.out, row.displayCurrency)}</TableCell>
                      <TableCell className="price-figure text-end">{formatCurrency(row.prices.hit, row.displayCurrency)}</TableCell>
                      <TableCell className="price-figure text-end font-medium">{formatCurrency(row.metrics.totalCost, row.displayCurrency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function ReadOnlyFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/70 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="price-figure mt-0.5 font-medium">{value}</p>
    </div>
  );
}

/**
 * Numeric input that keeps the text the user is typing while committing the
 * normalized/clamped value to the model, then shows the normalized value on
 * blur. This avoids a controlled input overwriting "0.5" with "1" mid-edit.
 */
function DraftNumberInput({
  id,
  value,
  min,
  step,
  onCommit,
}: {
  id: string;
  value: string;
  min?: string;
  step?: string;
  onCommit: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value);
  }, [value]);
  return (
    <Input
      id={id}
      type="number"
      min={min}
      step={step}
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        setText(value);
      }}
      onChange={(event) => {
        setText(event.target.value);
        onCommit(event.target.value);
      }}
    />
  );
}

function ResultStat({
  label,
  value,
  emphasis = false,
  className,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={"price-figure mt-1 " + (emphasis ? "text-2xl font-semibold" : "text-xl font-medium")}>{value}</p>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-2 last:border-0 last:pb-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="price-figure text-end font-medium">{value}</span>
    </div>
  );
}
