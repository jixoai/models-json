// Model detail route: capabilities, pricing baseline + context tiers,
// provider, provenance, and a handoff to the calculator.

import { modelPath, searchPath, calculatorPath } from '../lib/routes.mjs';
import { loadModel } from '../lib/data.mjs';
import { normalizeModelConfig, resolveTierLines } from '../lib/pricing.mjs';
import {
  escapeHtml,
  formatContext,
  formatCurrency,
  formatTokens,
} from '../lib/format.mjs';

const BASELINE_FIELDS = [
  ['input', 'Input'],
  ['output', 'Output'],
  ['cacheRead', 'Cache read'],
  ['cacheWrite', 'Cache write'],
  ['reasoning', 'Reasoning'],
  ['inputAudio', 'Input audio'],
  ['outputAudio', 'Output audio'],
];

function boolLabel(value) {
  if (value === true) return '<span class="bool yes">Yes</span>';
  if (value === false) return '<span class="bool no">No</span>';
  return '<span class="muted">—</span>';
}

function reasoningSummary(capabilities) {
  const parts = [];
  if (Array.isArray(capabilities.reasoningModes) && capabilities.reasoningModes.length) {
    parts.push(capabilities.reasoningModes.join(', '));
  }
  const effort = capabilities.reasoningEffort;
  if (effort && Array.isArray(effort.values) && effort.values.length) {
    parts.push(effort.values.join(', ') + (effort.default ? ' (default: ' + effort.default + ')' : ''));
  }
  const budget = capabilities.reasoningBudget;
  if (budget && (budget.min !== undefined || budget.max !== undefined)) {
    parts.push('budget ' + (budget.min !== undefined ? budget.min : '0') + '–' + (budget.max !== undefined ? budget.max : '∞'));
  }
  return parts.length ? parts.join('; ') : '—';
}

function pricingTable(baseline, currency) {
  return `<div class="table-wrap"><table class="price-table">
    <thead><tr><th>Price facet</th><th>${escapeHtml(currency)} per 1M tokens</th></tr></thead>
    <tbody>
      ${BASELINE_FIELDS.map(([key, label]) => `
        <tr><th>${label}</th><td class="num">${baseline && baseline[key] !== undefined ? escapeHtml(formatCurrency(baseline[key], currency)) : '<span class="muted">—</span>'}</td></tr>
      `).join('')}
    </tbody>
  </table></div>`;
}

function tierTable(model, normalized, currency) {
  if (!model.pricing?.tiers?.length) {
    return '<p class="muted">No context-size price tiers are published for this model.</p>';
  }
  const lines = resolveTierLines(normalized);
  return `<div class="table-wrap"><table class="price-table tier-table">
    <thead>
      <tr>
        <th>Applies when context</th>
        <th>Input</th>
        <th>Output</th>
        <th>Cache read</th>
        <th>Cache write</th>
        <th>Source</th>
      </tr>
    </thead>
    <tbody>
      ${lines.map((tier) => {
        const key = 'inherited';
        const cell = (field) => {
          const value = tier.line[field];
          const inherited = tier.explicit[field] === null || tier.explicit[field] === undefined;
          return `<td class="num ${inherited ? key : ''}" title="${inherited ? 'Inherited from the baseline' : 'Explicit tier price'}">${value === null || value === undefined ? '—' : escapeHtml(formatCurrency(value, currency))}</td>`;
        };
        return `<tr>
          <td>≥ ${formatTokens(tier.minContextTokens)} tokens <span class="muted">(${tier.minContextTokens.toLocaleString('en-US')})</span></td>
          ${cell('input')}${cell('output')}${cell('cacheRead')}${cell('cacheWrite')}
          <td>${escapeHtml(tier.explicit.source || model.pricing.source || '—')}</td>
        </tr>`;
      }).join('')}
    </tbody>
  </table></div>
  <p class="note">A tier applies when the request context is at or above <code>minContextTokens</code>; the highest applicable tier wins. Blank tier fields fall back to the baseline. These are the catalog's explicit tier prices, not derived multipliers.</p>`;
}

