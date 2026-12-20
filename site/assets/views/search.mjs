// Search route: client-side search over the build-time index.

import { modelPath } from '../lib/routes.mjs';
import { loadSearchIndex } from '../lib/data.mjs';
import { searchModels } from '../lib/search.mjs';
import {
  escapeHtml,
  formatCount,
  formatCurrency,
  formatContext,
} from '../lib/format.mjs';

const PAGE_SIZE = 100;

function resultHtml(model, providerNames) {
  const providerName = providerNames[model.provider] || model.provider;
  const pricing = model.pricing;
  const currency = pricing?.currency || 'USD';
  const priceHtml = pricing
    ? `<span class="price-pair">${formatCurrency(pricing.input, currency)} in · ${formatCurrency(pricing.output, currency)} out</span>` +
      `<span class="unit">per 1M tokens</span>`
    : '<span class="muted">No baseline price</span>';
  return `
    <a class="result-item" href="${modelPath(model.provider, model.id)}" data-link data-result>
      <div class="result-main">
        <div class="result-title">
          <strong>${escapeHtml(model.displayName)}</strong>
          <span class="badge kind-${escapeHtml(model.kind)}">${escapeHtml(model.kind)}</span>
          ${pricing && pricing.tierCount ? `<span class="badge subtle">${pricing.tierCount} tier${pricing.tierCount === 1 ? '' : 's'}</span>` : ''}
        </div>
        <div class="result-sub">
          <span>${escapeHtml(providerName)}</span>
          <span class="sep">/</span>
          <span class="mono">${escapeHtml(model.provider)}/${escapeHtml(model.id)}</span>
          ${model.family ? `<span class="sep">/</span><span>${escapeHtml(model.family)}</span>` : ''}
        </div>
      </div>
      <div class="result-meta">
        <span>${escapeHtml(formatContext(model.contextWindow))}</span>
        <span>${escapeHtml(model.releaseDate || 'no release date')}</span>
        <span class="result-price">${priceHtml}</span>
      </div>
    </a>
  `;
}

