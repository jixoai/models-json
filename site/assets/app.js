// Site entry point: History API router + chrome (title, canonical, nav).
// Every route is a client-rendered view over build-time static JSON.

import { parseRoute, canonicalForRoute, titleForRoute } from './lib/routes.mjs';
import { loadMeta } from './lib/data.mjs';
import { escapeHtml } from './lib/format.mjs';
import { renderHome } from './views/home.mjs';
import { renderSearch } from './views/search.mjs';
import { renderDetail } from './views/detail.mjs';
import { renderCalculator } from './views/calculator.mjs';
import { renderNotFound } from './views/not-found.mjs';

const root = document.getElementById('app');
const views = {
  home: renderHome,
  search: renderSearch,
  detail: renderDetail,
  calculator: renderCalculator,
  'not-found': renderNotFound,
};

let renderSerial = 0;
let navigatingFromPop = false;

function loadingHtml(label = 'Loading catalog…') {
  return '<div class="loading-state" role="status"><span class="spinner" aria-hidden="true"></span>' +
    '<span>' + escapeHtml(label) + '</span></div>';
}

function errorHtml(error) {
  return '<div class="error-state" role="alert">' +
    '<h1>Could not load this page</h1>' +
    '<p>' + escapeHtml(error?.message || String(error)) + '</p>' +
    '<p>Check that the site data files are present, then try again.</p>' +
    '<button class="button" type="button" data-retry>Retry</button>' +
    '</div>';
}

function updateChrome(route, meta) {
  document.title = titleForRoute(route, meta);
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute('href', canonicalForRoute(route));
  for (const link of document.querySelectorAll('[data-nav]')) {
    const key = link.getAttribute('data-nav');
    const active = (key === 'search' && (route.name === 'search' || route.name === 'detail'))
      || (key === 'calculator' && route.name === 'calculator')
      || (key === 'home' && route.name === 'home');
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

async function renderRoute(route) {
  const serial = ++renderSerial;
  const isCurrent = () => serial === renderSerial;
  try {
    const meta = await loadMeta();
    if (!isCurrent()) return;
    updateChrome(route, meta);
    root.innerHTML = loadingHtml(route.name === 'search' ? 'Loading search index…' : route.name === 'calculator' ? 'Loading calculator…' : 'Loading catalog…');
    const view = views[route.name] || views['not-found'];
    await view({
      root,
      route,
      meta,
      navigate,
      isCurrent,
    });
  } catch (error) {
    if (!isCurrent()) return;
    root.innerHTML = errorHtml(error);
    const retry = root.querySelector('[data-retry]');
    if (retry) retry.addEventListener('click', () => renderRoute(parseRoute(location.pathname, location.search)));
  }
}

export function navigate(target, options = {}) {
  const url = new URL(target, location.href);
  if (url.origin !== location.origin) {
    location.href = url.href;
    return;
  }
  const state = { route: url.pathname + url.search + url.hash };
  if (options.replace) history.replaceState(state, '', url.pathname + url.search + url.hash);
  else history.pushState(state, '', url.pathname + url.search + url.hash);
  if (!navigatingFromPop) window.scrollTo(0, 0);
  renderRoute(parseRoute(url.pathname, url.search));
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = event.target.closest('a[data-link]');
  if (!anchor) return;
  const url = new URL(anchor.href, location.href);
  if (url.origin !== location.origin) return;
  event.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});

window.addEventListener('popstate', () => {
  navigatingFromPop = true;
  renderRoute(parseRoute(location.pathname, location.search)).finally(() => {
    navigatingFromPop = false;
  });
});

// Expose a tiny hook for the browser smoke test without affecting the UI.
window.__modelsJsonSite = {
  navigate,
  currentRoute: () => parseRoute(location.pathname, location.search),
};

renderRoute(parseRoute(location.pathname, location.search));
