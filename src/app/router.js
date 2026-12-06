import { ROUTES, getRouteById } from './routes.js';

/**
 * Offline-safe hash router (`#/dashboard`, `#/daily-trips`, etc.).
 */
export function createRouter(onRouteChange) {
  function parseHash() {
    const raw = window.location.hash.replace(/^#\/?/, '').trim();
    const matched = ROUTES.find((r) => r.id === raw);
    return matched ? matched.id : 'dashboard';
  }

  function navigate(routeId) {
    const route = getRouteById(routeId);
    const targetHash = `#/${route.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      onRouteChange(route);
    }
  }

  function start() {
    window.addEventListener('hashchange', () => {
      onRouteChange(getRouteById(parseHash()));
    });
    if (!window.location.hash) {
      window.location.replace('#/dashboard');
    }
    onRouteChange(getRouteById(parseHash()));
  }

  return { navigate, start, getCurrentRoute: () => getRouteById(parseHash()) };
}
