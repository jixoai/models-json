// Home route: snapshot summary, entry points, featured models, artifacts.

import { modelPath, searchPath } from '../lib/routes.mjs';
import {
  escapeHtml,
  formatCount,
  formatCurrency,
  formatContext,
} from '../lib/format.mjs';
import { RELEASE_BASE, RELEASE_ASSETS } from '../lib/release.mjs';

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '—';
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(2) + ' MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
  return bytes + ' B';
}

function priceCell(pricing) {
  if (!pricing) return '<span class="muted">No baseline price</span>';
  const currency = pricing.currency || 'USD';
  return '<span class="price-pair">' +
    formatCurrency(pricing.input, currency) + ' in · ' +
    formatCurrency(pricing.output, currency) + ' out' +
    '</span><span class="unit">per 1M tokens</span>';
}

export function renderHome({ root, meta, navigate, isCurrent }) {
  if (!isCurrent()) return;
  const counts = meta.counts;
  const payloads = meta.payloads || {};
  const featured = meta.featured || [];
  const searchUrl = searchPath({});
  const calculatorUrl = '/calculator/';

  root.innerHTML = `
    <div class="page home-page">
      <section class="hero">
        <p class="eyebrow"><span class="dot" aria-hidden="true"></span> Daily-built snapshot · schema v${escapeHtml(meta.catalogSchemaVersion)} · as of ${escapeHtml(meta.asOf)}</p>
        <h1>Every model.<br>Every price.<br>One static catalog.</h1>
        <p class="lede">
          A public, daily-built snapshot of ${formatCount(counts.models)} AI models from
          ${formatCount(counts.providers)} providers: capabilities, modalities, context, and
          normalized baseline pricing with context-size tiers. Search it, read a model, or
          calculate a real token bill.
        </p>
        <form class="hero-search" action="${searchUrl}" method="get" data-home-search>
          <label class="sr-only" for="home-search">Search models, providers, or families</label>
          <input id="home-search" name="q" type="search" placeholder="Search 10k+ models, providers, families…" autocomplete="off" spellcheck="false">
          <button class="button primary" type="submit">Search models</button>
        </form>
        <div class="hero-actions">
          <a class="button" href="${calculatorUrl}" data-link>Price calculator</a>
          <a class="button" href="${searchUrl}" data-link>Browse all models</a>
          <a class="button ghost" href="${RELEASE_BASE}/models.json" download>Download models.json</a>
        </div>
      </section>

      <section class="stat-grid" aria-label="Snapshot statistics">
        <div class="stat"><span class="stat-label">Models</span><strong>${formatCount(counts.models)}</strong><small>${formatCount(counts.withBaseline)} with a baseline price</small></div>
        <div class="stat"><span class="stat-label">Providers</span><strong>${formatCount(counts.providers)}</strong><small>${formatCount(counts.withTiers)} models with context tiers</small></div>
        <div class="stat"><span class="stat-label">No published price</span><strong>${formatCount(counts.withoutBaseline)}</strong><small>never fabricated; shown as unpriced</small></div>
        <div class="stat"><span class="stat-label">Lite snapshot</span><strong>${formatCount(counts.liteModels)}</strong><small>${formatCount(counts.liteProviders)} providers · ${escapeHtml(meta.selection?.policy || 'mainstream-or-recent')}</small></div>
      </section>

      <section class="quick-grid" aria-label="Site entry points">
        <a class="quick-card" href="${searchUrl}" data-link>
          <span class="quick-icon" aria-hidden="true">⌕</span>
          <h2>Search the full catalog</h2>
          <p>Client-side search across all ${formatCount(counts.models)} models with provider and kind filters, keyboard navigation, and shareable URLs.</p>
          <span class="quick-link">Open search →</span>
        </a>
        <a class="quick-card" href="${calculatorUrl}" data-link>
          <span class="quick-icon" aria-hidden="true">∑</span>
          <h2>Calculate token costs</h2>
          <p>Cache hit/miss, output per turn, context length, CNY/USD display, catalog tiers, and long-context multipliers — the Owner price-chart formula.</p>
          <span class="quick-link">Open calculator →</span>
        </a>
        <a class="quick-card" href="${searchUrl}" data-link>
          <span class="quick-icon" aria-hidden="true">↗</span>
          <h2>Deep-link any model</h2>
          <p>Each model has a shareable URL with parameters, pricing tiers, provenance, and a one-click handoff into the calculator.</p>
          <span class="quick-link">Pick a model →</span>
        </a>
      </section>

      <section class="section-block" aria-labelledby="featured-heading">
        <div class="section-head">
          <h2 id="featured-heading">Featured from the current snapshot</h2>
          <a href="${searchUrl}" data-link>All models →</a>
        </div>
        <div class="featured-grid">
          ${featured.map((model) => `
            <a class="featured-card" href="${modelPath(model.provider, model.id)}" data-link>
              <span class="featured-kind">${escapeHtml(model.kind)}</span>
              <strong>${escapeHtml(model.displayName)}</strong>
              <span class="featured-id">${escapeHtml(model.provider)}/${escapeHtml(model.id)}</span>
              <span class="featured-context">${escapeHtml(formatContext(model.contextWindow))}</span>
              <span class="featured-price">${priceCell(model.pricing)}</span>
            </a>
          `).join('')}
        </div>
      </section>

      <section class="section-block" aria-labelledby="artifacts-heading">
        <div class="section-head">
          <h2 id="artifacts-heading">Release artifacts</h2>
          <a href="https://github.com/jixoai/models-json/releases/latest">Latest release →</a>
        </div>
        <div class="artifact-grid">
          ${RELEASE_ASSETS.map((asset) => `
            <a class="artifact-card" href="${RELEASE_BASE}/${asset.name}">
              <strong>${escapeHtml(asset.label)}</strong>
              <span>${escapeHtml(asset.note)}</span>
            </a>
          `).join('')}
        </div>
      </section>

      <section class="section-block data-note" aria-labelledby="data-heading">
        <h2 id="data-heading">No 14 MB blocking download</h2>
        <p>
          The site is built from the committed snapshot into static, cacheable files. The home page loads only
          this small metadata file; search loads a compact index; a model page loads one detail shard.
          Nothing calls an API at runtime.
        </p>
        <dl class="payload-list">
          <div><dt>catalog-meta.json</dt><dd>${formatBytes(payloads.metaBytes)}</dd></div>
          <div><dt>search-index.json</dt><dd>${formatBytes(payloads.searchIndexBytes)}</dd></div>
          <div><dt>one detail shard</dt><dd>${formatBytes(payloads.detailChunkMinBytes)}–${formatBytes(payloads.detailChunkMaxBytes)} (${payloads.detailChunkCount || 32} shards)</dd></div>
          <div><dt>full dist/models.json</dt><dd>never sent to the browser</dd></div>
        </dl>
      </section>
    </div>
  `;

  const form = root.querySelector('[data-home-search]');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const q = String(data.get('q') || '').trim();
      navigate(searchPath({ q }));
    });
  }
}
