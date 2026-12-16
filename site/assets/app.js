// Site entry point: static-entry History API router plus hash model deep
// links. See lib/routes.mjs for the routing contract.

import { parseRoute, canonicalForRoute, titleForRoute, modelPath } from './lib/routes.mjs';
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
let lastHandledHref = null;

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

function currentHref() {
  return location.pathname + location.search + location.hash;
}

function updateChrome(route, meta) {
  document.title = titleForRoute(route, meta);
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute('href', canonicalForRoute(route));
  const path = location.pathname.replace(/\/+$/, '');
  const browseActive = route.name === 'search' && path === '/models';
  const searchActive = (route.name === 'search' && !browseActive) || route.name === 'detail';
  for (const link of document.querySelectorAll('[data-nav]')) {
    const key = link.getAttribute('data-nav');
    const active = (key === 'search' && searchActive)
      || (key === 'browse' && browseActive)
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
    // Compatibility: a legacy path-style /models/<provider>/<id> document is
    // served by 404.html; once it loads, upgrade the URL to the 200 hash form
    // so a refresh/share uses the canonical route.
    if (route.name === 'detail' && !location.hash && location.pathname.startsWith('/models/')) {
      history.replaceState({ route: modelPath(route.provider, route.id) }, '', modelPath(route.provider, route.id));
      lastHandledHref = currentHref();
    }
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
    if (retry) retry.addEventListener('click', () => handleLocation(true));
  }
}

function handleLocation(force = false) {
  const href = currentHref();
  if (!force && href === lastHandledHref) return;
  lastHandledHref = href;
  renderRoute(parseRoute(location.pathname, location.search, location.hash));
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
  handleLocation(true);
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
  handleLocation();
  navigatingFromPop = false;
});

// Manual hash edits and plain `#/...` anchors do not go through navigate().
window.addEventListener('hashchange', () => {
  if (navigatingFromPop || !location.hash.startsWith('#/')) return;
  handleLocation();
});

// Expose a tiny hook for the browser smoke test without affecting the UI.
window.__modelsJsonSite = {
  navigate,
  currentRoute: () => parseRoute(location.pathname, location.search, location.hash),
};

handleLocation(true);
