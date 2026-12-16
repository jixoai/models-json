// Route parsing/building shared by the browser app and Node tests.
//
// Routing choice: static 200 entry points for home/search/calculator, plus a
// hash route for model details:
//   /                              (200 home)
//   /search/?q=...                 (200 static search)
//   /models/                       (200 static browse/search)
//   /calculator/?model=...         (200 static calculator)
//   /#/models/<provider>/<id>      (200 home document + client hash route)
//   /404.html                      (fallback for unknown/legacy paths)
//
// GitHub Pages has no server rewrites. A path-style /models/<provider>/<id>
// document would return HTTP 404, so canonical model links use the hash form,
// which loads the 200 home document and renders client-side. The older path
// form is still parsed (and upgraded to the hash form by the app) so existing
// links keep working, but it is not canonical.
// Model ids may contain "/" (e.g. MiniMaxAI/MiniMax-M3); the remaining path
// segments after the provider are joined back into the id.

function parsePath(pathname, params) {
  let clean = pathname || '/';
  // Collapse duplicate trailing slashes without touching an id segment.
  clean = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  if (clean === '' || clean === '/') return { name: 'home', params };
  if (clean === '/search' || clean === '/models') return { name: 'search', params };
  if (clean === '/calculator') return { name: 'calculator', params };
  if (clean.startsWith('/models/')) {
    const parts = clean.slice('/models/'.length).split('/').filter((part) => part !== '');
    if (parts.length >= 2) {
      let provider;
      let id;
      try {
        provider = decodeURIComponent(parts[0]);
        id = parts.slice(1).map((part) => decodeURIComponent(part)).join('/');
      } catch {
        return { name: 'not-found', params };
      }
      if (provider && id) return { name: 'detail', provider, id, params };
    }
    return { name: 'search', params };
  }
  return { name: 'not-found', params };
}

function parseHash(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#/')) return null;
  const raw = hash.slice(1);
  const queryIndex = raw.indexOf('?');
  const pathname = queryIndex === -1 ? raw : raw.slice(0, queryIndex);
  const query = queryIndex === -1 ? '' : raw.slice(queryIndex + 1);
  return { pathname, params: new URLSearchParams(query) };
}

/**
 * Parse a route from a static pathname/search, or from a hash route when the
 * hash begins with "#/". Hash routes take precedence because they are the
 * canonical model deep-link form.
 */
export function parseRoute(pathname, search = '', hash = '') {
  const hashRoute = parseHash(hash);
  if (hashRoute) return parsePath(hashRoute.pathname, hashRoute.params);
  return parsePath(pathname, new URLSearchParams(search));
}

/** Canonical, 200-safe model URL: hash route on the home document. */
export function modelPath(provider, id) {
  const providerPath = encodeURIComponent(String(provider));
  const idPath = String(id)
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return '/#/models/' + providerPath + '/' + idPath;
}

/** Legacy path-style URL, still parsed for old links and 404 fallback. */
export function modelStaticPath(provider, id) {
  const providerPath = encodeURIComponent(String(provider));
  const idPath = String(id)
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return '/models/' + providerPath + '/' + idPath;
}

export function searchPath({ q = '', provider = '', kind = '' } = {}) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (provider) params.set('provider', provider);
  if (kind) params.set('kind', kind);
  const query = params.toString();
  return '/search/' + (query ? '?' + query : '');
}

export function calculatorPath(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return '/calculator/' + (query ? '?' + query : '');
}

export function canonicalForRoute(route, origin = 'https://models.jixoai.com') {
  if (route.name === 'home') return origin + '/';
  if (route.name === 'search') {
    const q = route.params?.get('q') || '';
    const provider = route.params?.get('provider') || '';
    const kind = route.params?.get('kind') || '';
    return origin + searchPath({ q, provider, kind });
  }
  if (route.name === 'calculator') return origin + '/calculator/';
  if (route.name === 'detail') return origin + modelPath(route.provider, route.id);
  return origin + '/';
}

export function titleForRoute(route) {
  if (route.name === 'home') return 'models-json — public AI model catalog snapshot';
  if (route.name === 'search') {
    const q = route.params?.get('q');
    return (q ? 'Search “' + q + '”' : 'Search models') + ' — models-json';
  }
  if (route.name === 'calculator') return 'Token price calculator — models-json';
  if (route.name === 'detail') return route.provider + '/' + route.id + ' — models-json';
  return 'Page not found — models-json';
}
