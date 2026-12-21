// Price calculator route.
//
// Formula source: Owner attachment `models-price-chart.html`
// (https://github.com/user-attachments/files/36452195/models-price-chart.html).
// The exact turn-cost arithmetic lives in lib/pricing.mjs; this view only
// supplies model prices, currencies, tiers and the shared context/hit/output
// inputs.

import { loadSearchIndex, loadModel } from '../lib/data.mjs';
import { searchModels } from '../lib/search.mjs';
import {
  calcModelCost,
  calcSessionCost,
  tierBoundaryRows,
  sampleCostCurve,
  sampleSessionCurve,
  normalizeModelConfig,
  formatTokens,
  currencySymbol,
  clampMultiplier,
  DISPLAY_CURRENCIES,
  FX_RATES,
  fxPairFor,
  overrideRate,
  rateBetween,
  RATES_DATE,
  RATES_SOURCE,
} from '../lib/pricing.mjs';
import {
  loadCustomModels,
  saveCustomModels,
  newCustomModel,
  upsertCustomModel,
  removeCustomModel,
  importCustomModels,
  customSetToExport,
  customModelToExport,
} from '../lib/store.mjs';
import { calculatorPath, modelPath } from '../lib/routes.mjs';
import {
  escapeHtml,
  formatCurrency,
  formatMoney,
  formatCount,
  formatTokens as fmtTokens,
  currencyLabel,
} from '../lib/format.mjs';

const DEFAULT_CATALOG = { provider: 'deepseek', id: 'deepseek-flash' };
const PAGE_SIZE = 20;

function numberOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function numberOr(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function thresholdKValue(model) {
  const value = model.multiplier.thresholdTokens / 1000;
  // Keep the fractional K boundary; strip binary-float noise without moving it.
  return String(Number(value.toPrecision(15)));
}

function maxContextK(model) {
  return model?.maxContextTokens ? model.maxContextTokens / 1000 : null;
}

function defaultContextK(model) {
  const max = maxContextK(model);
  if (!max || max <= 0) return 200;
  return Math.min(200, max);
}

function defaultMode(model) {
  if (model?.tiers?.length) return 'tiers';
  if (model?.multiplier?.enabled) return 'multiplier';
  return 'base';
}

function modeOptions(model) {
  const options = [];
  if (model?.tiers?.length) options.push(['tiers', 'Catalog-style tiers (context ≥ threshold)']);
  if (model?.multiplier?.enabled) options.push(['multiplier', 'Long-context multiplier (context > threshold)']);
  options.push(['base', 'Baseline only']);
  return options;
}

function modeLabel(mode) {
  if (mode === 'tiers') return 'Catalog tiers';
  if (mode === 'multiplier') return 'Long-context multiplier';
  return 'Baseline';
}

function formatPairRate(value) {
  return String(Number(Number(value).toPrecision(10)));
}

function defaultHitRatePct(model) {
  return typeof model?.avgCacheHitRatePct === 'number' && Number.isFinite(model.avgCacheHitRatePct)
    ? Math.max(0, Math.min(100, model.avgCacheHitRatePct))
    : 98;
}

function hitRateForModel(model, state) {
  const override = state.hitOverrides.get(model.key);
  if (override !== undefined) return Math.max(0, Math.min(100, override));
  return defaultHitRatePct(model);
}

function resolvedTimeTierId(model, shared) {
  const tiers = model?.timeTiers || [];
  if (!tiers.length) return undefined;
  return tiers.some((tier) => tier.id === shared.timeTierId)
    ? shared.timeTierId
    : (tiers.find((tier) => tier.default) || tiers[0]).id;
}

function sharedPair(model, shared) {
  return fxPairFor(model?.currency || 'USD', shared.displayCurrency);
}

function sharedRates(model, shared) {
  const pair = sharedPair(model, shared);
  return shared.customFx > 0
    ? overrideRate(FX_RATES, pair.from, pair.to, shared.customFx)
    : FX_RATES;
}

function encodeCfg(model) {
  const bytes = new TextEncoder().encode(JSON.stringify(customModelToExport(model)));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeCfg(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function selectedKey(activeType, model) {
  if (!model) return '';
  return activeType === 'catalog' ? model.provider + '/' + model.id : 'custom:' + model.id;
}

function importedIdentity(raw) {
  const id = String(raw?.id ?? raw?.model ?? raw?.name ?? '').trim();
  const provider = String(raw?.provider ?? raw?.providerId ?? 'imported').trim() || 'imported';
  const displayName = String(raw?.displayName ?? raw?.name ?? id).trim() || id;
  return { id, provider, displayName };
}

function importedRow(raw) {
  const { id, provider, displayName } = importedIdentity(raw);
  if (!id) return null;
  const pricing = raw.pricing && raw.pricing.baseline && typeof raw.pricing.baseline === 'object'
    ? {
        input: raw.pricing.baseline.input ?? null,
        output: raw.pricing.baseline.output ?? null,
        cacheRead: raw.pricing.baseline.cacheRead ?? null,
        cacheWrite: raw.pricing.baseline.cacheWrite ?? null,
        tierCount: Array.isArray(raw.pricing.tiers) ? raw.pricing.tiers.length : 0,
      }
    : null;
  return {
    provider,
    id,
    displayName,
    kind: String(raw.kind ?? 'llm'),
    family: raw.family ?? null,
    contextWindow: raw.capabilities?.contextWindow ?? raw.contextWindow ?? null,
    releaseDate: raw.capabilities?.releaseDate ?? null,
    pricing,
  };
}

function warningMessages(result, model) {
  const messages = [];
  for (const warning of result.warnings || []) {
    if (warning === 'input-missing') messages.push('Input price is missing; treated as 0.');
    else if (warning === 'output-missing') messages.push('Output price is missing; treated as 0.');
    else if (warning === 'cache-missing') messages.push('Cache-read price is missing; cache hits are priced as uncached input.');
  }
  const max = maxContextK(model);
  if (max !== null && result.contextK > max) {
    messages.push('Context exceeds this model\'s maximum (' + fmtTokens(max * 1000) + ' tokens); the result is an extrapolation.');
  }
  if (model.input === null && model.output === null) {
    messages.push('This model has no usable baseline price. Enter custom prices or clone it as a custom model.');
  }
  return messages;
}

function appliedTierLabel(result) {
  const tier = result.prices.appliedTier;
  const timeTier = result.prices.appliedTimeTier;
  const timeLabel = timeTier
    ? timeTier.id + (timeTier.multiplier && timeTier.multiplier !== 1 ? ' ×' + timeTier.multiplier : '')
    : '';
  if (!tier) return timeLabel || 'Baseline';
  let base;
  if (tier.kind === 'catalog-tier') base = '≥ ' + formatTokens(tier.minContextTokens) + ' tokens tier';
  else if (tier.kind === 'multiplier') {
    base = '> ' + formatTokens(tier.minContextTokens) + ' tokens · ×' + tier.inputMultiplier + ' input / ×' + tier.outputMultiplier + ' output';
  } else base = 'Baseline';
  return timeLabel ? timeLabel + ' · ' + base : base;
}

function chartSvg(result, model, shared, activeTotal, calcOptions, displayContextK) {
  const maxK = maxContextK(model);
  if (!maxK || maxK <= 0) return '<p class="muted">No maximum context is published, so no curve is drawn.</p>';
  const isSession = shared.metric === 'session';
  const curveOptions = {
    hitRatePct: result.hitRatePct,
    outPerTurnK: result.outPerTurnK,
    displayCurrency: result.displayCurrency,
    mode: result.mode,
    rates: calcOptions?.rates,
    timeTierId: calcOptions?.timeTierId,
    startContextK: calcOptions?.startContextK,
  };
  const points = isSession
    ? sampleSessionCurve(model, curveOptions, 64)
    : sampleCostCurve(model, curveOptions, 96);
  if (points.length === 0) return '';
  const width = 680;
  const height = 260;
  const pad = { left: 72, right: 18, top: 18, bottom: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxY = Math.max(1e-12, ...points.map((point) => point.y), activeTotal) * 1.12;
  const x = (value) => pad.left + (value / maxK) * plotW;
  const y = (value) => pad.top + plotH - (value / maxY) * plotH;
  const path = points.map((point, index) => (index === 0 ? 'M' : 'L') + x(point.x).toFixed(2) + ',' + y(point.y).toFixed(2)).join(' ');
  const grid = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
    const value = maxY * fraction;
    const py = y(value);
    return `<line class="chart-grid" x1="${pad.left}" y1="${py.toFixed(2)}" x2="${width - pad.right}" y2="${py.toFixed(2)}"></line>` +
      `<text class="chart-label" x="${pad.left - 10}" y="${(py + 4).toFixed(2)}" text-anchor="end">${escapeHtml(formatMoney(value))}</text>`;
  }).join('');
  const xLabels = [0, 0.5, 1].map((fraction) => {
    const value = maxK * fraction;
    return `<text class="chart-label" x="${x(value).toFixed(2)}" y="${height - 16}" text-anchor="middle">${escapeHtml(formatTokens(value * 1000))}</text>`;
  }).join('');
  const thresholdLines = [];
  const thresholds = [];
  for (const tier of model.tiers || []) thresholds.push(tier.minContextTokens / 1000);
  if (model.multiplier?.enabled) thresholds.push(model.multiplier.thresholdTokens / 1000);
  for (const threshold of Array.from(new Set(thresholds))) {
    if (threshold <= 0 || threshold > maxK) continue;
    const px = x(threshold);
    thresholdLines.push(`<line class="chart-threshold" x1="${px.toFixed(2)}" y1="${pad.top}" x2="${px.toFixed(2)}" y2="${pad.top + plotH}"></line>`);
  }
  const currentX = Math.max(0, Math.min(maxK, displayContextK ?? result.contextK));
  const currentY = activeTotal;
  const metricLabel = isSession ? 'Cumulative session cost' : 'Single-step cost';
  return `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(metricLabel)} curve from 0 to ${escapeHtml(formatTokens(maxK * 1000))} context tokens">
    ${grid}
    ${thresholdLines.join('')}
    <path class="chart-line" d="${path}"></path>
    <circle class="chart-point" cx="${x(currentX).toFixed(2)}" cy="${y(currentY).toFixed(2)}" r="5"></circle>
    ${xLabels}
    <text class="chart-label" x="${pad.left}" y="${pad.top - 4}" text-anchor="start">${escapeHtml(currencySymbol(result.displayCurrency))} ${isSession ? 'cumulative' : 'per turn'}</text>
    <text class="chart-label" x="${width / 2}" y="${height - 2}" text-anchor="middle">context tokens</text>
  </svg>`;
}

function tierTable(rows) {
  return `<div class="table-wrap"><table class="price-table tier-table">
    <thead><tr><th>Boundary</th><th>Context</th><th>Input / 1M</th><th>Output / 1M</th><th>Cache hit / 1M</th><th>Total</th></tr></thead>
    <tbody>
      ${rows.map((row) => `<tr>
        <td>${escapeHtml(row.label)}</td>
        <td class="num">${escapeHtml(formatTokens(row.contextK * 1000))} tokens</td>
        <td class="num">${escapeHtml(formatCurrency(row.prices.miss, row.displayCurrency))}</td>
        <td class="num">${escapeHtml(formatCurrency(row.prices.out, row.displayCurrency))}</td>
        <td class="num">${escapeHtml(formatCurrency(row.prices.hit, row.displayCurrency))}</td>
        <td class="num strong">${escapeHtml(formatCurrency(row.metrics.totalCost, row.displayCurrency))}</td>
      </tr>`).join('')}
    </tbody>
  </table></div>`;
}

function warningHtml(messages) {
  if (!messages.length) return '';
  return `<ul class="warning-list" role="status">${messages.map((message) => `<li>${escapeHtml(message)}</li>`).join('')}</ul>`;
}

export async function renderCalculator({ root, route, meta, navigate, isCurrent }) {
  const params = route.params;
  const state = {
    meta,
    index: null,
    customModels: loadCustomModels(),
    active: null,
    activeType: 'catalog',
    activeKey: '',
    storedKey: null,
    shared: {
      contextK: 200,
      hitRatePct: 98,
      hitRateIsOverride: false,
      outPerTurnK: 4,
      displayCurrency: 'USD',
      metric: 'session',
    },
    hitOverrides: new Map(),
    mode: 'base',
    picker: { results: [], active: -1, visible: false },
    importedCatalog: [],
    importedRows: [],
    importedKeys: new Set(),
    message: null,
    messageKind: 'info',
    persistTimer: null,
    urlTimer: null,
    renderSerial: 0,
  };

  root.innerHTML = '<div class="loading-state" role="status"><span class="spinner" aria-hidden="true"></span><span>Loading catalog index…</span></div>';
  let index;
  try {
    index = await loadSearchIndex();
  } catch (error) {
    root.innerHTML = `<div class="error-state" role="alert"><h1>Calculator unavailable</h1><p>${escapeHtml(error.message)}</p></div>`;
    return;
  }
  if (!isCurrent()) return;
  state.index = index;

  const cfgParam = params.get('cfg');
  let cfgModel = null;
  if (cfgParam) {
    try {
      const parsed = decodeCfg(cfgParam);
      const normalized = normalizeModelConfig(parsed, { custom: true, sourceLabel: 'Shared config' });
      if (normalized.model) cfgModel = normalized.model;
    } catch {
      // Ignore a malformed shared config; the model param still works.
    }
  }

  const modelParam = params.get('model');
  let initial = null;
  let initialType = null;
  if (modelParam) {
    if (modelParam.startsWith('custom:')) {
      const id = modelParam.slice('custom:'.length);
      initial = cfgModel && cfgModel.id === id ? cfgModel : state.customModels.find((model) => model.id === id) || null;
      initialType = 'custom';
    } else {
      const slash = modelParam.indexOf('/');
      if (slash > 0) {
        try {
          initial = await loadCatalog(meta, modelParam.slice(0, slash), modelParam.slice(slash + 1), isCurrent);
          if (initial) initialType = 'catalog';
        } catch {
          initial = null;
        }
      }
    }
  }
  if (!isCurrent()) return;
  if (!initial && cfgModel) {
    initial = cfgModel;
    initialType = 'custom';
  }
  if (!initial && state.customModels.length > 0) {
    initial = state.customModels[0];
    initialType = 'custom';
  }
  if (!initial) {
    try {
      initial = await loadCatalog(meta, DEFAULT_CATALOG.provider, DEFAULT_CATALOG.id, isCurrent);
      if (initial) initialType = 'catalog';
    } catch {
      initial = newCustomModel({ displayName: 'Custom model' }, state.customModels);
      state.customModels = upsertCustomModel(state.customModels, initial);
      saveCustomModels(state.customModels);
      initialType = 'custom';
    }
  }
  if (!initial) {
    root.innerHTML = '<div class="error-state" role="alert"><h1>No model selected</h1><p>Search for a catalog model or create a custom one.</p></div>';
    return;
  }
  state.active = initial;
  state.activeType = initialType || 'catalog';
  state.activeKey = selectedKey(state.activeType, initial);
  state.storedKey = state.activeType === 'custom' && state.customModels.some((model) => model.key === initial.key)
    ? initial.key
    : null;
  state.mode = modeFromParams(params, initial);

  const requestedContext = params.has('ctx') ? numberOrNull(params.get('ctx')) : null;
  const requestedCurrency = params.get('cur');
  const requestedStart = params.has('start') ? numberOrNull(params.get('start')) : null;
  const requestedSteps = params.has('steps') ? numberOrNull(params.get('steps')) : null;
  const requestedFx = params.has('fx') ? numberOrNull(params.get('fx')) : null;
  const initialDefaultHit = defaultHitRatePct(initial);
  const requestedHit = params.has('hit')
    ? Math.max(0, Math.min(100, numberOr(params.get('hit'), initialDefaultHit)))
    : null;
  state.shared = {
    contextK: requestedContext ?? defaultContextK(initial),
    hitRatePct: requestedHit ?? initialDefaultHit,
    hitRateIsOverride: requestedHit !== null && Math.abs(requestedHit - initialDefaultHit) > 1e-9,
    outPerTurnK: Math.max(0, numberOr(params.get('out'), 4)),
    displayCurrency: DISPLAY_CURRENCIES.includes(requestedCurrency)
      ? requestedCurrency
      : DISPLAY_CURRENCIES.includes(initial.currency)
        ? initial.currency
        : 'USD',
    metric: params.get('metric') === 'step' ? 'step' : 'session',
    timeTierId: params.get('tt') || null,
    startContextK: requestedStart,
    steps: requestedSteps,
    customFx: requestedFx && requestedFx > 0 ? requestedFx : null,
  };
  if (requestedHit !== null) state.hitOverrides.set(initial.key, requestedHit);

  renderPage();
  if (!isCurrent()) return;
  bindPage();

  async function loadCatalog(metaInfo, provider, id, isCurrentFn) {
    const detail = await loadModel(provider, id);
    if (isCurrentFn && !isCurrentFn()) return null;
    if (!detail) return null;
    const normalized = normalizeModelConfig(detail, { custom: false, sourceLabel: 'Catalog · ' + provider });
    return normalized.model || null;
  }

  function modeFromParams(query, model) {
    const requested = query.get('mode');
    const allowed = modeOptions(model).map((entry) => entry[0]);
    return allowed.includes(requested) ? requested : defaultMode(model);
  }

  function renderPage() {
    const initialPair = sharedPair(state.active, state.shared);
    const initialSnapshotRate = rateBetween(initialPair.from, initialPair.to, FX_RATES);
    const initialRate = state.shared.customFx ?? initialSnapshotRate;
    const fxModified = Math.abs(initialRate - initialSnapshotRate) > 1e-9;
    root.innerHTML = `
      <div class="page calculator-page">
        <header class="page-head">
          <p class="eyebrow">Price calculator · formula from the Owner price chart</p>
          <h1>What will this model cost?</h1>
          <p class="lede">Any context size, cache hit vs miss, output per step: cumulative session cost that grows as output accumulates, plus a single-step reference. 17 display currencies use a dated daily exchange-rate snapshot, alongside catalog context tiers and long-context multipliers. Import a catalog or a single model; add your own prices.</p>
        </header>
        <div class="calculator-layout">
          <section class="card calculator-form" aria-label="Calculator inputs">
            <div class="card-head">
              <h2>Model</h2>
              <span class="muted">${formatCount(state.index.count)} catalog models</span>
            </div>
            <div class="model-picker">
              <div class="field">
                <label for="model-search">Find a catalog model</label>
                <div class="picker-wrap">
                  <input id="model-search" type="search" placeholder="Search name, provider, id, family…" autocomplete="off" spellcheck="false">
                  <div id="picker-results" class="picker-results" hidden></div>
                </div>
                <p class="hint">Click a result, or use ↑/↓ and Enter. Catalog prices are read-only; clone one to edit.</p>
              </div>
              <div id="selected-model" class="selected-model"></div>
            </div>

            <div id="editor"></div>

            <div class="shared-block">
              <h3>Shared calculation inputs</h3>
              <div class="shared-grid">
                <label class="field">Metric
                  <select id="shared-metric">
                    <option value="session" ${state.shared.metric === 'session' ? 'selected' : ''}>Session total (cumulative)</option>
                    <option value="step" ${state.shared.metric === 'step' ? 'selected' : ''}>Per step</option>
                  </select>
                </label>
                <label class="field">Display currency
                  <select id="shared-currency">
                    ${DISPLAY_CURRENCIES.map((code) => `<option value="${code}" ${state.shared.displayCurrency === code ? 'selected' : ''}>${escapeHtml(currencySymbol(code))} ${code}</option>`).join('')}
                  </select>
                </label>
                <label class="field"><span id="shared-fx-label">${escapeHtml(initialPair.from)} → ${escapeHtml(initialPair.to)} rate</span>
                  <span class="fx-input-row">
                    <input id="shared-fx" type="number" min="0.000001" step="0.000001" value="${escapeHtml(formatPairRate(initialRate))}">
                    <button class="button" type="button" id="shared-fx-reset" ${fxModified ? '' : 'hidden'}>Reset rate</button>
                  </span>
                </label>
                <label class="field">Context (K tokens)
                  <input id="shared-context" type="number" min="0" step="1" value="${escapeHtml(state.shared.contextK)}">
                </label>
                <label class="field">Start context (K, optional)
                  <input id="shared-start" type="number" min="0" step="1" placeholder="Auto" value="${escapeHtml(state.shared.startContextK ?? '')}">
                </label>
                <label class="field">Run steps (optional)
                  <input id="shared-steps" type="number" min="0" step="1" placeholder="Auto" value="${escapeHtml(state.shared.steps ?? '')}">
                </label>
                ${state.active?.timeTiers?.length ? `<label class="field">Time-of-day pricing
                  <select id="shared-time-tier">
                    ${state.active.timeTiers.map((tier) => `<option value="${escapeHtml(tier.id)}" ${resolvedTimeTierId(state.active, state.shared) === tier.id ? 'selected' : ''}>${escapeHtml(tier.id + (tier.multiplier && tier.multiplier !== 1 ? ' ×' + tier.multiplier : '') + (tier.default ? ' (default)' : ''))}</option>`).join('')}
                  </select>
                </label>` : ''}
                <label class="field">Cache hit rate (%) · model default ${escapeHtml(String(Number(defaultHitRatePct(state.active).toFixed(1))))}%
                  <input id="shared-hit" type="number" min="0" max="100" step="0.1" value="${escapeHtml(String(Number(state.shared.hitRatePct.toFixed(1))))}" placeholder="${escapeHtml(String(Number(defaultHitRatePct(state.active).toFixed(1))))}">
                </label>
                <label class="field">Output per step (K)
                  <input id="shared-out" type="number" min="0" step="0.5" value="${escapeHtml(state.shared.outPerTurnK)}">
                </label>
              </div>
              <p class="hint">Prices are per 1M tokens. 1000 K = 1M tokens. Session total accumulates output into context over context/output steps, reading context before each output; start context and run steps are optional. Per-step is the single-turn linear reference. The attachment's strict "&gt;" long-context step and the catalog's "≥" tier threshold are both implemented.</p>
              <p class="hint">Daily reference rates ${escapeHtml(RATES_DATE)} · ${escapeHtml(RATES_SOURCE)}. Edit the displayed pair rate to override locally; Reset rate restores the snapshot.</p>
            </div>

            <div class="custom-block">
              <div class="card-subhead">
                <h3>Custom models</h3>
                <span class="muted" id="custom-count"></span>
              </div>
              <div class="button-row">
                <button class="button" type="button" id="new-custom">New custom model</button>
                <button class="button" type="button" id="import-button">Import JSON</button>
                <input id="import-input" type="file" accept=".json,application/json" hidden>
                <button class="button" type="button" id="export-button">Export custom set</button>
                <button class="button primary" type="button" id="share-button">Copy share URL</button>
              </div>
              <div id="custom-list" class="custom-list"></div>
            </div>
            <p class="action-status" id="calc-status" role="status" aria-live="polite"></p>
          </section>

          <section class="calculator-results" id="calculator-results" aria-label="Calculator results"></section>
        </div>
      </div>
    `;
  }

  function setStatus(message, kind = 'info') {
    state.message = message;
    state.messageKind = kind;
    const status = root.querySelector('#calc-status');
    if (status) {
      status.textContent = message || '';
      status.className = 'action-status ' + (kind === 'error' ? 'is-error' : kind === 'warn' ? 'is-warn' : '');
    }
  }

  function renderSelected() {
    const el = root.querySelector('#selected-model');
    if (!el || !state.active) return;
    const model = state.active;
    const max = maxContextK(model);
    const tierText = model.tiers.length ? model.tiers.length + ' context tier' + (model.tiers.length === 1 ? '' : 's') : 'no context tiers';
    const source = state.activeType === 'catalog'
      ? 'Catalog · read-only'
      : state.active.sourceLabel || 'Custom · saved in this browser';
    el.innerHTML = `
      <div class="selected-main">
        <span class="badge kind-${escapeHtml(model.kind || 'llm')}">${escapeHtml(model.kind || 'llm')}</span>
        <strong>${escapeHtml(model.displayName)}</strong>
        <span class="mono">${escapeHtml(model.provider)}/${escapeHtml(model.id)}</span>
      </div>
      <div class="selected-meta">
        <span>${escapeHtml(source)}</span>
        <span>${escapeHtml(currencyLabel(model.currency))} prices</span>
        <span>${escapeHtml(tierText)}</span>
        <span>${max ? 'max ' + escapeHtml(fmtTokens(max * 1000)) + ' tokens' : 'no max context'}</span>
      </div>
    `;
  }

  function renderEditor() {
    const editor = root.querySelector('#editor');
    if (!editor || !state.active) return;
    const model = state.active;
    const custom = state.activeType === 'custom';
    const options = modeOptions(model);
    if (!options.some((entry) => entry[0] === state.mode)) state.mode = defaultMode(model);
    const modeSelect = `<label class="field">Pricing mode
      <select id="pricing-mode">
        ${options.map(([value, label]) => `<option value="${value}" ${state.mode === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}
      </select>
    </label>`;

    if (!custom) {
      editor.innerHTML = `
        <div class="catalog-readonly">
          <div class="price-readonly-grid">
            <div><span class="mini-label">Input / 1M</span><strong>${formatCurrency(model.input, model.currency)}</strong></div>
            <div><span class="mini-label">Output / 1M</span><strong>${formatCurrency(model.output, model.currency)}</strong></div>
            <div><span class="mini-label">Cache read / 1M</span><strong>${formatCurrency(model.cacheRead, model.currency)}</strong></div>
            <div><span class="mini-label">Cache write / 1M</span><strong>${formatCurrency(model.cacheWrite, model.currency)}</strong></div>
            <div><span class="mini-label">Currency</span><strong>${escapeHtml(currencyLabel(model.currency))}</strong></div>
            <div><span class="mini-label">Max context</span><strong>${maxContextK(model) ? escapeHtml(fmtTokens(model.maxContextTokens)) + ' tokens' : '—'}</strong></div>
          </div>
          <div class="button-row">
            <button class="button" type="button" id="clone-custom">Clone as custom model</button>
            <a class="button ghost" href="${modelPath(model.provider, model.id)}" data-link>Open full model page</a>
          </div>
          <div class="form-grid mode-grid">${modeSelect}</div>
          <p class="note">Catalog prices are immutable on this page. Clone the model to edit prices or add your own tiers.</p>
        </div>
      `;
    } else {
      editor.innerHTML = `
        <div class="custom-editor">
          <div class="form-grid">
            <label class="field">Display name <input data-edit-field="displayName" type="text" value="${escapeHtml(model.displayName)}"></label>
            <label class="field">Provider <input data-edit-field="provider" type="text" value="${escapeHtml(model.provider)}"></label>
            <label class="field">Currency
              <select data-edit-field="currency">
                ${DISPLAY_CURRENCIES.map((code) => `<option value="${code}" ${model.currency === code ? 'selected' : ''}>${escapeHtml(currencySymbol(code))} ${code}</option>`).join('')}
              </select>
            </label>
            <label class="field">Max context (K tokens) <input data-edit-field="maxContextK" type="number" min="0" step="1" value="${maxContextK(model) ?? ''}"></label>
          </div>
          <h4>Base prices per 1M tokens</h4>
          <div class="form-grid price-grid">
            <label class="field">Input (uncached) <input data-edit-field="input" type="number" min="0" step="0.0001" value="${model.input ?? ''}"></label>
            <label class="field">Output <input data-edit-field="output" type="number" min="0" step="0.0001" value="${model.output ?? ''}"></label>
            <label class="field">Cache read (hit) <input data-edit-field="cacheRead" type="number" min="0" step="0.0001" value="${model.cacheRead ?? ''}"></label>
            <label class="field">Cache write <input data-edit-field="cacheWrite" type="number" min="0" step="0.0001" value="${model.cacheWrite ?? ''}"></label>
          </div>
          <h4>Long-context multiplier <span class="muted">(attachment: applies only when context &gt; threshold)</span></h4>
          <label class="check-field"><input data-edit-field="multiplierEnabled" type="checkbox" ${model.multiplier.enabled ? 'checked' : ''}> Apply input/output multipliers above the threshold</label>
          <div class="form-grid">
            <label class="field">Threshold (K tokens) <input data-edit-field="multiplierThresholdK" type="number" min="1" step="0.0001" value="${thresholdKValue(model)}"></label>
            <label class="field">Input × <input data-edit-field="multiplierInput" type="number" min="1" step="0.1" value="${model.multiplier.inputMultiplier}"></label>
            <label class="field">Output × <input data-edit-field="multiplierOutput" type="number" min="1" step="0.1" value="${model.multiplier.outputMultiplier}"></label>
          </div>
          <div class="form-grid mode-grid">${modeSelect}</div>
          <h4>Catalog-style tiers <span class="muted">(context ≥ minContextTokens; blank fields fall back to baseline)</span></h4>
          <div id="tier-rows" class="tier-rows">
            ${model.tiers.map((tier, index) => `
              <div class="tier-editor-row" data-tier-index="${index}">
                <label class="field">Min context (K) <input data-tier-field="minContextTokensK" data-tier-index="${index}" type="number" min="0" step="1" value="${Math.round(tier.minContextTokens / 1000)}"></label>
                <label class="field">Input / 1M <input data-tier-field="input" data-tier-index="${index}" type="number" min="0" step="0.0001" value="${tier.input ?? ''}"></label>
                <label class="field">Output / 1M <input data-tier-field="output" data-tier-index="${index}" type="number" min="0" step="0.0001" value="${tier.output ?? ''}"></label>
                <label class="field">Cache read / 1M <input data-tier-field="cacheRead" data-tier-index="${index}" type="number" min="0" step="0.0001" value="${tier.cacheRead ?? ''}"></label>
                <label class="field">Cache write / 1M <input data-tier-field="cacheWrite" data-tier-index="${index}" type="number" min="0" step="0.0001" value="${tier.cacheWrite ?? ''}"></label>
                <button class="button small ghost" type="button" data-remove-tier="${index}">Remove</button>
              </div>
            `).join('')}
          </div>
          <div class="button-row">
            <button class="button small" type="button" id="add-tier">Add tier</button>
            <button class="button small ghost" type="button" id="delete-custom">Delete custom model</button>
            <span class="muted" id="save-state">Saved locally</span>
          </div>
        </div>
      `;
    }

    const mode = root.querySelector('#pricing-mode');
    if (mode) {
      mode.addEventListener('change', () => {
        state.mode = mode.value;
        updateResults();
        syncUrlSoon();
      });
    }
    const clone = root.querySelector('#clone-custom');
    if (clone) clone.addEventListener('click', cloneActive);
    bindEditor();
  }

  function bindEditor() {
    for (const input of root.querySelectorAll('[data-edit-field]')) {
      const field = input.dataset.editField;
      input.addEventListener('input', () => {
        if (!state.active) return;
        if (field === 'displayName') state.active.displayName = input.value;
        else if (field === 'provider') state.active.provider = input.value.trim() || 'custom';
        else if (field === 'currency') state.active.currency = input.value;
        else if (field === 'maxContextK') state.active.maxContextTokens = numberOrNull(input.value) === null ? null : Number(input.value) * 1000;
        else if (field === 'multiplierEnabled') state.active.multiplier.enabled = input.checked;
        else if (field === 'multiplierThresholdK') state.active.multiplier.thresholdTokens = Math.max(1, numberOr(input.value, 272)) * 1000;
        else if (field === 'multiplierInput') state.active.multiplier.inputMultiplier = clampMultiplier(input.value, 1);
        else if (field === 'multiplierOutput') state.active.multiplier.outputMultiplier = clampMultiplier(input.value, 1);
        else state.active[field] = numberOrNull(input.value);
        if (state.activeType === 'custom') {
          state.active.key = state.active.provider + '/' + state.active.id;
          state.activeKey = selectedKey('custom', state.active);
          schedulePersist();
        }
        renderSelected();
        updateResults();
        syncUrlSoon();
      });
    }
    for (const input of root.querySelectorAll('[data-tier-field]')) {
      input.addEventListener('input', () => {
        if (!state.active) return;
        const index = Number(input.dataset.tierIndex);
        const tier = state.active.tiers[index];
        if (!tier) return;
        const field = input.dataset.tierField;
        if (field === 'minContextTokensK') {
          const value = numberOrNull(input.value);
          if (value !== null) tier.minContextTokens = Math.round(value * 1000);
        } else {
          tier[field] = numberOrNull(input.value);
        }
        if (state.activeType === 'custom') {
          schedulePersist();
          state.activeKey = selectedKey('custom', state.active);
        }
        updateResults();
        syncUrlSoon();
      });
    }
    const addTier = root.querySelector('#add-tier');
    if (addTier) {
      addTier.addEventListener('click', () => {
        if (!state.active) return;
        const last = state.active.tiers[state.active.tiers.length - 1];
        const base = last ? last.minContextTokens : 200000;
        const factor = 2;
        state.active.tiers.push({
          minContextTokens: base + 100000,
          input: state.active.input === null ? null : state.active.input * factor,
          output: state.active.output === null ? null : state.active.output * factor,
          cacheRead: state.active.cacheRead === null ? null : state.active.cacheRead * factor,
          cacheWrite: state.active.cacheWrite === null ? null : state.active.cacheWrite * factor,
        });
        if (!modeOptions(state.active).some((entry) => entry[0] === state.mode)) state.mode = defaultMode(state.active);
        schedulePersist();
        renderEditor();
        updateResults();
        syncUrlSoon();
      });
    }
    for (const button of root.querySelectorAll('[data-remove-tier]')) {
      button.addEventListener('click', () => {
        if (!state.active) return;
        state.active.tiers.splice(Number(button.dataset.removeTier), 1);
        if (!modeOptions(state.active).some((entry) => entry[0] === state.mode)) state.mode = defaultMode(state.active);
        schedulePersist();
        renderEditor();
        updateResults();
        syncUrlSoon();
      });
    }
    const deleteButton = root.querySelector('#delete-custom');
    if (deleteButton) deleteButton.addEventListener('click', deleteActiveCustom);
  }

  function schedulePersist() {
    clearTimeout(state.persistTimer);
    state.persistTimer = setTimeout(persistActive, 150);
  }

  function persistActive() {
    if (state.activeType !== 'custom' || !state.active) return;
    const previousKey = state.storedKey;
    state.active.custom = true;
    state.active.key = state.active.provider + '/' + state.active.id;
    state.activeKey = selectedKey('custom', state.active);
    if (previousKey && previousKey !== state.active.key) {
      state.customModels = state.customModels.filter((model) => model.key !== previousKey);
    }
    state.customModels = upsertCustomModel(state.customModels, state.active);
    state.storedKey = state.active.key;
    saveCustomModels(state.customModels);
    renderCustomList();
    const saveState = root.querySelector('#save-state');
    if (saveState) saveState.textContent = 'Saved locally';
  }

  function renderCustomList() {
    const list = root.querySelector('#custom-list');
    const count = root.querySelector('#custom-count');
    if (count) count.textContent = state.customModels.length + ' saved';
    if (!list) return;
    if (!state.customModels.length) {
      list.innerHTML = '<p class="muted">No custom models yet. Import a catalog/single-model JSON or create one.</p>';
      return;
    }
    list.innerHTML = state.customModels.map((model) => {
      const active = state.activeType === 'custom' && state.active?.key === model.key;
      return `<div class="custom-item ${active ? 'is-active' : ''}">
        <button class="custom-select" type="button" data-select-custom="${escapeHtml(model.key)}">
          <strong>${escapeHtml(model.displayName)}</strong>
          <span class="muted">${escapeHtml(model.provider)}/${escapeHtml(model.id)} · ${escapeHtml(model.currency)}</span>
        </button>
        <button class="button small ghost" type="button" data-delete-custom="${escapeHtml(model.key)}">Remove</button>
      </div>`;
    }).join('');
  }

  function updateSelectedSummary() {
    renderSelected();
    const input = root.querySelector('#model-search');
    if (input) input.value = '';
  }

  function updateResults() {
    const container = root.querySelector('#calculator-results');
    if (!container) return;
    if (!state.active) {
      container.innerHTML = '<div class="empty-state"><h2>Pick a model</h2><p>Search the catalog or create a custom model to calculate a cost.</p></div>';
      return;
    }
    const calcOptions = {
      contextK: state.shared.contextK,
      hitRatePct: state.shared.hitRatePct,
      outPerTurnK: state.shared.outPerTurnK,
      displayCurrency: state.shared.displayCurrency,
      mode: state.mode,
      timeTierId: resolvedTimeTierId(state.active, state.shared),
      rates: sharedRates(state.active, state.shared),
      ...(state.shared.startContextK !== null && state.shared.startContextK !== undefined
        ? { startContextK: state.shared.startContextK }
        : {}),
      ...(state.shared.steps !== null && state.shared.steps !== undefined
        ? { steps: state.shared.steps }
        : {}),
    };
    const session = calcSessionCost(state.active, calcOptions);
    const isSession = state.shared.metric === 'session';
    const displayContextK = isSession ? session.endContextK : calcOptions.contextK;
    const resultOptions = isSession && Math.abs(displayContextK - calcOptions.contextK) > 1e-9
      ? { ...calcOptions, contextK: displayContextK, steps: undefined }
      : calcOptions;
    const result = calcModelCost(state.active, resultOptions);
    const activeTotal = isSession ? session.totalCost : result.metrics.totalCost;
    const activeInput = isSession ? session.inputCost : result.metrics.inputCost;
    const activeOutput = isSession ? session.outputCost : result.metrics.outputCost;
    const warnings = warningMessages(result, state.active);
    const rows = tierBoundaryRows(state.active, calcOptions);
    const currency = result.displayCurrency;
    const sessionSpan = isSession
      ? ` · start ${escapeHtml(formatTokens(session.startContextK * 1000))} → end ${escapeHtml(formatTokens(session.endContextK * 1000))} · avg ${escapeHtml(formatTokens(session.averageContextK * 1000))}`
      : '';
    container.innerHTML = `
      <div class="card result-hero">
        <span class="eyebrow">${isSession ? 'Cumulative session total' : 'Single-step total'}</span>
        <strong class="result-total">${escapeHtml(formatCurrency(activeTotal, currency))}</strong>
        <span class="result-context">${escapeHtml(formatCount(displayContextK * 1000))} context tokens · ${escapeHtml(String(result.hitRatePct))}% cache hit · ${escapeHtml(formatCount(result.outPerTurnK * 1000))} output tokens${isSession ? ' · ' + escapeHtml(String(Number(session.steps.toFixed(1)))) + ' steps' + sessionSpan : ''}</span>
        <div class="result-pills">
          <span>Input ${escapeHtml(formatCurrency(activeInput, currency))}</span>
          <span>Output ${escapeHtml(formatCurrency(activeOutput, currency))}</span>
          <span>${escapeHtml(formatCurrency(result.metrics.per1mEquivalent, currency))} / 1M equivalent</span>
        </div>
      </div>
      ${warningHtml(warnings)}
      <div class="card">
        <div class="card-head"><h2>Breakdown</h2><span class="muted">${escapeHtml(modeLabel(result.mode))} · ${escapeHtml(appliedTierLabel(result))}</span></div>
        <dl class="result-grid">
          <div><dt>Cache hit price / 1M</dt><dd>${escapeHtml(formatCurrency(result.money.hit, currency))}</dd></div>
          <div><dt>Uncached input / 1M</dt><dd>${escapeHtml(formatCurrency(result.money.miss, currency))}</dd></div>
          <div><dt>Output / 1M</dt><dd>${escapeHtml(formatCurrency(result.money.out, currency))}</dd></div>
          <div><dt>Mixed input / 1M</dt><dd>${escapeHtml(formatCurrency(result.metrics.mixedInputPricePer1M, currency))}</dd></div>
          <div><dt>Input cost</dt><dd>${escapeHtml(formatCurrency(activeInput, currency))}</dd></div>
          <div><dt>Output cost</dt><dd>${escapeHtml(formatCurrency(activeOutput, currency))}</dd></div>
          <div><dt>Total</dt><dd class="strong">${escapeHtml(formatCurrency(activeTotal, currency))}</dd></div>
          <div><dt>Per 1M input equivalent</dt><dd>${escapeHtml(formatCurrency(result.metrics.per1mEquivalent, currency))}</dd></div>
        </dl>
        <p class="formula-note">
          Single-turn input = context(K)/1000 × [hit rate × cache-hit price + (1 − hit rate) × uncached input price];
          output = output(K)/1000 × output price; per-1M equivalent = mixed input + (output/context) × output.
          Formula from the Owner <a href="https://github.com/user-attachments/files/36452195/models-price-chart.html" target="_blank" rel="noopener">models-price-chart.html</a>.
          Long-context multipliers apply when context &gt; threshold; catalog tiers apply when context ≥ minContextTokens.
        </p>
      </div>
      <div class="card">
        <div class="card-head"><h2>Cost at tier boundaries</h2><span class="muted">single-step current: ${escapeHtml(formatCurrency(result.metrics.totalCost, currency))}</span></div>
        ${tierTable(rows)}
      </div>
      <div class="card">
        <div class="card-head"><h2>${isSession ? 'Cumulative session cost curve' : 'Single-step cost curve'}</h2><span class="muted">${escapeHtml(formatCurrency(activeTotal, currency))} at ${escapeHtml(formatTokens(displayContextK * 1000))}</span></div>
        <div class="chart-wrap">${chartSvg(result, state.active, state.shared, activeTotal, calcOptions, displayContextK)}</div>
      </div>
    `;
  }

  function currentParams() {
    const pair = sharedPair(state.active, state.shared);
    const snapshotRate = rateBetween(pair.from, pair.to, FX_RATES);
    const query = {
      ctx: state.shared.contextK,
      out: state.shared.outPerTurnK,
      cur: state.shared.displayCurrency,
      mode: state.mode,
    };
    if (state.shared.metric === 'step') query.metric = 'step';
    if (state.shared.timeTierId) query.tt = state.shared.timeTierId;
    if (state.shared.hitRateIsOverride) query.hit = Number(state.shared.hitRatePct.toFixed(4));
    if (state.shared.startContextK > 0) query.start = state.shared.startContextK;
    if (state.shared.steps > 0) query.steps = state.shared.steps;
    if (state.shared.customFx > 0 && Math.abs(state.shared.customFx - snapshotRate) > 1e-9) {
      query.fx = Number(state.shared.customFx.toPrecision(10));
    }
    if (state.active) {
      if (state.activeType === 'catalog') {
        query.model = state.active.provider + '/' + state.active.id;
      } else {
        query.model = 'custom:' + state.active.id;
        query.cfg = encodeCfg(state.active);
      }
    }
    return query;
  }

  function syncUrl() {
    if (!state.active) return;
    const next = calculatorPath(currentParams());
    if (location.pathname + location.search !== next) {
      history.replaceState({}, '', next);
    }
  }

  function syncUrlSoon() {
    clearTimeout(state.urlTimer);
    state.urlTimer = setTimeout(syncUrl, 200);
  }

  function syncActiveHit(model) {
    state.shared.hitRatePct = hitRateForModel(model, state);
    state.shared.hitRateIsOverride = state.hitOverrides.has(model.key);
  }

  function setActive(model, type) {
    if (!model) return;
    if (state.activeType === 'custom' && state.active && state.persistTimer) {
      clearTimeout(state.persistTimer);
      state.persistTimer = null;
      persistActive();
    }
    state.active = model;
    state.activeType = type;
    state.activeKey = selectedKey(type, model);
    state.storedKey = type === 'custom' && state.customModels.some((entry) => entry.key === model.key)
      ? model.key
      : null;
    state.mode = defaultMode(model);
    const max = maxContextK(model);
    if (max !== null && state.shared.contextK > max) state.shared.contextK = max;
    syncActiveHit(model);
    renderSelected();
    renderEditor();
    renderCustomList();
    updateResults();
    updateSharedInputs();
    syncUrl();
    const input = root.querySelector('#model-search');
    if (input) input.value = '';
  }

  function updateSharedInputs() {
    const metric = root.querySelector('#shared-metric');
    const currency = root.querySelector('#shared-currency');
    const context = root.querySelector('#shared-context');
    const start = root.querySelector('#shared-start');
    const steps = root.querySelector('#shared-steps');
    const hit = root.querySelector('#shared-hit');
    const out = root.querySelector('#shared-out');
    const timeTier = root.querySelector('#shared-time-tier');
    if (timeTier && state.active) timeTier.value = resolvedTimeTierId(state.active, state.shared) || '';
    if (metric) metric.value = state.shared.metric;
    if (currency) currency.value = state.shared.displayCurrency;
    if (context) context.value = state.shared.contextK;
    if (start) start.value = state.shared.startContextK ?? '';
    if (steps) steps.value = state.shared.steps ?? '';
    if (hit) hit.value = String(Number((state.shared.hitRatePct ?? defaultHitRatePct(state.active)).toFixed(1)));
    if (out) out.value = state.shared.outPerTurnK;
    const pair = sharedPair(state.active, state.shared);
    const snapshotRate = rateBetween(pair.from, pair.to, FX_RATES);
    const rate = state.shared.customFx ?? snapshotRate;
    const fxInput = root.querySelector('#shared-fx');
    const fxLabel = root.querySelector('#shared-fx-label');
    const fxReset = root.querySelector('#shared-fx-reset');
    if (fxLabel) fxLabel.textContent = pair.from + ' → ' + pair.to + ' rate';
    if (fxInput) fxInput.value = formatPairRate(rate);
    if (fxReset) fxReset.hidden = Math.abs(rate - snapshotRate) <= 1e-9;
  }

  async function selectCatalog(provider, id) {
    if (!provider || !id) return;
    setStatus('Loading ' + provider + '/' + id + '…');
    try {
      const detail = await loadModel(provider, id);
      if (!detail) throw new Error('not found');
      const normalized = normalizeModelConfig(detail, { custom: false, sourceLabel: 'Catalog · ' + provider });
      if (!normalized.model) throw new Error('invalid model');
      setActive(normalized.model, 'catalog');
      setStatus('Loaded ' + provider + '/' + id + ' from the catalog.');
    } catch {
      setStatus('Could not load ' + provider + '/' + id + ' from the catalog.', 'error');
    }
  }

  function selectImported(provider, id) {
    const raw = state.importedCatalog.find((entry) => {
      const identity = importedIdentity(entry);
      return identity.provider === provider && identity.id === id;
    });
    if (!raw) {
      setStatus('The imported model ' + provider + '/' + id + ' is no longer available in this session.', 'error');
      return;
    }
    const normalized = normalizeModelConfig(raw, {
      custom: true,
      provider,
      sourceLabel: 'Imported catalog · ' + provider,
    });
    if (!normalized.model) {
      setStatus('The imported model has no usable identity.', 'error');
      return;
    }
    setActive(normalized.model, 'custom');
    setStatus('Loaded ' + provider + '/' + id + ' from the imported catalog. Edit a field to save it to your custom set.');
  }

  function selectCustomByKey(key) {
    const model = state.customModels.find((entry) => entry.key === key);
    if (model) {
      setActive(model, 'custom');
      setStatus('Editing ' + model.displayName + '.');
    }
  }

  function deleteActiveCustom() {
    if (!state.active || state.activeType !== 'custom') return;
    state.customModels = removeCustomModel(state.customModels, state.active.key);
    saveCustomModels(state.customModels);
    renderCustomList();
    if (state.customModels.length > 0) {
      setActive(state.customModels[0], 'custom');
      setStatus('Deleted. Selected ' + state.customModels[0].displayName + '.');
    } else {
      state.active = null;
      state.activeKey = '';
      renderSelected();
      renderEditor();
      updateResults();
      setStatus('Custom model deleted. Search for a catalog model or create a new one.');
    }
  }

  function cloneActive() {
    if (!state.active) return;
    const model = newCustomModel({
      displayName: state.active.displayName + ' (custom)',
      provider: state.active.provider,
      currency: state.active.currency,
      ...(typeof state.active.avgCacheHitRatePct === 'number'
        ? { avgCacheHitRatePct: state.active.avgCacheHitRatePct }
        : {}),
      input: state.active.input,
      output: state.active.output,
      cacheRead: state.active.cacheRead,
      cacheWrite: state.active.cacheWrite,
      tiers: state.active.tiers.map((tier) => ({ ...tier })),
      multiplier: {
        enabled: state.active.tiers.length ? false : state.active.multiplier?.enabled || false,
        thresholdTokens: state.active.multiplier?.thresholdTokens || 272000,
        inputMultiplier: state.active.multiplier?.inputMultiplier || 2,
        outputMultiplier: state.active.multiplier?.outputMultiplier || 1.5,
      },
      contextWindow: state.active.contextWindow,
      maxContextTokens: state.active.maxContextTokens,
    }, state.customModels);
    state.customModels = upsertCustomModel(state.customModels, model);
    saveCustomModels(state.customModels);
    setActive(model, 'custom');
    setStatus('Cloned to a custom model. Prices are now editable.');
  }

  function addNewCustom() {
    if (state.activeType === 'custom' && state.persistTimer) {
      clearTimeout(state.persistTimer);
      persistActive();
    }
    const model = newCustomModel({ displayName: 'Custom model ' + (state.customModels.length + 1) }, state.customModels);
    state.customModels = upsertCustomModel(state.customModels, model);
    saveCustomModels(state.customModels);
    setActive(model, 'custom');
    setStatus('Created a custom model. Edit its prices below.');
  }

  function renderPickerResults() {
    const dropdown = root.querySelector('#picker-results');
    if (!dropdown) return;
    const input = root.querySelector('#model-search');
    const query = input ? input.value.trim() : '';
    const providerNames = Object.fromEntries(state.meta.providers.map((provider) => [provider.id, provider.name]));
    let results;
    if (!query) {
      results = [];
      const seen = new Set();
      const push = (model) => {
        const key = model.provider + '/' + model.id;
        if (seen.has(key) || results.length >= PAGE_SIZE) return;
        seen.add(key);
        results.push(model);
      };
      for (const model of state.meta.featured || []) push(model);
      for (const model of state.importedRows) push(model);
      for (const model of state.index.models) push(model);
    } else {
      const pool = [];
      const seen = new Set();
      for (const model of [...state.importedRows, ...state.index.models]) {
        const key = model.provider + '/' + model.id;
        if (seen.has(key)) continue;
        seen.add(key);
        pool.push(model);
      }
      results = searchModels(pool, { q: query, providerNames, limit: PAGE_SIZE }).results;
    }
    state.picker.results = results;
    state.picker.active = Math.min(state.picker.active, results.length - 1);
    dropdown.innerHTML = results.length
      ? results.map((model, index) => {
          const source = state.importedKeys.has(model.provider + '/' + model.id) ? 'import' : 'catalog';
          return `
        <button type="button" class="picker-item ${index === state.picker.active ? 'is-active' : ''}" data-pick-provider="${escapeHtml(model.provider)}" data-pick-id="${escapeHtml(model.id)}" data-pick-source="${source}">
          <strong>${escapeHtml(model.displayName)}</strong>
          <span>${escapeHtml(model.provider)}/${escapeHtml(model.id)}${source === 'import' ? ' · imported' : ''}</span>
          <span class="picker-price">${model.pricing ? escapeHtml(formatCurrency(model.pricing.input, model.pricing.currency || 'USD')) + ' / ' + escapeHtml(formatCurrency(model.pricing.output, model.pricing.currency || 'USD')) + ' per 1M' : 'unpriced'}</span>
        </button>
      `;
        }).join('')
      : '<div class="picker-empty">No models match that query.</div>';
    dropdown.hidden = false;
    state.picker.visible = true;
  }

  function hidePicker() {
    const dropdown = root.querySelector('#picker-results');
    if (dropdown) dropdown.hidden = true;
    state.picker.visible = false;
    state.picker.active = -1;
  }

  function importFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const catalogModels = Array.isArray(parsed?.models)
          ? parsed.models
          : Array.isArray(parsed) && parsed.length > 0 && parsed[0] && typeof parsed[0] === 'object'
            ? parsed
            : null;
        if (catalogModels && catalogModels.length > 200) {
          state.importedCatalog = catalogModels;
          state.importedRows = catalogModels.map(importedRow).filter(Boolean);
          state.importedKeys = new Set(state.importedRows.map((model) => model.provider + '/' + model.id));
          setStatus(
            'Imported a catalog with ' + state.importedRows.length + ' models for this session. Use the model picker to select one; editing a field saves it to your custom set.',
          );
          return;
        }
        const result = importCustomModels(parsed, state.customModels);
        state.customModels = result.models;
        saveCustomModels(state.customModels);
        renderCustomList();
        const first = result.imported[0];
        if (first) {
          state.activeType = 'custom';
          setActive(first, 'custom');
        }
        const summary = 'Imported ' + result.imported.length + ' model' + (result.imported.length === 1 ? '' : 's') + '.';
        const notes = [...result.errors, ...result.warnings].slice(0, 2);
        setStatus(summary + (notes.length ? ' ' + notes.join(' ') : ''), result.errors.length ? 'warn' : 'info');
      } catch (error) {
        setStatus('Import failed: ' + error.message, 'error');
      }
    };
    reader.readAsText(file);
  }

  function downloadCustomSet() {
    if (!state.customModels.length) {
      setStatus('No custom models to export.', 'warn');
      return;
    }
    const blob = new Blob([JSON.stringify(customSetToExport(state.customModels), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'models-json-custom-models.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('Exported ' + state.customModels.length + ' custom model' + (state.customModels.length === 1 ? '' : 's') + '.');
  }

  function bindPage() {
    const metric = root.querySelector('#shared-metric');
    if (metric) {
      metric.addEventListener('change', () => {
        state.shared.metric = metric.value === 'step' ? 'step' : 'session';
        updateResults();
        syncUrlSoon();
      });
    }
    const currency = root.querySelector('#shared-currency');
    if (currency) {
      currency.addEventListener('change', () => {
        const previousPair = sharedPair(state.active, state.shared);
        state.shared.displayCurrency = currency.value;
        const nextPair = sharedPair(state.active, state.shared);
        if (previousPair.from !== nextPair.from || previousPair.to !== nextPair.to) {
          state.shared.customFx = null;
        }
        updateSharedInputs();
        updateResults();
        syncUrlSoon();
      });
    }
    const context = root.querySelector('#shared-context');
    if (context) {
      context.addEventListener('input', () => {
        state.shared.contextK = Math.max(0, numberOr(context.value, 0));
        updateResults();
        syncUrlSoon();
      });
    }
    const timeTier = root.querySelector('#shared-time-tier');
    if (timeTier) {
      timeTier.addEventListener('change', () => {
        state.shared.timeTierId = timeTier.value;
        updateResults();
        syncUrlSoon();
      });
    }
    const hit = root.querySelector('#shared-hit');
    if (hit) {
      hit.addEventListener('input', () => {
        const next = Math.max(0, Math.min(100, numberOr(hit.value, 0)));
        state.shared.hitRatePct = next;
        state.shared.hitRateIsOverride = true;
        if (state.active) state.hitOverrides.set(state.active.key, next);
        updateResults();
        syncUrlSoon();
      });
    }
    const out = root.querySelector('#shared-out');
    if (out) {
      out.addEventListener('input', () => {
        state.shared.outPerTurnK = Math.max(0, numberOr(out.value, 0));
        updateResults();
        syncUrlSoon();
      });
    }
    const start = root.querySelector('#shared-start');
    if (start) {
      start.addEventListener('input', () => {
        state.shared.startContextK = start.value.trim() === '' ? null : Math.max(0, numberOr(start.value, 0));
        updateResults();
        syncUrlSoon();
      });
    }
    const steps = root.querySelector('#shared-steps');
    if (steps) {
      steps.addEventListener('input', () => {
        state.shared.steps = steps.value.trim() === '' ? null : Math.max(0, numberOr(steps.value, 0));
        updateResults();
        syncUrlSoon();
      });
    }
    const fx = root.querySelector('#shared-fx');
    if (fx) {
      fx.addEventListener('input', () => {
        const parsed = Number(fx.value);
        const pair = sharedPair(state.active, state.shared);
        const snapshotRate = rateBetween(pair.from, pair.to, FX_RATES);
        if (Number.isFinite(parsed) && parsed > 0) {
          state.shared.customFx = Math.abs(parsed - snapshotRate) > 1e-9 ? parsed : null;
        }
        const reset = root.querySelector('#shared-fx-reset');
        if (reset) reset.hidden = !state.shared.customFx;
        updateResults();
        syncUrlSoon();
      });
    }
    const fxReset = root.querySelector('#shared-fx-reset');
    if (fxReset) {
      fxReset.addEventListener('click', () => {
        state.shared.customFx = null;
        const pair = sharedPair(state.active, state.shared);
        const snapshotRate = rateBetween(pair.from, pair.to, FX_RATES);
        const input = root.querySelector('#shared-fx');
        if (input) input.value = formatPairRate(snapshotRate);
        fxReset.hidden = true;
        updateResults();
        syncUrlSoon();
      });
    }

    const picker = root.querySelector('#model-search');
    if (picker) {
      picker.addEventListener('focus', renderPickerResults);
      picker.addEventListener('input', () => {
        state.picker.active = -1;
        renderPickerResults();
      });
      picker.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          state.picker.active = Math.min(state.picker.results.length - 1, state.picker.active + 1);
          renderPickerResults();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          state.picker.active = Math.max(0, state.picker.active - 1);
          renderPickerResults();
        } else if (event.key === 'Enter') {
          const model = state.picker.results[state.picker.active >= 0 ? state.picker.active : 0];
          if (model) {
            event.preventDefault();
            hidePicker();
            const imported = state.importedKeys.has(model.provider + '/' + model.id);
            if (imported) selectImported(model.provider, model.id);
            else selectCatalog(model.provider, model.id);
          }
        } else if (event.key === 'Escape') {
          hidePicker();
        }
      });
    }
    const dropdown = root.querySelector('#picker-results');
    if (dropdown) {
      dropdown.addEventListener('click', (event) => {
        const button = event.target.closest('[data-pick-provider]');
        if (!button) return;
        hidePicker();
        if (button.dataset.pickSource === 'import') {
          selectImported(button.dataset.pickProvider, button.dataset.pickId);
        } else {
          selectCatalog(button.dataset.pickProvider, button.dataset.pickId);
        }
      });
    }
    root.addEventListener('click', (event) => {
      const pickerWrap = root.querySelector('.picker-wrap');
      if (pickerWrap && !pickerWrap.contains(event.target)) hidePicker();
    });

    const list = root.querySelector('#custom-list');
    if (list) {
      list.addEventListener('click', (event) => {
        const select = event.target.closest('[data-select-custom]');
        if (select) {
          selectCustomByKey(select.dataset.selectCustom);
          return;
        }
        const remove = event.target.closest('[data-delete-custom]');
        if (remove) {
          const key = remove.dataset.deleteCustom;
          state.customModels = removeCustomModel(state.customModels, key);
          saveCustomModels(state.customModels);
          if (state.activeType === 'custom' && state.active?.key === key) {
            if (state.customModels.length) setActive(state.customModels[0], 'custom');
            else {
              state.active = null;
              state.activeKey = '';
              renderSelected();
              renderEditor();
              updateResults();
            }
          } else {
            renderCustomList();
          }
          setStatus('Removed ' + key + '.');
        }
      });
    }

    const newButton = root.querySelector('#new-custom');
    if (newButton) newButton.addEventListener('click', addNewCustom);
    const exportButton = root.querySelector('#export-button');
    if (exportButton) exportButton.addEventListener('click', downloadCustomSet);
    const importButton = root.querySelector('#import-button');
    const importInput = root.querySelector('#import-input');
    if (importButton && importInput) {
      importButton.addEventListener('click', () => importInput.click());
      importInput.addEventListener('change', () => {
        importFile(importInput.files?.[0]);
        importInput.value = '';
      });
    }
    const shareButton = root.querySelector('#share-button');
    if (shareButton) {
      shareButton.addEventListener('click', async () => {
        syncUrl();
        try {
          await navigator.clipboard.writeText(location.href);
          setStatus('Share URL copied. It includes the model, prices, context, start, steps, hit rate, output, currency, fx, mode and metric.');
        } catch {
          setStatus(location.href);
        }
      });
    }
  }

  renderSelected();
  renderEditor();
  renderCustomList();
  updateResults();
  setStatus(
    state.activeType === 'catalog'
      ? 'Catalog model loaded. Prices are read-only; clone to edit.'
      : 'Custom model loaded. Edits are saved in this browser and exported as JSON.',
  );
}
