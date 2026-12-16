// Route parsing/building shared by the browser app and Node tests.
//
// Routing choice: History API with static route files plus a 404.html
// fallback. GitHub Pages has no server rewrites, so:
//   - /search/, /models/ and /calculator/ are real directories with
//     index.html and load directly;
//   - /models/<provider>/<model id> has no static file, so GitHub Pages serves
//     /404.html (HTTP 404) and the client renders the detail route. Refresh,
//     direct load and back/forward all work; the only visible artifact is the
//     HTTP status for the fallback document.
// Model ids may contain "/" (e.g. MiniMaxAI/MiniMax-M3); the remaining path
// segments after the provider are joined back into the id.

export function parseRoute(pathname, search = '') {
  const params = new URLSearchParams(search);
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

export function modelPath(provider, id) {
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

export function titleForRoute(route, meta = null) {
  if (route.name === 'home') return 'models-json — public AI model catalog snapshot';
  if (route.name === 'search') {
    const q = route.params?.get('q');
    return (q ? 'Search “' + q + '”' : 'Search models') + ' — models-json';
  }
  if (route.name === 'calculator') return 'Token price calculator — models-json';
  if (route.name === 'detail') return route.provider + '/' + route.id + ' — models-json';
  return 'Page not found — models-json';
}
