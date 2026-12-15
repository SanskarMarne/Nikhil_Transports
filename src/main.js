import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';

import { getDatabase } from './database/db.js';
import { createRepositories } from './repositories/index.js';
import { createAssetService } from './services/assets/assetService.js';
import { createBusinessProfileService } from './services/master/businessProfileService.js';
import { createCompanyService } from './services/master/companyService.js';
import { createVehicleService } from './services/master/vehicleService.js';
import { createDailyTripService } from './services/trips/dailyTripService.js';
import { createPaymentLedgerService } from './services/payments/paymentLedgerService.js';
import { createTripReportService } from './services/trips/tripReportService.js';
import { createInvoiceNumberService } from './services/billing/invoiceNumberService.js';
import { createBillFoundationService } from './services/billing/billFoundationService.js';
import { createLocalBillService } from './services/billing/localBillService.js';
import { createMonthlyBillService } from './services/billing/monthlyBillService.js';
import { createBillPdfService } from './services/pdf/billPdfService.js';
import { createFolderService } from './services/folders/folderService.js';
import { createAppShell } from './app/navigation.js';
import { createRouter } from './app/router.js';
import { registerAppServiceWorker } from './services/pwa/swRegister.js';
import { renderDashboardPage } from './pages/dashboardPage.js';
import { renderBillManagementPage } from './pages/billManagementPage.js';
import { renderLocalBillPage } from './pages/localBillPage.js';
import { renderMonthlyBillPage } from './pages/monthlyBillPage.js';
import { renderAllBillsPage } from './pages/allBillsPage.js';
import { renderFoldersPage } from './pages/foldersPage.js';
import { renderDailyTripsPage } from './pages/dailyTripsPage.js';
import { renderCompaniesPage } from './pages/companiesPage.js';
import { renderVehiclesPage } from './pages/vehiclesPage.js';
import { renderSettingsPage } from './pages/settingsPage.js';
import { renderPlaceholderPage } from './pages/placeholderPage.js';
import { showToast } from './components/toast.js';
import { getUserFriendlyErrorMessage } from './utils/errors.js';
import { clearElement, el } from './utils/sanitize.js';

async function bootstrap() {
  const rootEl = document.getElementById('app');
  if (!rootEl) {
    throw new Error('Application mount element "#app" not found.');
  }

  window.addEventListener('error', (event) => {
    showToast(getUserFriendlyErrorMessage(event.error || event.message), 'error');
  });

  window.addEventListener('unhandledrejection', (event) => {
    showToast(getUserFriendlyErrorMessage(event.reason), 'error');
  });

  // Initialize local IndexedDB, repositories, and Phase 2 services.
  await getDatabase();
  const repos = createRepositories();
  const assetService = createAssetService({ repos });
  const companyService = createCompanyService({ repos });
  const businessProfileService = createBusinessProfileService({ repos, assetService });
  const invoiceNumberService = createInvoiceNumberService({ repos });
  const billFoundationService = createBillFoundationService({
    repos,
    invoiceNumberService,
    businessProfileService,
    companyService
  });
  const localBillService = createLocalBillService({ repos, billFoundationService });
  const monthlyBillService = createMonthlyBillService({ repos, billFoundationService });
  const billPdfService = createBillPdfService({ repos, billFoundationService });
  const folderService = createFolderService({ repos });

  const services = {
    assetService,
    businessProfileService,
    companyService,
    vehicleService: createVehicleService({ repos }),
    dailyTripService: createDailyTripService({ repos }),
    paymentLedgerService: createPaymentLedgerService({ repos }),
    tripReportService: createTripReportService({ repos }),
    invoiceNumberService,
    billFoundationService,
    localBillService,
    monthlyBillService,
    billPdfService,
    folderService
  };

  let deferredInstallPrompt = null;
  let swStatus = { supported: false, registered: false, registration: null };
  let activePageCleanup = null;

  const shell = createAppShell(rootEl, {
    onNavigate: (routeId, params) => router.navigate(routeId, params),
    onInstallClick: async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        showToast('Nikhil Transports installed on this device.', 'success');
      }
      deferredInstallPrompt = null;
      shell.setInstallAvailable(false);
    }
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    shell.setInstallAvailable(true);
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    shell.setInstallAvailable(false);
    showToast('App installed successfully. Works offline.', 'success');
  });

  async function renderCurrentRoute(route) {
    if (typeof activePageCleanup === 'function') {
      activePageCleanup();
      activePageCleanup = null;
    }

    shell.setRoute(route);
    const pageContainer = shell.getPageContainer();
    const context = {
      repos,
      services,
      route,
      navigate: (id, params) => router.navigate(id, params),
      swStatus
    };

    try {
      let maybeCleanup = null;
      if (route.id === 'dashboard') {
        maybeCleanup = await renderDashboardPage(pageContainer, context);
      } else if (route.id === 'bills') {
        maybeCleanup = await renderBillManagementPage(pageContainer, context);
      } else if (route.id === 'local-bill') {
        maybeCleanup = await renderLocalBillPage(pageContainer, context);
      } else if (route.id === 'monthly-bill') {
        maybeCleanup = await renderMonthlyBillPage(pageContainer, context);
      } else if (route.id === 'all-bills') {
        maybeCleanup = await renderAllBillsPage(pageContainer, context);
      } else if (route.id === 'folders') {
        maybeCleanup = await renderFoldersPage(pageContainer, context);
      } else if (route.id === 'daily-trips') {
        maybeCleanup = await renderDailyTripsPage(pageContainer, context);
      } else if (route.id === 'companies') {
        maybeCleanup = await renderCompaniesPage(pageContainer, context);
      } else if (route.id === 'vehicles') {
        maybeCleanup = await renderVehiclesPage(pageContainer, context);
      } else if (route.id === 'settings') {
        maybeCleanup = await renderSettingsPage(pageContainer, context);
      } else {
        renderPlaceholderPage(pageContainer, route, context);
      }

      if (typeof maybeCleanup === 'function') {
        activePageCleanup = maybeCleanup;
      }
    } catch (err) {
      showToast(getUserFriendlyErrorMessage(err), 'error');
    }
  }

  const router = createRouter(renderCurrentRoute);
  router.start();

  swStatus = await registerAppServiceWorker({
    onUpdateAvailable: () => {
      showToast('A new app version is cached. Reload when convenient to update.', 'info', 8000);
    }
  });
  shell.setServiceWorkerReady(swStatus.registered);
  if (router.getCurrentRoute().id === 'dashboard') {
    await renderCurrentRoute(router.getCurrentRoute());
  }
}

bootstrap().catch((err) => {
  const rootEl = document.getElementById('app');
  if (rootEl) {
    clearElement(rootEl);
    rootEl.appendChild(
      el('div', { className: 'alert-box alert-box--danger' }, [
        el('strong', { text: 'Startup Error: ' }),
        el('span', { text: getUserFriendlyErrorMessage(err) })
      ])
    );
  }
});
