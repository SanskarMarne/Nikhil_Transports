import { ROUTES, MOBILE_QUICK_ROUTE_IDS } from './routes.js';
import { el, clearElement } from '../utils/sanitize.js';

/**
 * Build and manage the responsive PWA shell (desktop sidebar, mobile drawer, topbar, bottom bar).
 */
export function createAppShell(rootElement, { onNavigate, onInstallClick }) {
  let drawerOpen = false;
  let currentRouteId = 'dashboard';
  let canInstallPwa = false;
  let swReady = false;

  const sidebarEl = el('aside', {
    className: 'sidebar',
    attrs: { 'aria-label': 'Main navigation' }
  });
  const backdropEl = el('div', {
    className: 'drawer-backdrop',
    on: {
      click: () => setDrawerOpen(false)
    }
  });
  const topbarTitleEl = el('h1', { className: 'topbar-title', text: 'Dashboard' });
  const networkBadgeEl = el('span', { className: 'status-pill status-pill--info' });
  const installBtnEl = el('button', {
    className: 'btn btn-primary',
    text: 'Install App',
    attrs: { type: 'button', hidden: true },
    on: { click: () => onInstallClick?.() }
  });
  const mainContentEl = el('main', {
    className: 'page-content',
    attrs: { id: 'page-content', tabindex: '-1' }
  });
  const bottomNavEl = el('nav', {
    className: 'mobile-bottom-nav',
    attrs: { 'aria-label': 'Quick navigation' }
  });

  function setDrawerOpen(open) {
    drawerOpen = open;
    sidebarEl.classList.toggle('is-open', drawerOpen);
    backdropEl.classList.toggle('is-open', drawerOpen);
  }

  function renderSidebar() {
    clearElement(sidebarEl);

    const header = el('div', { className: 'sidebar-header' }, [
      el('div', {}, [
        el('p', { className: 'brand-title', text: 'Nikhil Transports' }),
        el('p', { className: 'brand-subtitle', text: 'Local Billing · Version 1' })
      ]),
      el('button', {
        className: 'sidebar-close-btn',
        text: '✕',
        attrs: { type: 'button', 'aria-label': 'Close navigation menu' },
        on: { click: () => setDrawerOpen(false) }
      })
    ]);

    const nav = el('nav', { className: 'sidebar-nav' });
    const sections = ['Overview', 'Billing & Trips', 'Master Data', 'System'];

    for (const sectionName of sections) {
      const sectionRoutes = ROUTES.filter((r) => r.section === sectionName);
      nav.appendChild(el('div', { className: 'nav-section-label', text: sectionName }));

      for (const route of sectionRoutes) {
        const isActive = route.id === currentRouteId;
        const children = [el('span', { text: route.label })];
        if (route.phase !== 'Phase 1' && route.phase !== 'Ready') {
          children.push(el('span', { className: 'nav-item-badge', text: route.phase }));
        }

        const btn = el(
          'button',
          {
            className: `nav-item ${isActive ? 'is-active' : ''}`.trim(),
            attrs: {
              type: 'button',
              'aria-current': isActive ? 'page' : false
            },
            on: {
              click: () => {
                setDrawerOpen(false);
                onNavigate(route.id);
              }
            }
          },
          children
        );
        nav.appendChild(btn);
      }
    }

    const footer = el('div', { className: 'sidebar-footer' }, [
      el('div', { text: 'Storage: Local IndexedDB' }),
      el('div', { text: swReady ? 'Offline Cache: Ready' : 'Offline Cache: Pending' })
    ]);

    sidebarEl.append(header, nav, footer);
  }

  function renderBottomNav() {
    clearElement(bottomNavEl);
    for (const id of MOBILE_QUICK_ROUTE_IDS) {
      const route = ROUTES.find((r) => r.id === id);
      if (!route) continue;
      const isActive = route.id === currentRouteId;
      bottomNavEl.appendChild(
        el('button', {
          className: `mobile-nav-btn ${isActive ? 'is-active' : ''}`.trim(),
          text: route.shortLabel,
          attrs: { type: 'button', 'aria-current': isActive ? 'page' : false },
          on: { click: () => onNavigate(route.id) }
        })
      );
    }
  }

  function updateNetworkIndicator() {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    networkBadgeEl.className = online
      ? 'status-pill status-pill--success'
      : 'status-pill status-pill--warning';
    networkBadgeEl.textContent = online ? 'Online (Local DB)' : 'Offline Mode';
  }

  const menuBtn = el('button', {
    className: 'menu-toggle-btn',
    text: '☰',
    attrs: { type: 'button', 'aria-label': 'Open navigation menu' },
    on: { click: () => setDrawerOpen(true) }
  });

  const topbar = el('header', { className: 'topbar' }, [
    el('div', { className: 'topbar-left' }, [menuBtn, topbarTitleEl]),
    el('div', { className: 'topbar-right' }, [networkBadgeEl, installBtnEl])
  ]);

  const mainArea = el('div', { className: 'main-area' }, [topbar, mainContentEl]);
  const shell = el('div', { className: 'app-shell' }, [
    backdropEl,
    sidebarEl,
    mainArea,
    bottomNavEl
  ]);

  clearElement(rootElement);
  rootElement.appendChild(shell);

  window.addEventListener('online', updateNetworkIndicator);
  window.addEventListener('offline', updateNetworkIndicator);
  updateNetworkIndicator();

  return {
    getPageContainer: () => mainContentEl,
    setRoute(route) {
      currentRouteId = route.id;
      topbarTitleEl.textContent = route.label;
      renderSidebar();
      renderBottomNav();
    },
    setInstallAvailable(available) {
      canInstallPwa = available;
      installBtnEl.hidden = !canInstallPwa;
    },
    setServiceWorkerReady(ready) {
      swReady = ready;
      renderSidebar();
    }
  };
}