export async function renderDetail({ root, route, meta, navigate, isCurrent }) {
  const { provider, id } = route;
  const providerMap = Object.fromEntries(meta.providers.map((entry) => [entry.id, entry]));
  const sourceMap = Object.fromEntries((meta.sources || []).map((entry) => [entry.id, entry]));
  const providerInfo = providerMap[provider];

  root.innerHTML = '<div class="loading-state" role="status"><span class="spinner" aria-hidden="true"></span><span>Loading model…</span></div>';
  let model;
  try {
    model = await loadModel(provider, id);
  } catch (error) {
    root.innerHTML = `<div class="error-state" role="alert"><h1>Could not load ${escapeHtml(provider)}/${escapeHtml(id)}</h1><p>${escapeHtml(error.message)}</p><p><a href="${searchPath({})}" data-link>Back to search</a></p></div>`;
    return;
  }
  if (!isCurrent()) return;
  if (!model) {
    root.innerHTML = `
      <div class="page">
        <div class="empty-state">
          <p class="eyebrow">Model not found</p>
          <h1>${escapeHtml(provider)}/${escapeHtml(id)}</h1>
          <p>This model is not in the current snapshot. It may have been renamed or removed upstream.</p>
          <p><a class="button" href="${searchPath({ q: id })}" data-link>Search for “${escapeHtml(id)}”</a> <a class="button ghost" href="${searchPath({})}" data-link>Browse all models</a></p>
        </div>
      </div>
    `;
    return;
  }

  const normalized = normalizeModelConfig(model, { custom: false, sourceLabel: 'Catalog' }).model;
  const capabilities = model.capabilities || {};
  const modalities = capabilities.modalities || { input: [], output: [] };
  const baseline = model.pricing?.baseline || null;
  const currency = model.pricing?.currency || 'USD';
  const sourceInfo = model.pricing?.source ? sourceMap[model.pricing.source] : null;
  const calculatorHref = calculatorPath({ model: provider + '/' + id });

  root.innerHTML = `
    <div class="page detail-page">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="${searchPath({})}" data-link>Search</a>
        <span aria-hidden="true">/</span>
        <a href="${searchPath({ provider })}" data-link>${escapeHtml(providerInfo?.name || provider)}</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">${escapeHtml(model.displayName)}</span>
      </nav>

      <header class="detail-head">
        <div>
          <p class="eyebrow">${escapeHtml(providerInfo?.name || provider)} · <span class="badge kind-${escapeHtml(model.kind)}">${escapeHtml(model.kind)}</span></p>
          <h1>${escapeHtml(model.displayName)}</h1>
          <p class="model-id mono">${escapeHtml(provider)}/${escapeHtml(id)}</p>
        </div>
        <div class="detail-actions">
          <a class="button primary" href="${calculatorHref}" data-link>Calculate cost</a>
          <button class="button" type="button" data-copy-link>Copy link</button>
          <button class="button" type="button" data-download-json>Download JSON</button>
        </div>
      </header>
      <p class="action-status" id="detail-status" role="status" aria-live="polite"></p>

      <div class="detail-grid">
        <div class="detail-main">
          <section class="card" aria-labelledby="pricing-heading">
            <div class="card-head">
              <h2 id="pricing-heading">Pricing</h2>
              <span class="muted">${escapeHtml(model.pricing?.unit || 'per_1m_tokens')} · ${escapeHtml(model.pricing?.currency || 'USD')}</span>
            </div>
            ${baseline
              ? `${pricingTable(baseline, currency)}
                 <p class="note">Baseline applies below the first tier.${sourceInfo ? ` Source: <a href="${escapeHtml(sourceInfo.url)}">${escapeHtml(sourceInfo.id)}</a>.` : ''} Missing facets are unspecified, not zero; <code>pricing.raw</code> stays in the downloadable catalog.</p>`
              : '<div class="empty-state compact"><h3>No published baseline price</h3><p>The upstreams published no usable token price. The calculator starts at 0 so you can enter your own negotiated prices.</p><a class="button" href="' + calculatorHref + '" data-link>Open calculator</a></div>'}
            <h3 class="subhead">Context-size tiers</h3>
            ${tierTable(model, normalized, currency)}
          </section>

          <section class="card" aria-labelledby="capabilities-heading">
            <h2 id="capabilities-heading">Capabilities</h2>
            <dl class="kv-grid">
              <div><dt>Context window</dt><dd>${escapeHtml(formatContext(capabilities.contextWindow))}</dd></div>
              <div><dt>Max output</dt><dd>${typeof capabilities.maxOutput === 'number' && capabilities.maxOutput > 0 ? escapeHtml(formatTokens(capabilities.maxOutput)) + ' tokens' : '—'}</dd></div>
              <div><dt>Input modalities</dt><dd>${(modalities.input || []).map((item) => `<span class="chip">${escapeHtml(item)}</span>`).join(' ') || '—'}</dd></div>
              <div><dt>Output modalities</dt><dd>${(modalities.output || []).map((item) => `<span class="chip">${escapeHtml(item)}</span>`).join(' ') || '—'}</dd></div>
              <div><dt>Reasoning</dt><dd>${boolLabel(capabilities.reasoning)}</dd></div>
              <div><dt>Tool calling</dt><dd>${boolLabel(capabilities.toolCall)}</dd></div>
              <div><dt>Structured output</dt><dd>${boolLabel(capabilities.structuredOutput)}</dd></div>
              <div><dt>Web search</dt><dd>${boolLabel(capabilities.webSearch)}</dd></div>
              <div><dt>System messages</dt><dd>${boolLabel(capabilities.systemMessages)}</dd></div>
              <div><dt>Mid-conversation system messages</dt><dd>${boolLabel(capabilities.midConversationSystemMessages)}</dd></div>
              <div><dt>Reasoning effort</dt><dd>${escapeHtml(reasoningSummary(capabilities))}</dd></div>
              <div><dt>Attachments</dt><dd>${boolLabel(capabilities.attachment)}</dd></div>
              <div><dt>Temperature</dt><dd>${boolLabel(capabilities.temperature)}</dd></div>
              <div><dt>Open weights</dt><dd>${boolLabel(capabilities.openWeights)}</dd></div>
              <div><dt>Knowledge cutoff</dt><dd>${escapeHtml(capabilities.knowledgeCutoff || '—')}</dd></div>
              <div><dt>Status</dt><dd>${escapeHtml(capabilities.status || '—')}</dd></div>
            </dl>
            ${Array.isArray(capabilities.supportedParameters) && capabilities.supportedParameters.length
              ? `<h3 class="subhead">Supported parameters</h3><p class="chips">${capabilities.supportedParameters.map((item) => `<span class="chip">${escapeHtml(item)}</span>`).join(' ')}</p>`
              : ''}
            <h3 class="subhead">Taxonomy</h3>
            <p class="chips">
              <span class="chip">${escapeHtml(model.kind)}</span>
              ${(model.subcategories || []).map((item) => `<span class="chip subtle">${escapeHtml(item)}</span>`).join(' ')}
              ${model.family ? `<span class="chip subtle">family: ${escapeHtml(model.family)}</span>` : ''}
            </p>
          </section>

          <section class="card" aria-labelledby="provenance-heading">
            <h2 id="provenance-heading">Provenance</h2>
            <ul class="source-list">
              ${(model.sources || []).map((sourceId) => {
                const info = sourceMap[sourceId];
                return `<li>
                  <strong>${escapeHtml(sourceId)}</strong>
                  ${info ? `<a href="${escapeHtml(info.url)}">${escapeHtml(info.url)}</a>` : ''}
                  ${info?.license ? `<span class="muted">License: <a href="${escapeHtml(info.licenseUrl || info.url)}">${escapeHtml(info.license)}</a></span>` : ''}
                  ${info?.sha256 ? `<span class="mono muted">sha256:${escapeHtml(info.sha256.slice(0, 16))}…</span>` : ''}
                </li>`;
              }).join('')}
            </ul>
            <p class="note">Upstream data is not relicensed by models-json. The snapshot records source URLs and SHA-256 digests for reproducibility.</p>
          </section>
        </div>

        <aside class="detail-side">
          <section class="card" aria-labelledby="provider-heading">
            <h2 id="provider-heading">Provider</h2>
            <dl class="kv-list">
              <div><dt>Name</dt><dd>${escapeHtml(providerInfo?.name || provider)}</dd></div>
              <div><dt>Id</dt><dd class="mono">${escapeHtml(provider)}</dd></div>
              ${providerInfo?.api ? `<div><dt>API</dt><dd><a href="${escapeHtml(providerInfo.api)}">${escapeHtml(providerInfo.api)}</a></dd></div>` : ''}
              ${providerInfo?.doc ? `<div><dt>Docs</dt><dd><a href="${escapeHtml(providerInfo.doc)}">${escapeHtml(providerInfo.doc)}</a></dd></div>` : ''}
              ${providerInfo?.env?.length ? `<div><dt>Env</dt><dd>${providerInfo.env.map((item) => `<code>${escapeHtml(item)}</code>`).join(' ')}</dd></div>` : ''}
              ${providerInfo?.npm ? `<div><dt>npm</dt><dd><code>${escapeHtml(providerInfo.npm)}</code></dd></div>` : ''}
            </dl>
          </section>

          <section class="card" aria-labelledby="dates-heading">
            <h2 id="dates-heading">Snapshot metadata</h2>
            <dl class="kv-list">
              <div><dt>Released</dt><dd>${escapeHtml(capabilities.releaseDate || '—')}</dd></div>
              <div><dt>Last updated</dt><dd>${escapeHtml(capabilities.lastUpdated || '—')}</dd></div>
              <div><dt>Status</dt><dd>${escapeHtml(capabilities.status || '—')}</dd></div>
              <div><dt>Catalog</dt><dd><code>models.json</code> · schema v${escapeHtml(meta.catalogSchemaVersion)}</dd></div>
            </dl>
          </section>

          <section class="card cta-card">
            <h2>Put a number on it</h2>
            <p>Load this model's prices into the calculator, set a cache hit rate, context size, and output per turn.</p>
            <a class="button primary block" href="${calculatorHref}" data-link>Open in price calculator</a>
          </section>
        </aside>
      </div>
    </div>
  `;

  const status = root.querySelector('#detail-status');
  root.querySelector('[data-copy-link]').addEventListener('click', async () => {
    const url = location.origin + modelPath(provider, id);
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = 'Link copied to clipboard.';
    } catch {
      status.textContent = url;
    }
  });
  root.querySelector('[data-download-json]').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(model, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = provider + '__' + id.replace(/\//g, '__') + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = 'Model JSON downloaded.';
  });
}
