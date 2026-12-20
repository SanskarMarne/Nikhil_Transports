import { ROUTES } from '../app/routes.js';
import { checkDatabaseHealth } from '../database/db.js';
import { DB_NAME, DB_VERSION } from '../database/schema.js';
import {
  formatBytes,
  getStorageStatus,
  requestPersistentStorage
} from '../services/pwa/storageManager.js';
import { getTodayLocalDateString, formatDisplayDate } from '../utils/dates.js';
import { formatINR } from '../utils/money.js';
import { el, clearElement } from '../utils/sanitize.js';
import { showToast } from '../components/toast.js';

export async function renderDashboardPage(container, context) {
  const { repos, services, navigate, swStatus } = context;

  clearElement(container);

  const header = el('div', { className: 'section-header' }, [
    el('div', {}, [
      el('h2', { className: 'section-title', text: 'Nikhil Transports — Local Control Center' }),
      el('p', {
        className: 'section-subtitle',
        text: `Device date: ${formatDisplayDate(getTodayLocalDateString())} · Version 1 Local-Only Mode`
      })
    ]),
    el('div', { className: 'table-actions' }, [
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Bill Management',
        attrs: { type: 'button' },
        on: { click: () => navigate('bills') }
      }),
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Daily Trips',
        attrs: { type: 'button' },
        on: { click: () => navigate('daily-trips') }
      }),
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Manage Companies',
        attrs: { type: 'button' },
        on: { click: () => navigate('companies') }
      }),
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Manage Vehicles',
        attrs: { type: 'button' },
        on: { click: () => navigate('vehicles') }
      }),
      el('button', {
        className: 'btn btn-sm',
        text: 'Business Settings',
        attrs: { type: 'button' },
        on: { click: () => navigate('settings') }
      })
    ])
  ]);

  const localOnlyBanner = el('div', { className: 'alert-box alert-box--info' }, [
    el('strong', { text: 'Local-Only Device Database: ' }),
    el('span', {
      text: 'All business records, assets, bills, and backups are stored locally in IndexedDB. Changes do not sync automatically between Windows and Android.'
    })
  ]);

  const [deviceId, storageStatus, dbHealth, companies, vehicles, bills, tripFiles, trips, profile] =
    await Promise.all([
      repos.settings.getSetting('device_id', 'Uninitialized'),
      getStorageStatus(),
      checkDatabaseHealth(),
      repos.companies.getAll(),
      repos.vehicles.getAll(),
      repos.bills.getAll(),
      repos.dailyTripFiles.getAll(),
      repos.trips.getAll(),
      services.businessProfileService.getProfile()
    ]);

  const activeCompanies = companies.filter((c) => c.is_active !== false).length;
  const activeVehicles = vehicles.filter((v) => v.is_active !== false).length;
  const localPendingPaise = trips
    .filter((t) => t.company_type_snapshot === 'LOCAL')
    .reduce((sum, t) => sum + Math.max(0, t.charges_paise - (t.paid_amount_paise || 0)), 0);
  const completion = services.businessProfileService.getProfileCompletionStatus(profile);

  const persistenceLabel = storageStatus.persisted
    ? 'Granted (Protected)'
    : 'Standard (Not Persisted)';
  const quotaText = storageStatus.quotaBytes
    ? `${formatBytes(storageStatus.usageBytes)} used of ${formatBytes(storageStatus.quotaBytes)} (${storageStatus.usagePercent}%)`
    : 'Quota telemetry unavailable in this browser';

  const persistBtn = el('button', {
    className: 'btn btn-sm',
    text: storageStatus.persisted ? 'Persistent Storage Active' : 'Request Persistent Storage',
    attrs: { type: 'button', disabled: storageStatus.persisted || !storageStatus.supported },
    on: {
      click: async () => {
        const granted = await requestPersistentStorage();
        if (granted) {
          showToast('Persistent browser storage granted.', 'success');
        } else {
          showToast(
            'Browser declined persistent storage for now. Keep regular encrypted backups.',
            'info'
          );
        }
        await renderDashboardPage(container, context);
      }
    }
  });

  const cards = el('div', { className: 'card-grid' }, [
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Active Companies' }),
      el('p', { className: 'card-value', text: String(activeCompanies) }),
      el('p', {
        className: 'card-meta',
        text: `${companies.length} total (${companies.length - activeCompanies} inactive)`
      }),
      el('div', { attrs: { style: 'margin-top: 10px;' } }, [
        el('button', {
          className: 'btn btn-sm',
          text: 'Open Companies',
          attrs: { type: 'button' },
          on: { click: () => navigate('companies') }
        })
      ])
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Active Vehicles' }),
      el('p', { className: 'card-value', text: String(activeVehicles) }),
      el('p', {
        className: 'card-meta',
        text: `${vehicles.length} total (${vehicles.length - activeVehicles} inactive)`
      }),
      el('div', { attrs: { style: 'margin-top: 10px;' } }, [
        el('button', {
          className: 'btn btn-sm',
          text: 'Open Vehicles',
          attrs: { type: 'button' },
          on: { click: () => navigate('vehicles') }
        })
      ])
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Business Profile' }),
      el('p', {
        className: 'card-value',
        text: `${completion.completedCount}/${completion.totalCount} Complete`
      }),
      el('p', {
        className: 'card-meta',
        text: completion.isComplete
          ? 'Ready for bills (details, bank, logo & stamp set).'
          : `Missing: ${completion.checks
              .filter((c) => !c.done)
              .map((c) => c.label)
              .join(', ')}`
      }),
      el('div', { attrs: { style: 'margin-top: 10px;' } }, [
        el('button', {
          className: 'btn btn-sm',
          text: 'Open Settings',
          attrs: { type: 'button' },
          on: { click: () => navigate('settings') }
        })
      ])
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Daily Trips & Pending' }),
      el('p', {
        className: 'card-value',
        text: `${trips.length} Trips (${tripFiles.length} Files)`
      }),
      el('p', {
        className: 'card-meta',
        text: `Local Pending: ${formatINR(localPendingPaise)}`
      }),
      el('div', { attrs: { style: 'margin-top: 10px;' } }, [
        el('button', {
          className: 'btn btn-sm',
          text: 'Open Daily Trips',
          attrs: { type: 'button' },
          on: { click: () => navigate('daily-trips') }
        })
      ])
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'IndexedDB & Offline PWA' }),
      el('p', {
        className: 'card-value',
        text: swStatus.registered ? `v${DB_VERSION} · Offline Ready` : `Schema v${DB_VERSION}`
      }),
      el('p', {
        className: 'card-meta',
        text: `${DB_NAME} · ${bills.length} Bills · ${
          dbHealth.healthy
            ? `${dbHealth.expectedStoreCount}/${dbHealth.expectedStoreCount} Stores Healthy`
            : 'Attention: Storage Issue Detected'
        }`
      }),
      el('p', { className: 'card-meta', text: `${persistenceLabel} · ${quotaText}` }),
      el('p', { className: 'card-meta', text: `Device ID: ${String(deviceId).slice(0, 14)}…` }),
      el('div', { attrs: { style: 'margin-top: 10px;' }, className: 'table-actions' }, [
        persistBtn,
        el('button', {
          className: 'btn btn-sm',
          text: 'Open Bills',
          attrs: { type: 'button' },
          on: { click: () => navigate('bills') }
        })
      ])
    ])
  ]);

  const moduleSectionTitle = el('h3', {
    className: 'section-title',
    text: 'Application Modules',
    attrs: { style: 'font-size: 1.05rem; margin: 8px 0 12px;' }
  });

  const actionGrid = el('div', { className: 'action-grid' });
  for (const route of ROUTES.filter((r) => r.id !== 'dashboard')) {
    actionGrid.appendChild(
      el(
        'button',
        {
          className: 'action-tile',
          attrs: { type: 'button' },
          on: { click: () => navigate(route.id) }
        },
        [
          el('span', { className: 'action-tile-title', text: `${route.label} (${route.phase})` }),
          el('span', { className: 'action-tile-desc', text: route.description })
        ]
      )
    );
  }

  container.append(header, localOnlyBanner, cards, moduleSectionTitle, actionGrid);
}
