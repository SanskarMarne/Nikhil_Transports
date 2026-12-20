let activeRegistration = null;
let reloadScheduled = false;
let userTriggeredUpdate = false;

/**
 * Register the offline app-shell Service Worker using relative paths for GitHub Pages compatibility.
 * @param {{ onUpdateAvailable?: (registration: ServiceWorkerRegistration) => void }} [callbacks]
 */
export async function registerAppServiceWorker(callbacks = {}) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { supported: false, registered: false, registration: null };
  }

  try {
    const hadController = Boolean(navigator.serviceWorker.controller);
    const registration = await navigator.serviceWorker.register('./service-worker.js', {
      scope: './',
      updateViaCache: 'none'
    });
    activeRegistration = registration;

    if (registration.waiting && navigator.serviceWorker.controller) {
      callbacks.onUpdateAvailable?.(registration);
    }

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          callbacks.onUpdateAvailable?.(registration);
        }
      });
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && userTriggeredUpdate && !reloadScheduled && typeof window !== 'undefined') {
        reloadScheduled = true;
        window.location.reload();
      }
    });

    return { supported: true, registered: true, registration };
  } catch (err) {
    console.warn('Service worker registration failed:', err);
    return { supported: true, registered: false, registration: null };
  }
}

export async function checkForAppUpdate() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      updated: false,
      offline: true,
      message: 'Offline Mode active: skipped online update check. Local billing & PDFs continue working.'
    };
  }

  if (!activeRegistration) {
    return { updated: false, message: 'Service Worker is not active in this browser context.' };
  }

  try {
    await activeRegistration.update();
    if (activeRegistration.waiting) {
      userTriggeredUpdate = true;
      activeRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      return {
        updated: true,
        message: 'App update ready and activating. Your local IndexedDB data remains intact.'
      };
    }
    return { updated: false, message: 'You are already running the latest cached version.' };
  } catch {
    return {
      updated: false,
      failed: true,
      message: 'Update check could not complete. Keeping existing cached app version safely.'
    };
  }
}
