let activeRegistration = null;

/**
 * Register the offline app-shell Service Worker using relative paths for GitHub Pages compatibility.
 * @param {{ onUpdateAvailable?: (registration: ServiceWorkerRegistration) => void }} [callbacks]
 */
export async function registerAppServiceWorker(callbacks = {}) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { supported: false, registered: false, registration: null };
  }

  try {
    const registration = await navigator.serviceWorker.register('./service-worker.js', {
      scope: './',
      updateViaCache: 'none'
    });
    activeRegistration = registration;

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          callbacks.onUpdateAvailable?.(registration);
        }
      });
    });

    return { supported: true, registered: true, registration };
  } catch (err) {
    console.warn('Service worker registration failed:', err);
    return { supported: true, registered: false, registration: null };
  }
}

export async function checkForAppUpdate() {
  if (!activeRegistration) {
    return { updated: false, message: 'Service Worker is not active in this browser context.' };
  }
  try {
    await activeRegistration.update();
    if (activeRegistration.waiting) {
      activeRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      return { updated: true, message: 'Update downloaded. Reload the page to apply the latest version.' };
    }
    return { updated: false, message: 'You are already running the latest cached version.' };
  } catch {
    return { updated: false, message: 'Could not check for updates while offline.' };
  }
}