export async function renderSearch({ root, route, meta, navigate, isCurrent }) {
  const params = route.params;
  const state = {
    q: params.get('q') || '',
    provider: params.get('provider') || '',
    kind: params.get('kind') || '',
    limit: PAGE_SIZE,
    active: -1,
    total: 0,
    results: [],
  };
  const providerNames = {};
  for (const provider of meta.providers) providerNames[provider.id] = provider.name;
  const providerOptions = [...meta.providers]
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((provider) => `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)} · ${escapeHtml(provider.id)}</option>`)
    .join('');
  const kindOptions = (meta.taxonomy?.kinds || [])
    .map((entry) => `<option value="${escapeHtml(entry.kind)}">${escapeHtml(entry.kind)} (${formatCount(meta.counts.kinds[entry.kind] || 0)})</option>`)
    .join('');

  root.innerHTML = `
    <div class="page search-page">
      <header class="page-head">
        <p class="eyebrow">Search · ${formatCount(meta.counts.models)} models</p>
        <h1>Find a model</h1>
        <p class="lede">Search by display name, provider, model id, or family. Results filter instantly in your browser; the query and filters live in the URL.</p>
      </header>
      <form class="search-controls" data-search-form role="search">
        <div class="field grow">
          <label for="search-input">Query</label>
          <input id="search-input" name="q" type="search" value="${escapeHtml(state.q)}" placeholder="e.g. claude, deepseek, qwen coder" autocomplete="off" spellcheck="false">
        </div>
        <div class="field">
          <label for="provider-filter">Provider</label>
          <select id="provider-filter" name="provider">
            <option value="">All providers</option>
            ${providerOptions}
          </select>
        </div>
        <div class="field">
          <label for="kind-filter">Kind</label>
          <select id="kind-filter" name="kind">
            <option value="">All kinds</option>
            ${kindOptions}
          </select>
        </div>
        <button class="button ghost" type="button" data-reset>Reset</button>
      </form>
      <div class="search-meta">
        <p class="search-status" id="search-status" role="status" aria-live="polite"></p>
        <p class="keyboard-hint"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Enter</kbd> open · <kbd>Esc</kbd> clear query</p>
      </div>
      <div class="loading-state" id="search-loading" role="status"><span class="spinner" aria-hidden="true"></span><span>Loading search index…</span></div>
      <div id="search-results" class="result-list" aria-label="Search results"></div>
      <div class="load-more-row"><button class="button" type="button" id="load-more" hidden>Load more results</button></div>
    </div>
  `;

  const input = root.querySelector('#search-input');
  const providerFilter = root.querySelector('#provider-filter');
  const kindFilter = root.querySelector('#kind-filter');
  const status = root.querySelector('#search-status');
  const resultsEl = root.querySelector('#search-results');
  const loadingEl = root.querySelector('#search-loading');
  const loadMore = root.querySelector('#load-more');
  providerFilter.value = state.provider;
  kindFilter.value = state.kind;

  let index;
  try {
    index = await loadSearchIndex();
  } catch (error) {
    loadingEl.outerHTML = `<div class="error-state" role="alert"><p>Could not load the search index: ${escapeHtml(error.message)}</p></div>`;
    return;
  }
  if (!isCurrent()) return;
  loadingEl.hidden = true;

  function updateUrl() {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.provider) params.set('provider', state.provider);
    if (state.kind) params.set('kind', state.kind);
    const query = params.toString();
    const base = location.pathname.replace(/\/+$/, '') === '/models' ? '/models/' : '/search/';
    history.replaceState({}, '', base + (query ? '?' + query : ''));
  }

  function clearActive() {
    for (const item of resultsEl.querySelectorAll('.result-item.is-active')) item.classList.remove('is-active');
    state.active = -1;
  }

  function setActive(indexToActivate) {
    const items = resultsEl.querySelectorAll('.result-item');
    if (!items.length) return;
    state.active = Math.max(0, Math.min(items.length - 1, indexToActivate));
    items.forEach((item, itemIndex) => item.classList.toggle('is-active', itemIndex === state.active));
    items[state.active].scrollIntoView({ block: 'nearest' });
  }

  function renderResults({ keepActive = false } = {}) {
    const result = searchModels(index.models, {
      q: state.q,
      provider: state.provider,
      kind: state.kind,
      providerNames,
      limit: state.limit,
    });
    state.total = result.total;
    state.results = result.results;
    if (!keepActive) clearActive();
    resultsEl.innerHTML = result.results.map((model) => resultHtml(model, providerNames)).join('');
    const activeItems = resultsEl.querySelectorAll('.result-item');
    if (state.active >= 0 && state.active < activeItems.length) {
      activeItems[state.active].classList.add('is-active');
    }
    const queryLabel = state.q ? `for “${state.q}”` : 'in the catalog';
    status.textContent = result.total === 0
      ? 'No models match ' + queryLabel + (state.provider || state.kind ? ' with these filters' : '') + '.'
      : 'Showing ' + formatCount(result.results.length) + ' of ' + formatCount(result.total) + ' models ' + queryLabel + '.';
    loadMore.hidden = result.results.length >= result.total;
    if (result.total === 0) {
      resultsEl.innerHTML = `
        <div class="empty-state">
          <h2>No matches</h2>
          <p>Try a shorter query, remove a filter, or browse all models.</p>
          <button class="button" type="button" data-clear-filters>Clear filters</button>
        </div>
      `;
      const clear = resultsEl.querySelector('[data-clear-filters]');
      if (clear) clear.addEventListener('click', resetFilters);
    }
    updateUrl();
  }

  function resetFilters() {
    state.q = '';
    state.provider = '';
    state.kind = '';
    state.limit = PAGE_SIZE;
    input.value = '';
    providerFilter.value = '';
    kindFilter.value = '';
    renderResults();
  }

  let debounce;
  input.addEventListener('input', () => {
    state.q = input.value;
    state.limit = PAGE_SIZE;
    clearTimeout(debounce);
    debounce = setTimeout(() => renderResults(), 120);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(state.active + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(state.active <= 0 ? 0 : state.active - 1);
    } else if (event.key === 'Enter') {
      if (state.results.length > 0) {
        event.preventDefault();
        const target = state.active >= 0 ? state.results[state.active] : state.results[0];
        navigate(modelPath(target.provider, target.id));
      }
    } else if (event.key === 'Escape') {
      input.value = '';
      state.q = '';
      state.limit = PAGE_SIZE;
      renderResults();
    }
  });

  for (const select of [providerFilter, kindFilter]) {
    select.addEventListener('change', () => {
      state.provider = providerFilter.value;
      state.kind = kindFilter.value;
      state.limit = PAGE_SIZE;
      renderResults();
    });
  }

  root.querySelector('[data-search-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    state.q = input.value;
    state.limit = PAGE_SIZE;
    renderResults();
  });

  root.querySelector('[data-reset]').addEventListener('click', resetFilters);
  loadMore.addEventListener('click', () => {
    state.limit += PAGE_SIZE;
    renderResults({ keepActive: true });
  });

  renderResults();
}
