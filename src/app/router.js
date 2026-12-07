import { ROUTES, getRouteById } from './routes.js';

/**
 * Offline-safe hash router (`#/dashboard`, `#/local-bill?id=...`, etc.).
 */
export function createRouter(onRouteChange) {
  function parseHash() {
    const raw = window.location.hash.replace(/^#\/?/, '').trim();
    const [routePart, queryPart = ''] = raw.split('?');
    const matched = ROUTES.find((r) => r.id === routePart);
    const route = getRouteById(matched ? matched.id : 'dashboard');
    const params = Object.fromEntries(new URLSearchParams(queryPart));
    return { ...route, params };
  }

  function navigate(routeId, params = null) {
    const route = getRouteById(routeId);
    const query = params && Object.keys(params).length > 0 ? `?${new URLSearchParams(params)}` : '';
    const targetHash = `#/${route.id}${query}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      onRouteChange(parseHash());
    }
  }

  function start() {
    window.addEventListener('hashchange', () => {
      onRouteChange(parseHash());
    });
    if (!window.location.hash) {
      window.location.replace('#/dashboard');
    }
    onRouteChange(parseHash());
  }

  return { navigate, start, getCurrentRoute: parseHash };
}
