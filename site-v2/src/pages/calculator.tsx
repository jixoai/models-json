import {
  AlertTriangleIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  LayersIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  ScaleIcon,
  SearchIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { CostCurve } from "@/components/cost-curve";
import { FxRateInput } from "@/components/fx-rate-input";
import { ModelCompareCombobox } from "@/components/model-compare-combobox";
import { ModelComparison, comparisonColor, optionsForModel } from "@/components/model-comparison";
import { ModelIdentity } from "@/components/model-identity";
import { ErrorPanel, EmptyPanel, LoadingPanel } from "@/components/state-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  DISPLAY_CURRENCIES,
  FX_RATES,
  RATES_DATE,
  calcModelCost,
  calcSessionCost,
  fxPairFor,
  normalizeModelConfig,
  overrideRate,
  rateBetween,
  tierBoundaryRows,
  type CurveMetric,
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
  defaultCalculatorModelKey,
  defaultContextK,
  editableNumber,
  encodeShareConfig,
  findImportedEntry,
  importJsonText,
  loadCustomModels,
  newCustomModel,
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
import { useI18n } from "@/i18n";
import type { SearchIndexRow } from "@/data/types";
import { currencyLabel, formatCurrency, formatTimeTierWindow, formatTokens, percent } from "@/lib/format";
import { modelPath } from "@/lib/routes";
import { useAsyncData } from "@/lib/use-async-data";
import { usePageMeta } from "@/lib/use-page-meta";
import { searchNames } from "@/search/name-search";

const currencyOptions = DISPLAY_CURRENCIES.map((currency) => ({
  value: currency,
  label: currencyLabel(currency),
}));

type Translate = (key: string, params?: Record<string, string | number>) => string;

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

function modeOptionsFor(model: NormalizedModel | null, t: Translate): Array<{ value: PricingMode; label: string }> {
  const options: Array<{ value: PricingMode; label: string }> = [
    { value: "auto", label: t("calc.modeAuto") },
  ];
  if (model?.tiers.length) options.push({ value: "tiers", label: t("calc.modeTiers") });
  if (model?.multiplier.enabled) {
    options.push({ value: "multiplier", label: t("calc.modeMultiplier") });
  }
  options.push({ value: "base", label: t("calc.modeBase") });
  return options;
}

function timeTierOptionsFor(model: NormalizedModel | null, t: Translate): Array<{ value: string; label: string }> {
  return (model?.timeTiers ?? []).map((tier) => ({
    value: tier.id,
    label:
      (tier.id === "off-peak" ? t("model.offPeak") : tier.id === "peak" ? t("model.peak") : tier.id) +
      (tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
      (tier.default ? " " + t("model.defaultSuffix") : ""),
  }));
}

function defaultTimeTierId(model: NormalizedModel | null): string {
  const tiers = model?.timeTiers ?? [];
  return tiers.find((tier) => tier.default)?.id ?? tiers[0]?.id ?? "";
}

function timeTierShortLabel(
  tier: NonNullable<NormalizedModel["timeTiers"]>[number],
  t: Translate,
): string {
  const name =
    tier.id === "off-peak" ? t("model.offPeak") : tier.id === "peak" ? t("model.peak") : tier.id;
  return name + (tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "");
}

function appliedTierLabel(result: ReturnType<typeof calcModelCost>, t: Translate): string {
  const tier = result.prices.appliedTier;
  const timeTier = result.prices.appliedTimeTier;
  const timeLabel = timeTier
    ? (timeTier.id === "off-peak" ? t("model.offPeak") : timeTier.id === "peak" ? t("model.peak") : timeTier.id) +
      (timeTier.multiplier && timeTier.multiplier !== 1 ? " ×" + timeTier.multiplier : "")
    : "";
  if (!tier) return timeLabel || t("model.baseline");
  const baseLabel =
    tier.kind === "catalog-tier"
      ? t("model.atLeastTokens", { tokens: formatTokens(tier.minContextTokens) }) + " " + t("model.tier")
      : t("calc.tierMultiplierLabel", {
          tokens: formatTokens(tier.minContextTokens),
          input: tier.inputMultiplier ?? 1,
          output: tier.outputMultiplier ?? 1,
        });
  return timeLabel ? timeLabel + " · " + baseLabel : baseLabel;
}

function maxContextK(model: NormalizedModel | null): number | null {
  return model?.maxContextTokens ? model.maxContextTokens / 1000 : null;
}

function localizeCfgError(raw: string, t: Translate): string {
  if (raw === "The shared cfg parameter is empty.") return t("calc.cfgEmpty");
  if (raw.startsWith("The shared cfg parameter is too long")) return t("calc.cfgTooLong");
  if (raw === "The shared cfg parameter is not a valid shared configuration.") return t("calc.cfgInvalid");
  if (raw === "The shared cfg parameter has no usable model fields.") return t("calc.cfgNoModel");
  return raw;
}

function boundaryLabel(label: string, t: Translate): string {
  if (label === "Baseline (0)") return t("calc.boundaryBaseline");
  if (label === "Just below step") return t("calc.boundaryJustBelow");
  if (label === "At threshold (not multiplied)") return t("calc.boundaryAtThreshold");
  if (label === "Above step (multiplied)") return t("calc.boundaryAbove");
  if (label === "Max context") return t("calc.boundaryMaxContext");
  if (label.startsWith(">= ")) return t("model.atLeastTokens", { tokens: label.slice(3) });
  return label;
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

export function ComparatorPage() {
  const { t } = useI18n();
  usePageMeta(t("calc.title") + " — JixoAI Models", t("calc.description"));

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
  const [compareKeys, setCompareKeys] = useState<string[]>(() => {
    const seen = new Set<string>();
    const keys: string[] = [];
    for (const raw of params.getAll("cmp")) {
      if (!raw || raw.startsWith("custom:") || !splitKey(raw) || seen.has(raw)) continue;
      seen.add(raw);
      keys.push(raw);
      if (keys.length >= 3) break;
    }
    return keys;
  });
  const [compareQuery, setCompareQuery] = useState("");
  const [compareOpen, setCompareOpen] = useState(false);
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
  const [outUnit, setOutUnit] = useState<"k" | "steps">(() =>
    params.get("unit") === "steps" ? "steps" : "k",
  );
  const [metric, setMetric] = useState<CurveMetric>(() =>
    params.get("metric") === "step" ? "step" : "session",
  );
  const [startContextK, setStartContextK] = useState(() => {
    const value = params.get("start");
    return value === null ? "" : String(Math.max(0, numberOr(value, 0)));
  });
  const [steps, setSteps] = useState(() => {
    const value = params.get("steps");
    return value === null ? "" : String(Math.max(0, numberOr(value, 0)));
  });
  const [customFx, setCustomFx] = useState(() => {
    const value = params.get("fx");
    const parsed = value === null ? NaN : Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : "";
  });
  const initialCurrency = params.get("cur");
  const [displayCurrency, setDisplayCurrency] = useState(() =>
    initialCurrency && DISPLAY_CURRENCIES.includes(initialCurrency as (typeof DISPLAY_CURRENCIES)[number])
      ? initialCurrency
      : "USD",
  );
  const initialUrlMode = parsePricingMode(params.get("mode"));
  const [mode, setMode] = useState<PricingMode>(() => initialUrlMode ?? "auto");
  const initialTimeTier = params.get("tt") || "";
  const [timeTierId, setTimeTierId] = useState(initialTimeTier);
  const requestedTimeTierRef = useRef(initialTimeTier);
  const contextFromUrlRef = useRef(initialContext !== null);
  const currencyFromUrlRef = useRef(
    Boolean(
      initialCurrency &&
        DISPLAY_CURRENCIES.includes(initialCurrency as (typeof DISPLAY_CURRENCIES)[number]),
    ),
  );
  const modeFromUrlRef = useRef(initialUrlMode !== null);

  const metaState = useAsyncData(loadMeta, []);
  const indexState = useAsyncData(
    () => (pickerRequested ? loadSearchIndex() : Promise.resolve(null)),
    [pickerRequested],
  );
  const defaultKey = useMemo(
    () => defaultCalculatorModelKey(metaState.data?.featured),
    [metaState.data],
  );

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

  const peerKeys = useMemo(
    () => compareKeys.filter((key) => key !== modelKey).slice(0, 3),
    [compareKeys, modelKey],
  );
  const peerKeySignature = peerKeys.join("|");
  const peerModelsState = useAsyncData(
    async () => {
      if (peerKeys.length === 0) return [] as NormalizedModel[];
      const loaded = await Promise.all(
        peerKeys.map(async (key) => {
          const parts = splitKey(key);
          if (!parts) return null;
          try {
            const raw = await loadModel(parts.provider, parts.id);
            return raw ? normalizeModelConfig(raw, { custom: false }).model : null;
          } catch {
            return null;
          }
        }),
      );
      return loaded.filter((model): model is NormalizedModel => Boolean(model));
    },
    [peerKeySignature],
  );
  const peerModels = useMemo(() => {
    const loaded = peerModelsState.data ?? [];
    return peerKeys
      .map((key) => loaded.find((model) => keyOf(model) === key))
      .filter((model): model is NormalizedModel => Boolean(model));
  }, [peerKeys, peerModelsState.data]);

  useEffect(() => {
    if (!modelKey) return;
    setCompareKeys((previous) =>
      previous.includes(modelKey) ? previous.filter((key) => key !== modelKey) : previous,
    );
  }, [modelKey]);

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
      messages: [t("calc.msgModelUnavailable")],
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
  const assumptionsInitializedRef = useRef(false);
  useEffect(() => {
    if (!activeModel) return;
    if (lastInitializedSelectionRef.current === activeSelectionKey) return;
    lastInitializedSelectionRef.current = activeSelectionKey;
    if (!assumptionsInitializedRef.current) {
      // First active model only: seed context size, native display currency,
      // mode and time tier from the URL (or model defaults). Switching the
      // current model afterwards keeps the same assumptions so compared rows
      // stay comparable; only the time tier falls back when unsupported.
      assumptionsInitializedRef.current = true;
      lastModelCurrencyRef.current = activeModel.currency || "USD";
      if (!contextFromUrlRef.current) {
        setContextK(editableNumber(defaultContextK(activeModel)));
      }
      contextFromUrlRef.current = false;
      if (!currencyFromUrlRef.current) {
        setDisplayCurrency((DISPLAY_CURRENCIES as readonly string[]).includes(activeModel.currency) ? activeModel.currency : "USD");
      }
      currencyFromUrlRef.current = false;
      const requestedMode = modeFromUrlRef.current ? initialUrlMode : null;
      modeFromUrlRef.current = false;
      const allowed = modeOptionsFor(activeModel, t).map((option) => option.value);
      setMode(requestedMode && allowed.includes(requestedMode) ? requestedMode : "auto");
      const allowedTimeTiers = (activeModel.timeTiers ?? []).map((tier) => tier.id);
      const requestedTimeTier = requestedTimeTierRef.current;
      requestedTimeTierRef.current = "";
      setTimeTierId(
        allowedTimeTiers.includes(requestedTimeTier)
          ? requestedTimeTier
          : defaultTimeTierId(activeModel),
      );
    } else {
      const previousCurrency = lastModelCurrencyRef.current;
      const nextCurrency = activeModel.currency || "USD";
      if (previousCurrency && previousCurrency !== nextCurrency) {
        const previousPair = fxPairFor(previousCurrency, displayCurrency);
        const nextPair = fxPairFor(nextCurrency, displayCurrency);
        if (previousPair.from !== nextPair.from || previousPair.to !== nextPair.to) {
          setCustomFx("");
        }
      }
      lastModelCurrencyRef.current = nextCurrency;
      const allowedTimeTiers = (activeModel.timeTiers ?? []).map((tier) => tier.id);
      setTimeTierId((previous) =>
        allowedTimeTiers.includes(previous) ? previous : defaultTimeTierId(activeModel),
      );
    }
    // The selection key is the model identity; price edits and model switches
    // must not reset the user's context/hit/output assumptions. Include
    // activeModel so a catalog model loaded after the key arrives initializes
    // its time tier instead of leaving the selector blank.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSelectionKey, activeModel]);

  useEffect(() => {
    if (!activeModel) return;
    const allowed = modeOptionsFor(activeModel, t).map((option) => option.value);
    if (!allowed.includes(mode)) setMode("auto");
  }, [activeModel, mode]);

  const fxPair = fxPairFor(activeModel?.currency ?? "USD", displayCurrency);
  const fxSnapshotRate = rateBetween(fxPair.from, fxPair.to, FX_RATES);
  const parsedCustomFx = Number(customFx);
  const fxRates = useMemo(
    () =>
      customFx.trim() !== "" && Number.isFinite(parsedCustomFx) && parsedCustomFx > 0
        ? overrideRate(FX_RATES, fxPair.from, fxPair.to, parsedCustomFx)
        : FX_RATES,
    [customFx, parsedCustomFx, fxPair.from, fxPair.to],
  );
  const lastModelCurrencyRef = useRef<string | null>(null);

  const startContextValue = startContextK.trim() === "" ? undefined : Math.max(0, numberValue(startContextK, 0));
  const stepsValue = steps.trim() === "" ? undefined : Math.max(0, numberValue(steps, 0));
  const options = useMemo(
    () => ({
      contextK: Math.max(0, numberValue(contextK, 0)),
      hitRatePct: numberValue(hitRatePct, 98),
      outPerTurnK: Math.max(0, numberValue(outPerTurnK, 4)),
      displayCurrency,
      rates: fxRates,
      mode,
      timeTierId: timeTierId || undefined,
      ...(startContextValue !== undefined ? { startContextK: startContextValue } : {}),
      ...(stepsValue !== undefined ? { steps: stepsValue } : {}),
    }),
    [contextK, hitRatePct, outPerTurnK, displayCurrency, fxRates, mode, timeTierId, startContextValue, stepsValue],
  );
  const session = activeModel ? calcSessionCost(activeModel, options) : null;
  const resultOptions =
    metric === "session" &&
    session &&
    activeModel &&
    Math.abs(session.endContextK - options.contextK) > 1e-9
      ? { ...options, contextK: session.endContextK, steps: undefined }
      : options;
  const result = activeModel ? calcModelCost(activeModel, resultOptions) : null;
  const activeTotal = session && metric === "session" ? session.totalCost : result?.metrics.totalCost ?? 0;
  const activeInputCost =
    session && metric === "session" ? session.inputCost : result?.metrics.inputCost ?? 0;
  const activeOutputCost =
    session && metric === "session" ? session.outputCost : result?.metrics.outputCost ?? 0;
  const curveSeries = useMemo(() => {
    if (!activeModel) return [];
    return [activeModel, ...peerModels].flatMap((model, index) => {
      const modelOptions = optionsForModel(model, options);
      const tiers = model.timeTiers ?? [];
      const color = comparisonColor(index);
      if (tiers.length > 1) {
        const primaryTierId = modelOptions.timeTierId ?? defaultTimeTierId(model);
        return tiers.map((tier) => ({
          id: model.key + ":" + tier.id,
          model,
          label: model.displayName,
          tierLabel: timeTierShortLabel(tier, t),
          options: { ...modelOptions, timeTierId: tier.id },
          color,
          active: index === 0 && tier.id === primaryTierId,
          dashed: tier.id !== primaryTierId,
        }));
      }
      return [
        {
          id: model.key,
          model,
          label: model.displayName,
          options: modelOptions,
          color,
          active: index === 0,
        },
      ];
    });
  }, [activeModel, peerModels, options, t]);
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

  const compareMatches = useMemo(() => {
    const excluded = new Set<string>([modelKey, ...compareKeys]);
    const catalogRows = (indexState.data?.models || []).filter((row) => !excluded.has(keyOf(row)));
    const query = compareQuery.trim();
    if (query) {
      if (!indexState.data) return [] as SearchIndexRow[];
      return searchNames(catalogRows, query, 8).map((entry) => entry.model);
    }
    const seen = new Set<string>();
    const picks: SearchIndexRow[] = [];
    const addRows = (rows: SearchIndexRow[]) => {
      for (const row of rows) {
        const key = keyOf(row);
        if (excluded.has(key) || seen.has(key)) continue;
        seen.add(key);
        picks.push(row);
        if (picks.length >= 8) break;
      }
    };
    addRows(metaState.data?.featured || []);
    addRows(catalogRows);
    return picks;
  }, [compareQuery, indexState.data, metaState.data, modelKey, compareKeys]);

  const compareSuggestions = useMemo(() => {
    const featured = metaState.data?.featured || [];
    const seen = new Set<string>([modelKey, ...compareKeys]);
    const picks: SearchIndexRow[] = [];
    for (const row of featured) {
      const key = keyOf(row);
      if (seen.has(key)) continue;
      seen.add(key);
      picks.push(row);
      if (picks.length >= 3) break;
    }
    return picks;
  }, [metaState.data, modelKey, compareKeys]);

  function addCompare(key: string): void {
    if (!key || key === modelKey || compareKeys.includes(key)) return;
    if (compareKeys.length >= 3) {
      setStatus({ kind: "info", messages: [t("calc.compareMax")] });
      return;
    }
    setCompareKeys((previous) => (previous.includes(key) ? previous : [...previous, key]));
    setCompareQuery("");
    setPickerRequested(true);
  }

  function removeCompare(key: string): void {
    setCompareKeys((previous) => previous.filter((entry) => entry !== key));
  }

  // Switching the current model must not discard the rest of the comparison.
  // The previous current model becomes the first peer instead (catalog peers
  // only: custom models cannot be loaded as comparison peers).
  function rememberCurrentInComparison(
    previousKey: string,
    nextKey: string,
    apply?: () => void,
  ): void {
    apply?.();
    if (!previousKey || previousKey === nextKey) return;
    if (previousKey.startsWith("custom:") || !splitKey(previousKey)) return;
    setCompareKeys((previous) => {
      const others = previous.filter((entry) => entry !== previousKey && entry !== nextKey);
      return [previousKey, ...others].slice(0, 3);
    });
  }

  function promoteModel(model: NormalizedModel): void {
    const key = keyOf(model);
    setCustomDraft(null);
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
    rememberCurrentInComparison(modelKey, key, () => setModelKey(key));
  }

  const shareState = useMemo<ShareUrlState | null>(
    () =>
      activeModel
        ? {
            model: isCustomKey && activeCustom ? "custom:" + activeCustom.id : modelKey,
            cfg: isCustomKey && activeCustom ? encodeShareConfig(activeCustom) : null,
            ...options,
            outUnit: outUnit === "steps" ? "steps" : undefined,
            metric: metric === "step" ? "step" : undefined,
            startContextK: startContextValue,
            steps: stepsValue,
            fx:
              customFx.trim() !== "" &&
              Number.isFinite(parsedCustomFx) &&
              parsedCustomFx > 0 &&
              Math.abs(parsedCustomFx - fxSnapshotRate) > 1e-9
                ? parsedCustomFx
                : undefined,
            compare: peerKeys.length > 0 ? peerKeys : undefined,
            timeTierId: timeTierId || null,
          }
        : null,
    [activeModel, activeCustom, isCustomKey, modelKey, options, outUnit, metric, startContextValue, stepsValue, customFx, parsedCustomFx, fxSnapshotRate, peerKeys, timeTierId],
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
      // Preserve the active locale parameter; dropping it makes LocaleProvider
      // add lang= back on the next render and creates an endless
      // replaceState ping-pong (add lang -> remove lang -> add lang...).
      const lang = new URLSearchParams(currentSearch).get("lang");
      if (lang) nextParams.set("lang", lang);
      const next = nextParams.toString();
      if (next !== currentSearch) {
        lastSyncedUrlRef.current = {
          model: nextParams.get("model") || "",
          cfg: nextParams.get("cfg") || "",
        };
        setParams(nextParams, { replace: true });
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [shareState, currentSearch, setParams]);

  const warnings: string[] = [];
  if (result) {
    if (result.warnings.includes("input-missing")) warnings.push(t("calc.warnInputMissing"));
    if (result.warnings.includes("output-missing")) warnings.push(t("calc.warnOutputMissing"));
    if (result.warnings.includes("cache-missing")) warnings.push(t("calc.warnCacheMissing"));
  }
  if (activeModel && activeModel.input === null && activeModel.output === null) {
    warnings.push(t("calc.warnNoBaseline"));
  }
  if (contextExceedsMax) {
    warnings.push(t("calc.warnContextExceeds"));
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
        ? t("model.offPeak")
        : selectedTimeTier.id === "peak"
          ? t("model.peak")
          : selectedTimeTier.id;
    warnings.push(t("calc.warnTimeTier", { tier: selectedLabel }));
    if (peak && peak.window) {
      warnings.push(t("calc.warnPeakWindow", { window: formatTimeTierWindow(peak.window) }));
    }
  }

  function commitCustomModels(next: NormalizedModel[]): void {
    customModelsRef.current = next;
    setCustomModels(next);
    if (saveCustomModels(next)) {
      setStorageNotice(null);
    } else {
      setStorageNotice(t("calc.msgStorageBlocked"));
    }
  }

  function selectCatalogRow(row: SearchIndexRow): void {
    const key = keyOf(row);
    if (importedKeys.has(key)) {
      const raw = findImportedEntry(importedEntries, row.provider, row.id);
      if (!raw) {
        setStatus({
          kind: "error",
          messages: [t("calc.msgImportedModelGone", { key })],
        });
        return;
      }
      const model = normalizeImportedModel(
        raw,
        row.provider,
        t("calc.importedSource", { provider: row.provider }),
      );
      if (!model) {
        setStatus({
          kind: "error",
          messages: [t("calc.msgImportedModelInvalid", { key })],
        });
        return;
      }
      const nextKey = "custom:" + model.id;
      setCustomDraft(model);
      keepEmptySelectionRef.current = false;
      setCfgErrorNotice(null);
      rememberCurrentInComparison(modelKey, nextKey, () => setModelKey(nextKey));
      setStatus({
        kind: "info",
        messages: [t("calc.msgLoadedImported", { key })],
      });
      return;
    }
    setCustomDraft(null);
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
    rememberCurrentInComparison(modelKey, key, () => setModelKey(key));
  }

  function selectStoredCustom(model: NormalizedModel): void {
    const nextKey = "custom:" + model.id;
    setCustomDraft(null);
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
    rememberCurrentInComparison(modelKey, nextKey, () => setModelKey(nextKey));
    setStatus({ kind: "info", messages: [t("calc.msgEditing", { name: model.displayName })] });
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
        messages: [t("calc.msgDeletedSelected", { name: remaining[0].displayName })],
      });
    } else {
      keepEmptySelectionRef.current = true;
      setModelKey("");
      setStatus({
        kind: "info",
        messages: [t("calc.msgDeletedLast")],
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
    setStatus({ kind: "info", messages: [t("calc.msgRemoved", { key: model.key })] });
  }

  function createCustom(): void {
    const model = newCustomModel(
      { displayName: t("calc.defaultCustomName", { count: customModelsRef.current.length + 1 }) },
      customModelsRef.current,
    );
    commitCustomModels(upsertCustomModel(customModelsRef.current, model));
    keepEmptySelectionRef.current = false;
    setCfgErrorNotice(null);
    setModelKey("custom:" + model.id);
    setCustomDraft(null);
    setStatus({
      kind: "success",
      messages: [t("calc.msgCreated")],
    });
  }

  function saveAsCustom(): void {
    if (!activeCustom) return;
    if (customModelsRef.current.some((model) => model.key === activeCustom.key)) {
      setStatus({ kind: "info", messages: [t("calc.msgAlreadySaved", { name: activeCustom.displayName })] });
      return;
    }
    commitCustomModels(upsertCustomModel(customModelsRef.current, activeCustom));
    setCustomDraft(null);
    setStatus({
      kind: "success",
      messages: [t("calc.msgSaved", { name: activeCustom.displayName })],
    });
  }

  function cloneActive(): void {
    if (!activeModel) return;
    const model = newCustomModel(
      {
        displayName: t("calc.cloneName", { name: activeModel.displayName }),
        provider: activeModel.provider,
        ...(activeModel.vendor ? { vendor: activeModel.vendor } : {}),
        ...(activeModel.iconName ? { iconName: activeModel.iconName } : {}),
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
      messages: [t("calc.msgCloned")],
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
        messages: [t("calc.msgImportedCatalog", { count: outcome.rows.length })],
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
      messages: [t("calc.msgImported", { count: outcome.imported.length }), ...notes],
    });
  }

  async function handleFile(file: File | null): Promise<void> {
    if (!file) return;
    try {
      applyImport(await file.text());
    } catch (error) {
      setStatus({
        kind: "error",
        messages: [t("calc.msgImportFailed", { error: error instanceof Error ? error.message : String(error) })],
      });
    }
  }

  function exportCustomSet(): void {
    if (customModels.length === 0) {
      setStatus({ kind: "warning", messages: [t("calc.msgNoCustomToExport")] });
      return;
    }
    if (!downloadJson("models-json-custom-models.json", customSetToExport(customModels))) {
      setStatus({ kind: "error", messages: [t("calc.msgExportFailed")] });
      return;
    }
    setStatus({
      kind: "success",
      messages: [t("calc.msgExportedCustom", { count: customModels.length })],
    });
  }

  function exportActiveModel(): void {
    if (!activeCustom) return;
    const filename = "models-json-" + activeCustom.id + ".json";
    if (!downloadJson(filename, customModelToExport(activeCustom))) {
      setStatus({ kind: "error", messages: [t("calc.msgExportFailed")] });
      return;
    }
    setStatus({ kind: "success", messages: [t("calc.msgExportedFile", { filename })] });
  }

  async function copyShareUrl(): Promise<void> {
    if (!share) return;
    if (!share.withinBudget) {
      setStatus({ kind: "error", messages: [share.error || t("calc.msgShareOverBudget")] });
      return;
    }
    try {
      await navigator.clipboard.writeText(share.url);
      setStatus({
        kind: "success",
        messages: [t("calc.msgShareCopied")],
      });
    } catch {
      setStatus({
        kind: "warning",
        messages: [t("calc.msgCopyFailed")],
      });
    }
  }

  const [mobileTab, setMobileTab] = useState<"inputs" | "results">("results");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const compareInputRef = useRef<HTMLInputElement>(null);

  const modeOptions = modeOptionsFor(activeModel, t);
  const timeTierOptions = timeTierOptionsFor(activeModel, t);

  return (
    <div className="app-shell relative">
      <header className="flex shrink-0 items-center gap-3 border-b border-border/60 bg-background/65 px-3 py-2.5 backdrop-blur lg:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="min-w-0">
            <p className="section-label">{t("calc.calculator")}</p>
            <h1 className="mt-0.5 flex items-center gap-2 text-base font-semibold tracking-tight sm:text-lg md:text-xl">
              <ScaleIcon className="size-4 shrink-0 text-muted-foreground sm:size-5" aria-hidden="true" />
              {t("calc.title")}
            </h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 px-2.5"
            onClick={() => void copyShareUrl()}
            disabled={!shareState}
            aria-label={t("calc.copyShare")}
            title={t("calc.copyShare")}
          >
            <CopyIcon aria-hidden="true" />
            <span className="hidden md:inline">{t("calc.copyShare")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9"
            onClick={() => setLibraryOpen(true)}
            aria-label={t("calc.library")}
            title={t("calc.library")}
          >
            <LayersIcon aria-hidden="true" />
            <span className="hidden md:inline">{t("calc.library")}</span>
          </Button>
        </div>
      </header>

      {storageNotice || cfgErrorNotice || (cfgParam && isCustomKey && !activeCustom && !cfgDecoded?.error) || status ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-50 mx-auto flex max-w-xl flex-col gap-2 px-3">
          {storageNotice ? (
            <Alert variant="destructive" className="pointer-events-auto bg-popover shadow-lg">
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>{t("calc.storedTitle")}</AlertTitle>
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
                    {t("calc.resetStored")}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setStorageNotice(null)}>
                    {t("calc.dismiss")}
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          ) : null}
          {cfgErrorNotice ? (
            <Alert className="pointer-events-auto bg-popover shadow-lg">
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>{t("calc.sharedTitle")}</AlertTitle>
              <AlertDescription>
                {localizeCfgError(cfgErrorNotice, t)} {t("calc.sharedStillOpens")}
              </AlertDescription>
            </Alert>
          ) : null}
          {cfgParam && isCustomKey && !activeCustom && !cfgDecoded?.error ? (
            <Alert className="pointer-events-auto bg-popover shadow-lg">
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>{t("calc.sharedTitle")}</AlertTitle>
              <AlertDescription>{t("calc.sharedNoUsableModel")}</AlertDescription>
            </Alert>
          ) : null}
          {status ? (
            status.kind === "error" || status.kind === "warning" ? (
              <Alert
                variant={status.kind === "error" ? "destructive" : "default"}
                className="pointer-events-auto bg-popover shadow-lg"
              >
                <AlertTriangleIcon aria-hidden="true" />
                <AlertTitle>
                  {status.kind === "error" ? t("calc.statusErrorTitle") : t("calc.statusNoticeTitle")}
                </AlertTitle>
                <AlertDescription>
                  <ul className="list-inside list-disc">
                    {status.messages.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            ) : (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-auto mx-auto rounded-full border border-border/70 bg-popover/95 px-3.5 py-1.5 text-xs text-muted-foreground shadow-lg backdrop-blur"
              >
                {status.messages.join(" ")}
              </div>
            )
          ) : null}
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1">
        {libraryOpen ? (
          <>
            <div
              className="absolute inset-0 z-30 bg-background/55 backdrop-blur-[2px]"
              onClick={() => setLibraryOpen(false)}
              aria-hidden="true"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label={t("calc.library")}
              className="absolute inset-y-0 start-0 z-40 flex w-full max-w-[24rem] flex-col border-e border-border/70 bg-background shadow-2xl"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
                <div className="min-w-0">
                  <p className="section-label">{t("calc.library")}</p>
                  {activeModel ? (
                    <ModelIdentity
                      model={activeModel}
                      size={20}
                      className="mt-0.5 min-w-0"
                      nameClassName="text-sm font-semibold"
                    />
                  ) : (
                    <p className="mt-0.5 truncate text-sm font-semibold">{t("calc.model")}</p>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setLibraryOpen(false)}
                  aria-label={t("calc.dismiss")}
                  title={t("calc.dismiss")}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </div>
              <ScrollArea className="min-h-0 flex-1" contentClassName="space-y-3 p-3">
                <Card className="border-border/60 bg-card/75 shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{t("calc.model")}</CardTitle>
                    <CardDescription className="text-xs">{t("calc.modelDesc")}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="relative">
                      <SearchIcon
                        className="pointer-events-none absolute inset-y-0 start-2.5 my-auto size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        type="search"
                        aria-label={t("calc.searchLabel")}
                        placeholder={t("calc.searchPlaceholder")}
                        value={pickerQuery}
                        onFocus={() => setPickerRequested(true)}
                        onChange={(event) => {
                          setPickerRequested(true);
                          setPickerQuery(event.target.value);
                        }}
                        className="h-9 ps-8"
                      />
                    </div>
                    {pickerRequested && indexState.status === "loading" ? (
                      <p role="status" className="text-xs text-muted-foreground">{t("calc.loadingIndex")}</p>
                    ) : null}
                    {indexState.status === "error" ? (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{t("calc.indexError")}</span>
                        <Button variant="outline" size="sm" onClick={indexState.retry}>
                          <RefreshCwIcon aria-hidden="true" />
                          {t("common.retry")}
                        </Button>
                      </div>
                    ) : null}
                    {(pickerRequested || pickerQuery.trim()) && matches.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {matches.map((entry) => {
                          const key = keyOf(entry);
                          const selectedKey = importedKeys.has(key) ? "custom:" + entry.id : key;
                          return (
                            <Button
                              key={key}
                              type="button"
                              size="sm"
                              variant={selectedKey === modelKey ? "default" : "outline"}
                              className="h-auto min-h-7 max-w-full justify-start gap-1.5 rounded-lg px-2 py-1"
                              onClick={() => selectCatalogRow(entry)}
                            >
                              <ModelIdentity
                                model={entry}
                                size={16}
                                className="min-w-0"
                                nameClassName="text-xs"
                              />
                              {importedKeys.has(key) ? (
                                <Badge variant="secondary">{t("calc.importedBadge")}</Badge>
                              ) : null}
                            </Button>
                          );
                        })}
                      </div>
                    ) : pickerQuery.trim() && pickerRequested && indexState.status === "success" ? (
                      <p className="text-xs text-muted-foreground">
                        {t("calc.noMatches", { query: pickerQuery.trim() })}
                      </p>
                    ) : null}
                    {modelKey ? (
                      <p className="truncate font-mono text-[0.65rem] text-muted-foreground">
                        {t("calc.selected", { key: modelKey })}
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">{t("calc.chooseModel")}</p>
                    )}
                    {activeModel ? (
                      <div className="space-y-2.5 rounded-xl border border-border/60 bg-background/40 p-3">
                        <div className="flex min-w-0 items-start gap-2">
                          <ModelIdentity
                            model={activeModel}
                            size={24}
                            className="min-w-0 flex-1"
                            nameClassName="text-sm font-medium"
                            meta={activeModel.provider + "/" + activeModel.id + " · " + activeModel.sourceLabel}
                          />
                          <Badge variant="outline" className="shrink-0 text-[0.6rem] uppercase tracking-wide">
                            {activeModel.kind}
                          </Badge>
                        </div>
                        {!isCustomKey ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button type="button" size="sm" variant="outline" onClick={cloneActive}>
                              <PlusIcon aria-hidden="true" />
                              {t("calc.clone")}
                            </Button>
                            <Link
                              className={buttonVariants({ variant: "ghost", size: "sm" })}
                              to={modelPath(activeModel.provider, activeModel.id)}
                            >
                              {t("calc.openModelPage")}
                            </Link>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {!isCustomKey && activeModel ? (
                      <details className="rounded-xl border border-border/60 bg-background/30 p-3">
                        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                          {t("calc.catalogPrices")}
                        </summary>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          <ReadOnlyFact
                            label={timeTiers.length > 0 ? t("calc.offPeakInput") : t("calc.inputPerM")}
                            value={formatCurrency(activeModel.input, activeModel.currency)}
                          />
                          <ReadOnlyFact
                            label={timeTiers.length > 0 ? t("calc.offPeakOutput") : t("calc.outputPerM")}
                            value={formatCurrency(activeModel.output, activeModel.currency)}
                          />
                          <ReadOnlyFact
                            label={t("calc.cacheReadPerM")}
                            value={formatCurrency(activeModel.cacheRead, activeModel.currency)}
                          />
                          <ReadOnlyFact
                            label={t("calc.cacheWritePerM")}
                            value={formatCurrency(activeModel.cacheWrite, activeModel.currency)}
                          />
                          <ReadOnlyFact label={t("calc.currencyLabel")} value={currencyLabel(activeModel.currency)} />
                          <ReadOnlyFact
                            label={t("calc.maxContextFact")}
                            value={maxK ? formatTokens(maxK * 1000) + " " + t("model.tokensUnit") : "—"}
                          />
                          {timeTiers.map((tier) => (
                            <ReadOnlyFact
                              key={tier.id}
                              label={
                                (tier.id === "off-peak"
                                  ? t("model.offPeak")
                                  : tier.id === "peak"
                                    ? t("model.peak")
                                    : tier.id) +
                                (tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
                                " " +
                                t("calc.inputOutputSuffix")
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
                          <div className="mt-2 space-y-0.5 text-[0.65rem] text-muted-foreground">
                            {timeTiers.map((tier) => (
                              <p key={tier.id}>
                                {tier.id === "off-peak"
                                  ? t("model.offPeak")
                                  : tier.id === "peak"
                                    ? t("model.peak")
                                    : tier.id}
                                {(tier.multiplier && tier.multiplier !== 1 ? " ×" + tier.multiplier : "") +
                                  " " +
                                  t("calc.window") +
                                  ": " +
                                  formatTimeTierWindow(tier.window)}
                              </p>
                            ))}
                          </div>
                        ) : null}
                        <p className="mt-2 text-[0.65rem] text-muted-foreground">{t("calc.catalogPricesDesc")}</p>
                      </details>
                    ) : null}
                  </CardContent>
                </Card>

                {isCustomKey && activeCustom ? (
                  <Card className="border-border/60 bg-card/75 shadow-none">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{t("calc.customPrices")}</CardTitle>
                      <CardDescription className="text-xs">{t("calc.editsSave")}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label={t("calc.displayName")} htmlFor="custom-display-name">
                          <Input
                            key={"custom-name-" + (activeCustom?.id ?? "") + "-" + (activeCustom?.sourceLabel ?? "")}
                            id="custom-display-name"
                            defaultValue={activeCustom?.displayName ?? ""}
                            onChange={(event) => applyCustomPatch({ displayName: event.target.value })}
                          />
                        </Field>
                        <Field label={t("browse.groupProvider")} htmlFor="custom-provider">
                          <Input
                            key={"custom-provider-" + (activeCustom?.id ?? "")}
                            id="custom-provider"
                            defaultValue={activeCustom?.provider ?? ""}
                            onChange={(event) =>
                              applyCustomPatch({ provider: event.target.value.trim() || "custom" })
                            }
                          />
                        </Field>
                        <Field label={t("calc.currencyLabel")} htmlFor="custom-currency">
                          <Select
                            items={currencyOptions}
                            value={activeCustom?.currency ?? "USD"}
                            onValueChange={(value) => applyCustomPatch({ currency: value || "USD" })}
                          >
                            <SelectTrigger
                              id="custom-currency"
                              aria-label={t("calc.customCurrencyAria")}
                              className="w-full"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {currencyOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>
                        <Field label={t("calc.maxContext")} htmlFor="custom-max-context">
                          <Input
                            id="custom-max-context"
                            type="number"
                            min="0"
                            step="1"
                            value={
                              activeCustom?.maxContextTokens
                                ? editableNumber(activeCustom.maxContextTokens / 1000)
                                : ""
                            }
                            onChange={(event) => {
                              const value = numberOrNull(event.target.value);
                              applyCustomPatch({ maxContextTokens: value === null ? null : value * 1000 });
                            }}
                          />
                        </Field>
                      </div>

                      <div>
                        <h3 className="text-xs font-medium text-muted-foreground">{t("calc.basePrices")}</h3>
                        <div className="mt-2 grid gap-3 sm:grid-cols-2">
                          <Field label={t("calc.inputUncached")} htmlFor="custom-input">
                            <Input
                              id="custom-input"
                              type="number"
                              min="0"
                              step="0.0001"
                              value={editableNumber(activeCustom?.input)}
                              onChange={(event) => applyCustomPatch({ input: numberOrNull(event.target.value) })}
                            />
                          </Field>
                          <Field label={t("calc.output")} htmlFor="custom-output">
                            <Input
                              id="custom-output"
                              type="number"
                              min="0"
                              step="0.0001"
                              value={editableNumber(activeCustom?.output)}
                              onChange={(event) => applyCustomPatch({ output: numberOrNull(event.target.value) })}
                            />
                          </Field>
                          <Field label={t("calc.cacheRead")} htmlFor="custom-cache-read">
                            <Input
                              id="custom-cache-read"
                              type="number"
                              min="0"
                              step="0.0001"
                              value={editableNumber(activeCustom?.cacheRead)}
                              onChange={(event) =>
                                applyCustomPatch({ cacheRead: numberOrNull(event.target.value) })
                              }
                            />
                          </Field>
                          <Field label={t("calc.cacheWrite")} htmlFor="custom-cache-write">
                            <Input
                              id="custom-cache-write"
                              type="number"
                              min="0"
                              step="0.0001"
                              value={editableNumber(activeCustom?.cacheWrite)}
                              onChange={(event) =>
                                applyCustomPatch({ cacheWrite: numberOrNull(event.target.value) })
                              }
                            />
                          </Field>
                        </div>
                      </div>

                      <div>
                        <h3 className="text-xs font-medium text-muted-foreground">
                          {t("calc.longContext")}{" "}
                          <span className="font-normal">{t("calc.longContextHint")}</span>
                        </h3>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Checkbox
                            id="multiplier-enabled"
                            checked={Boolean(activeCustom?.multiplier.enabled)}
                            onCheckedChange={(checked) =>
                              applyCustomPatch({ multiplier: { enabled: checked === true } })
                            }
                          />
                          <Label htmlFor="multiplier-enabled" className="text-xs">
                            {t("calc.applyMultiplier")}
                          </Label>
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-3">
                          <Field label={t("calc.thresholdK")} htmlFor="multiplier-threshold">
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
                          <Field label={t("calc.inputMultiplier")} htmlFor="multiplier-input">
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
                          <Field label={t("calc.outputMultiplier")} htmlFor="multiplier-output">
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
                        <h3 className="text-xs font-medium text-muted-foreground">
                          {t("calc.tiersTitle")}{" "}
                          <span className="font-normal">{t("calc.tiersHint")}</span>
                        </h3>
                        <div className="mt-2 space-y-2.5">
                          {activeCustom?.tiers.length ? null : (
                            <p className="text-xs text-muted-foreground">{t("calc.noTiersYet")}</p>
                          )}
                          {activeCustom?.tiers.map((tier, index) => (
                            <div
                              key={index}
                              className="grid gap-2.5 rounded-xl border border-border/70 p-2.5 sm:grid-cols-2"
                            >
                              <Field label={t("calc.minContextK")} htmlFor={"tier-" + index + "-min"}>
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
                              <Field label={t("calc.inputPerM")} htmlFor={"tier-" + index + "-input"}>
                                <Input
                                  id={"tier-" + index + "-input"}
                                  type="number"
                                  min="0"
                                  step="0.0001"
                                  value={editableNumber(tier.input)}
                                  onChange={(event) =>
                                    updateTier(index, { input: numberOrNull(event.target.value) })
                                  }
                                />
                              </Field>
                              <Field label={t("calc.outputPerM")} htmlFor={"tier-" + index + "-output"}>
                                <Input
                                  id={"tier-" + index + "-output"}
                                  type="number"
                                  min="0"
                                  step="0.0001"
                                  value={editableNumber(tier.output)}
                                  onChange={(event) =>
                                    updateTier(index, { output: numberOrNull(event.target.value) })
                                  }
                                />
                              </Field>
                              <Field label={t("calc.cacheRead")} htmlFor={"tier-" + index + "-cache-read"}>
                                <Input
                                  id={"tier-" + index + "-cache-read"}
                                  type="number"
                                  min="0"
                                  step="0.0001"
                                  value={editableNumber(tier.cacheRead)}
                                  onChange={(event) =>
                                    updateTier(index, { cacheRead: numberOrNull(event.target.value) })
                                  }
                                />
                              </Field>
                              <Field label={t("calc.cacheWrite")} htmlFor={"tier-" + index + "-cache-write"}>
                                <Input
                                  id={"tier-" + index + "-cache-write"}
                                  type="number"
                                  min="0"
                                  step="0.0001"
                                  value={editableNumber(tier.cacheWrite)}
                                  onChange={(event) =>
                                    updateTier(index, { cacheWrite: numberOrNull(event.target.value) })
                                  }
                                />
                              </Field>
                              <div className="flex items-end sm:col-span-2">
                                <Button type="button" size="sm" variant="ghost" onClick={() => removeTier(index)}>
                                  <Trash2Icon aria-hidden="true" />
                                  {t("calc.removeTier")}
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={addTier}>
                            <PlusIcon aria-hidden="true" />
                            {t("calc.addTier")}
                          </Button>
                          <Button type="button" size="sm" variant="ghost" onClick={deleteActiveCustom}>
                            <Trash2Icon aria-hidden="true" />
                            {t("calc.deleteCustom")}
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ) : null}

                <Card className="border-border/60 bg-card/75 shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{t("calc.customModels")}</CardTitle>
                    <CardDescription className="text-xs">{t("calc.customModelsDesc")}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      <Button type="button" size="sm" onClick={createCustom}>
                        <PlusIcon aria-hidden="true" />
                        {t("calc.newCustom")}
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                        <UploadIcon aria-hidden="true" />
                        {t("calc.importJson")}
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={exportCustomSet}>
                        <DownloadIcon aria-hidden="true" />
                        {t("calc.exportSet")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={exportActiveModel}
                        disabled={!activeCustom}
                      >
                        <DownloadIcon aria-hidden="true" />
                        {t("calc.exportModel")}
                      </Button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,application/json"
                        aria-label={t("calc.importFileAria")}
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          event.target.value = "";
                          void handleFile(file);
                        }}
                      />
                    </div>

                    <details className="rounded-xl border border-border/60 bg-background/30 p-3">
                      <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                        {t("calc.pasteSummary")}
                      </summary>
                      <div className="mt-3 space-y-2">
                        <Textarea
                          aria-label={t("calc.pasteSummary")}
                          placeholder='{"models":[...]} or a single model object'
                          value={importText}
                          onChange={(event) => setImportText(event.target.value)}
                          rows={5}
                        />
                        <Button type="button" size="sm" variant="outline" onClick={() => applyImport(importText)}>
                          {t("calc.importPasted")}
                        </Button>
                      </div>
                    </details>

                    {importedRows.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{t("calc.importedCatalog", { count: importedRows.length })}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setImportedEntries([]);
                            setImportedRows([]);
                          }}
                        >
                          {t("calc.clearImported")}
                        </Button>
                      </div>
                    ) : null}

                    {customModels.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{t("calc.noCustom")}</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {customModels.map((model) => {
                          const active = isCustomKey && activeCustom?.key === model.key;
                          return (
                            <li key={model.key} className="flex flex-wrap items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant={active ? "default" : "outline"}
                                className="h-auto min-h-7 min-w-0 max-w-full justify-start gap-1.5 rounded-lg px-2 py-1"
                                onClick={() => selectStoredCustom(model)}
                              >
                                <ModelIdentity
                                  model={model}
                                  size={16}
                                  className="min-w-0"
                                  nameClassName="text-xs"
                                />
                                <span className="font-mono text-[0.6rem] opacity-70">
                                  {model.provider}/{model.id}
                                </span>
                              </Button>
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label={t("calc.removeAria", { name: model.displayName })}
                                title={t("calc.removeAria", { name: model.displayName })}
                                onClick={() => removeStoredCustom(model)}
                              >
                                <Trash2Icon aria-hidden="true" />
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {activeCustom && !storedCustom ? (
                      <Button type="button" size="sm" variant="outline" onClick={saveAsCustom}>
                        <SaveIcon aria-hidden="true" />
                        {t("calc.saveThis")}
                      </Button>
                    ) : null}

                    {share ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="share-url" className="text-xs">{t("calc.shareUrl")}</Label>
                        <Input
                          id="share-url"
                          aria-label={t("calc.shareUrl")}
                          readOnly
                          value={share.url}
                          onFocus={(event) => event.target.select()}
                          className="font-mono text-xs"
                        />
                        <p
                          className={
                            share.withinBudget
                              ? "text-[0.65rem] text-muted-foreground"
                              : "text-[0.65rem] text-destructive"
                          }
                        >
                          {t("calc.urlLength", { length: share.length, max: MAX_SHARE_URL_LENGTH })}
                        </p>
                        {share.withinBudget ? null : (
                          <p className="text-xs text-destructive">{share.error}</p>
                        )}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </ScrollArea>
            </aside>
          </>
        ) : null}

        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          {activeModel && result ? (
            <>
              <div
                className="flex h-11 shrink-0 items-center gap-1 border-b border-border/60 bg-background/40 px-3 py-1 lg:hidden"
                role="tablist"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === "results"}
                  onClick={() => setMobileTab("results")}
                  className={
                    "h-9 flex-1 rounded-lg px-3 text-xs font-medium transition-colors " +
                    (mobileTab === "results" ? "bg-brand-muted text-foreground" : "text-muted-foreground")
                  }
                >
                  {t("calc.results")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === "inputs"}
                  onClick={() => setMobileTab("inputs")}
                  className={
                    "h-9 flex-1 rounded-lg px-3 text-xs font-medium transition-colors " +
                    (mobileTab === "inputs" ? "bg-brand-muted text-foreground" : "text-muted-foreground")
                  }
                >
                  {t("calc.inputs")}
                </button>
              </div>

              <div
                data-testid="calculator-assumptions"
                className={
                  "min-h-0 border-b border-border/60 bg-card/30 " +
                  (mobileTab === "inputs"
                    ? "flex-1 overflow-y-auto overscroll-contain pb-3 lg:block lg:flex-none lg:overflow-visible lg:pb-0"
                    : "hidden shrink-0 lg:block")
                }
              >
                <div className="mx-auto max-w-[1500px] px-3 py-2.5 sm:px-4 sm:py-2">
                  <div className="grid grid-cols-2 gap-x-2.5 gap-y-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-x-2 sm:gap-y-2">
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5">
                      <Label
                        htmlFor="context-k"
                        className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                      >
                        {t("calc.contextK")}
                      </Label>
                      <Input
                        id="context-k"
                        type="number"
                        min="0"
                        step="1"
                        value={contextK}
                        onChange={(event) => setContextK(event.target.value)}
                        className="price-figure h-9 w-full min-w-0 px-2 sm:h-8 sm:w-16 sm:shrink-0"
                      />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5">
                      <Label
                        htmlFor="hit-rate"
                        className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                      >
                        {t("calc.hitRate")}
                      </Label>
                      <Input
                        id="hit-rate"
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={hitRatePct}
                        onChange={(event) => setHitRatePct(event.target.value)}
                        className="price-figure h-9 w-full min-w-0 px-2 sm:h-8 sm:w-16 sm:shrink-0"
                      />
                    </div>
                    <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-auto sm:flex-row sm:items-center sm:gap-1.5">
                      <Label
                        htmlFor="out-per-turn"
                        className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                      >
                        {t("calc.outPerStep")}
                      </Label>
                      <div className="flex min-w-0 items-center gap-1.5 sm:gap-1.5">
                        <div
                          role="group"
                          aria-label={t("calc.outputUnitLabel")}
                          className="inline-flex shrink-0 rounded-lg border border-border bg-muted/35 p-0.5"
                        >
                          <button
                            type="button"
                            aria-pressed={outUnit === "k"}
                            onClick={() => setOutUnit("k")}
                            className={
                              "h-8 rounded-md px-2 text-[0.68rem] font-medium transition-colors sm:h-6 sm:px-1.5 sm:text-[0.65rem] " +
                              (outUnit === "k"
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground")
                            }
                          >
                            {t("calc.unitPerStep")}
                          </button>
                          <button
                            type="button"
                            aria-pressed={outUnit === "steps"}
                            onClick={() => setOutUnit("steps")}
                            className={
                              "h-8 rounded-md px-2 text-[0.68rem] font-medium transition-colors sm:h-6 sm:px-1.5 sm:text-[0.65rem] " +
                              (outUnit === "steps"
                                ? "bg-card text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground")
                            }
                          >
                            {t("calc.unitStepsPerM")}
                          </button>
                        </div>
                        <Input
                          id="out-per-turn"
                          type="number"
                          min="0"
                          step={outUnit === "steps" ? "1" : "0.5"}
                          value={
                            outUnit === "steps"
                              ? (() => {
                                  const k = numberValue(outPerTurnK, 0);
                                  return k > 0 ? String(Number((1000 / k).toPrecision(6))) : "0";
                                })()
                              : outPerTurnK
                          }
                          onChange={(event) => {
                            const raw = event.target.value;
                            if (outUnit === "steps") {
                              const steps = Number(raw);
                              setOutPerTurnK(Number.isFinite(steps) && steps > 0 ? String(1000 / steps) : "0");
                            } else {
                              setOutPerTurnK(raw);
                            }
                          }}
                          className="price-figure h-9 min-w-0 flex-1 px-2 sm:h-8 sm:w-16 sm:flex-none sm:shrink-0"
                        />
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5">
                      <Label
                        htmlFor="start-context"
                        className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                      >
                        {t("calc.startContext")}
                      </Label>
                      <Input
                        id="start-context"
                        type="number"
                        min="0"
                        step="1"
                        placeholder={t("calc.auto")}
                        value={startContextK}
                        onChange={(event) => setStartContextK(event.target.value)}
                        className="price-figure h-9 w-full min-w-0 px-2 sm:h-8 sm:w-16 sm:shrink-0"
                      />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5">
                      <Label
                        htmlFor="run-steps"
                        className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                      >
                        {t("calc.stepsLabel")}
                      </Label>
                      <Input
                        id="run-steps"
                        type="number"
                        min="0"
                        step="1"
                        placeholder={t("calc.auto")}
                        value={steps}
                        onChange={(event) => setSteps(event.target.value)}
                        className="price-figure h-9 w-full min-w-0 px-2 sm:h-8 sm:w-16 sm:shrink-0"
                      />
                    </div>
                    <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-auto sm:flex-row sm:items-center sm:gap-1.5">
                      <span className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]">
                        {t("calc.metricLabel")}
                      </span>
                      <div
                        role="group"
                        aria-label={t("calc.metricLabel")}
                        className="grid w-full grid-cols-2 rounded-lg border border-border bg-muted/35 p-0.5 sm:inline-flex sm:w-auto"
                      >
                        <button
                          type="button"
                          aria-pressed={metric === "step"}
                          onClick={() => setMetric("step")}
                          className={
                            "h-8 flex-1 rounded-md px-2 text-[0.68rem] font-medium transition-colors sm:h-6 sm:flex-none sm:px-1.5 sm:text-[0.65rem] " +
                            (metric === "step"
                              ? "bg-card text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground")
                          }
                        >
                          {t("calc.metricStep")}
                        </button>
                        <button
                          type="button"
                          aria-pressed={metric === "session"}
                          onClick={() => setMetric("session")}
                          className={
                            "h-8 flex-1 rounded-md px-2 text-[0.68rem] font-medium transition-colors sm:h-6 sm:flex-none sm:px-1.5 sm:text-[0.65rem] " +
                            (metric === "session"
                              ? "bg-card text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground")
                          }
                        >
                          {t("calc.metricSession")}
                        </button>
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5">
                      <Label
                        htmlFor="currency"
                        className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                      >
                        {t("calc.displayCurrency")}
                      </Label>
                      <Select
                        items={currencyOptions}
                        value={displayCurrency}
                        onValueChange={(value) => {
                          const next = value || "USD";
                          if (activeModel) {
                            const nextPair = fxPairFor(activeModel.currency || "USD", next);
                            if (nextPair.from !== fxPair.from || nextPair.to !== fxPair.to) {
                              setCustomFx("");
                            }
                          }
                          setDisplayCurrency(next);
                        }}
                      >
                        <SelectTrigger
                          id="currency"
                          aria-label={t("calc.displayCurrency")}
                          className="h-9 w-full sm:h-8 sm:w-[5.5rem]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {currencyOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5">
                      <Label
                        htmlFor="pricing-mode"
                        className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                      >
                        {t("calc.pricingMode")}
                      </Label>
                      <Select
                        items={modeOptions}
                        value={mode}
                        onValueChange={(value) => setMode((value || "auto") as PricingMode)}
                      >
                        <SelectTrigger
                          id="pricing-mode"
                          aria-label={t("calc.pricingMode")}
                          className="h-9 w-full sm:h-8 sm:w-24"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {modeOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {activeModel ? (
                      <FxRateInput
                        sourceCurrency={activeModel.currency}
                        displayCurrency={displayCurrency}
                        rates={fxRates}
                        onRatesChange={(nextRates) => {
                          const nextRate = rateBetween(fxPair.from, fxPair.to, nextRates);
                          setCustomFx(
                            Math.abs(nextRate - fxSnapshotRate) > 1e-9
                              ? String(Number(nextRate.toPrecision(10)))
                              : "",
                          );
                        }}
                        className="col-span-2 sm:col-auto"
                      />
                    ) : null}
                    {timeTierOptions.length > 0 ? (
                      <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-auto sm:flex-row sm:items-center sm:gap-1.5">
                        <Label
                          htmlFor="time-tier"
                          className="whitespace-nowrap text-[0.65rem] text-muted-foreground sm:text-[0.7rem]"
                        >
                          {t("calc.timeOfDay")}
                        </Label>
                        <Select
                          items={timeTierOptions}
                          value={timeTierId}
                          onValueChange={(value) => setTimeTierId(value || defaultTimeTierId(activeModel))}
                        >
                          <SelectTrigger
                            id="time-tier"
                            aria-label={t("calc.timeOfDay")}
                            className="h-9 w-full sm:h-8 sm:w-40"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {timeTierOptions.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : null}
                  </div>
                  <p className="mt-2 text-[0.65rem] leading-relaxed text-muted-foreground sm:mt-1.5 sm:text-[0.62rem]">
                    {t("calc.ratesNote", { date: RATES_DATE, source: "exchangerate-api.com" })}
                  </p>
                </div>
              </div>

              <div className={"min-h-0 flex-1 " + (mobileTab === "results" ? "block" : "hidden lg:block")}>
                <ScrollArea className="h-full" contentClassName="mx-auto max-w-[1500px] space-y-3 p-4">
                  {warnings.length > 0 ? (
                    <details className="group rounded-xl border border-border/60 bg-muted/25 text-xs leading-relaxed text-muted-foreground">
                      <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
                        <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span className="line-clamp-1 min-w-0 flex-1 text-foreground/75 group-open:line-clamp-none">
                          {warnings[0]}
                        </span>
                        <ChevronDownIcon
                          className="mt-0.5 size-3.5 shrink-0 transition-transform group-open:rotate-180"
                          aria-hidden="true"
                        />
                      </summary>
                      {warnings.length > 1 ? (
                        <div className="space-y-1 border-t border-border/50 px-3 py-2 ps-8">
                          {warnings.slice(1).map((warning) => (
                            <p key={warning}>{warning}</p>
                          ))}
                        </div>
                      ) : null}
                    </details>
                  ) : null}

                  <div className="grid gap-3 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
                    <Card className="flex min-w-0 flex-col border-border/60 bg-card/60 shadow-none">
                      <CardHeader className="pb-1">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <CardTitle className="text-sm">{t("calc.costCurve")}</CardTitle>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 max-w-full rounded-lg px-2 text-xs font-normal"
                              onClick={() => setLibraryOpen(true)}
                              title={t("calc.model")}
                              aria-label={t("calc.model") + ": " + activeModel.displayName}
                            >
                              <ModelIdentity
                                model={activeModel}
                                size={20}
                                className="min-w-0"
                                nameClassName="text-xs font-normal"
                              />
                              <ChevronDownIcon
                                className="size-3.5 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                            </Button>
                          </div>
                          <CardDescription className="text-xs">
                            {metric === "session" ? t("calc.sessionCurveDesc") : t("calc.curveDesc")}
                          </CardDescription>
                        </div>
                      </CardHeader>
                      <CardContent className="min-w-0 flex-1 space-y-2 pt-1">
                        <CostCurve
                          model={activeModel}
                          options={options}
                          metric={metric}
                          currentContextK={result.contextK}
                          currentCost={activeTotal}
                          series={curveSeries.map((series) => ({ ...series, metric }))}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border/50 pt-2 text-[0.65rem] text-muted-foreground">
                          <span>
                            {t("calc.context")}: {formatTokens(result.contextK * 1000)} {t("model.tokensUnit")}
                          </span>
                          <span className="min-w-0 truncate" title={appliedTierLabel(result, t)}>
                            {t("calc.appliedTier")}: {appliedTierLabel(result, t)}
                          </span>
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="min-w-0 border-border/60 bg-card/60 shadow-none">
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <CardTitle className="text-sm">{t("calc.effectivePrices")}</CardTitle>
                              <Badge
                                variant="outline"
                                className="shrink-0 text-[0.6rem] uppercase tracking-wide"
                              >
                                {activeModel.kind}
                              </Badge>
                            </div>
                            <ModelIdentity
                              model={activeModel}
                              size={24}
                              className="mt-1.5 min-w-0"
                              nameClassName="text-sm font-semibold"
                            />
                            <CardDescription className="mt-1 text-xs">
                              {t("calc.effectivePricesDesc")}
                            </CardDescription>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <div className="flex flex-wrap items-end justify-between gap-2 rounded-xl border border-border/60 bg-background/40 px-3 py-2">
                          <div className="min-w-0">
                            <p className="text-[0.65rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                              {metric === "session" ? t("calc.sessionTotal") : t("calc.totalPerTurn")}
                            </p>
                            <p className="price-figure mt-0.5 text-2xl font-semibold leading-tight tracking-tight">
                              {formatCurrency(activeTotal, result.displayCurrency)}
                            </p>
                            {metric === "session" && session ? (
                              <div className="mt-0.5 space-y-0.5 text-[0.65rem] text-muted-foreground">
                                <p>
                                  {t("calc.sessionSteps", {
                                    steps: String(Number(session.steps.toFixed(1))),
                                  })}
                                </p>
                                <p>
                                  {t("calc.sessionSpan", {
                                    start: formatTokens(session.startContextK * 1000),
                                    end: formatTokens(session.endContextK * 1000),
                                    avg: formatTokens(session.averageContextK * 1000),
                                  })}
                                </p>
                              </div>
                            ) : null}
                          </div>
                          <p
                            className="max-w-[55%] truncate pb-0.5 text-end text-[0.65rem] text-muted-foreground"
                            title={appliedTierLabel(result, t)}
                          >
                            {appliedTierLabel(result, t)}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          {[
                            [t("calc.inputCost"), formatCurrency(activeInputCost, result.displayCurrency)],
                            [t("calc.outputCost"), formatCurrency(activeOutputCost, result.displayCurrency)],
                            [t("calc.cacheHit"), formatCurrency(result.money.hit, result.displayCurrency)],
                            [t("calc.inputMiss"), formatCurrency(result.money.miss, result.displayCurrency)],
                            [t("calc.output"), formatCurrency(result.money.out, result.displayCurrency)],
                            [t("calc.per1mEquivalent"), formatCurrency(result.metrics.per1mEquivalent, result.displayCurrency)],
                            [t("calc.effectiveHitRate"), percent(result.metrics.hitRate * 100)],
                            [
                              t("calc.maxContextFact"),
                              activeModel.maxContextTokens
                                ? formatTokens(activeModel.maxContextTokens) + " " + t("model.tokensUnit")
                                : "—",
                            ],
                          ].map(([label, value]) => (
                            <div
                              key={label}
                              className="min-w-0 rounded-lg border border-border/60 bg-background/35 px-2.5 py-1.5"
                            >
                              <p className="truncate text-[0.62rem] text-muted-foreground">{label}</p>
                              <p className="price-figure mt-0.5 truncate text-xs font-medium" title={value}>
                                {value}
                              </p>
                            </div>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  <Card className="border-border/60 bg-card/60 shadow-none">
                    <CardContent className="p-3 sm:p-4">
                      <ModelComparison
                        activeModel={activeModel}
                        peers={peerModels}
                        loading={peerModelsState.status === "loading" && peerKeys.length > 0}
                        options={options}
                        metric={metric}
                        suggestions={compareSuggestions}
                        onAdd={addCompare}
                        onRemove={removeCompare}
                        onPromote={promoteModel}
                        onFocusAdd={() => {
                          compareInputRef.current?.focus();
                          setCompareOpen(true);
                        }}
                        addControl={
                          <ModelCompareCombobox
                            items={compareMatches}
                            query={compareQuery}
                            onQueryChange={setCompareQuery}
                            open={compareOpen}
                            onOpenChange={setCompareOpen}
                            onSelect={(model) => {
                              addCompare(keyOf(model));
                              setCompareOpen(false);
                            }}
                            onSearchRequested={() => setPickerRequested(true)}
                            loading={indexState.status === "loading" && compareMatches.length === 0}
                            error={indexState.status === "error" ? indexState.error : null}
                            onRetry={indexState.retry}
                            inputRef={compareInputRef}
                          />
                        }
                      />
                    </CardContent>
                  </Card>

                  <Card className="border-border/60 bg-card/60 shadow-none">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{t("calc.tierBoundaries")}</CardTitle>
                      <CardDescription className="text-xs">{t("calc.tierBoundariesDesc")}</CardDescription>
                    </CardHeader>
                    <CardContent className="min-w-0">
                      <Table>
                        <TableCaption>{t("calc.tierBoundariesCaption")}</TableCaption>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t("calc.boundary")}</TableHead>
                            <TableHead className="text-end">{t("calc.context")}</TableHead>
                            <TableHead className="text-end">{t("calc.inputPerM")}</TableHead>
                            <TableHead className="text-end">{t("calc.outputPerM")}</TableHead>
                            <TableHead className="text-end">{t("calc.cacheHitPerM")}</TableHead>
                            <TableHead className="text-end">{t("calc.total")}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {rows.map((row) => (
                            <TableRow key={row.label + row.contextK}>
                              <TableCell>{boundaryLabel(row.label, t)}</TableCell>
                              <TableCell className="text-end">
                                {formatTokens(row.contextK * 1000)} {t("model.tokensUnit")}
                              </TableCell>
                              <TableCell className="price-figure text-end">
                                {formatCurrency(row.prices.miss, row.displayCurrency)}
                              </TableCell>
                              <TableCell className="price-figure text-end">
                                {formatCurrency(row.prices.out, row.displayCurrency)}
                              </TableCell>
                              <TableCell className="price-figure text-end">
                                {formatCurrency(row.prices.hit, row.displayCurrency)}
                              </TableCell>
                              <TableCell className="price-figure text-end font-medium">
                                {formatCurrency(row.metrics.totalCost, row.displayCurrency)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                </ScrollArea>
              </div>
            </>
          ) : (
            <div className="min-h-0 flex-1">
              <ScrollArea className="h-full" contentClassName="mx-auto max-w-[1500px] space-y-4 p-4">
                {modelState.status === "loading" && !isCustomKey ? (
                  <LoadingPanel label={t("calc.loadingModel")} rows={2} />
                ) : null}
                {modelState.status === "error" && !isCustomKey ? (
                  <ErrorPanel
                    title={t("calc.modelLoadError")}
                    error={modelState.error ?? new Error("Unknown error")}
                    onRetry={modelState.retry}
                  />
                ) : null}
                {modelState.status === "success" && !isCustomKey && modelKey && !modelState.data ? (
                  <EmptyPanel
                    title={t("model.notFound")}
                    action={
                      <Link className={buttonVariants({ variant: "outline" })} to="/models/">
                        {t("common.browseModels")}
                      </Link>
                    }
                  >
                    {t("calc.noCatalogEntry", { key: modelKey })}
                  </EmptyPanel>
                ) : null}
                {isCustomKey && !activeCustom ? (
                  <EmptyPanel
                    title={t("calc.customNotFound")}
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button type="button" onClick={createCustom}>
                          {t("calc.newCustom")}
                        </Button>
                        <Link className={buttonVariants({ variant: "outline" })} to="/models/">
                          {t("common.browseModels")}
                        </Link>
                      </div>
                    }
                  >
                    {t("calc.customNotFoundBody", { id: customId || t("calc.thisLink") })}
                  </EmptyPanel>
                ) : null}
                {!libraryOpen && !activeModel && !isCustomKey && !modelKey ? (
                  <EmptyPanel
                    title={t("calc.chooseModel")}
                    action={
                      <Button type="button" onClick={() => setLibraryOpen(true)}>
                        <LayersIcon aria-hidden="true" />
                        {t("calc.library")}
                      </Button>
                    }
                  >
                    {t("calc.modelDesc")}
                  </EmptyPanel>
                ) : null}
              </ScrollArea>
            </div>
          )}
        </section>
      </div>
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
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function ReadOnlyFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 px-3 py-2">
      <p className="text-[0.65rem] text-muted-foreground">{label}</p>
      <p className="price-figure mt-0.5 text-xs font-medium">{value}</p>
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
