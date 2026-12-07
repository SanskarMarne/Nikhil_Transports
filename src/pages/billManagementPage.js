import { clearElement, el } from '../utils/sanitize.js';
import { formatDisplayDate } from '../utils/dates.js';

export async function renderBillManagementPage(container, context) {
  const { services, navigate } = context;
  const stats = await services.billFoundationService.getBillStatistics();

  clearElement(container);

  const header = el('div', { className: 'section-header' }, [
    el('div', {}, [
      el('h2', { className: 'section-title', text: 'Bill Management' }),
      el('p', {
        className: 'section-subtitle',
        text: 'Create, search, and organise Local & Monthly Bills stored locally in IndexedDB.'
      })
    ]),
    el('div', { className: 'table-actions' }, [
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Create Local Bill',
        attrs: { type: 'button' },
        on: { click: () => navigate('local-bill') }
      }),
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Create Monthly Bill',
        attrs: { type: 'button' },
        on: { click: () => navigate('monthly-bill') }
      }),
      el('button', {
        className: 'btn btn-sm',
        text: 'All Bills & Search',
        attrs: { type: 'button' },
        on: { click: () => navigate('all-bills') }
      })
    ])
  ]);

  const stageBanner = el('div', { className: 'alert-box alert-box--info' }, [
    el('strong', { text: 'Phase 4 Stage 1 Foundation Ready: ' }),
    el('span', {
      text: 'Bill database stores, continuous invoice numbering, folder links, and immutable invoice snapshots are active. Full Local Bill, Monthly Bill, and PDF generation will be enabled in subsequent stages.'
    })
  ]);

  // Bill Statistics Cards
  const statsGrid = el('div', { className: 'card-grid' }, [
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Total Bills Generated' }),
      el('p', { className: 'card-value', text: String(stats.totalBills) }),
      el('p', {
        className: 'card-meta',
        text: `${stats.issuedBillsCount} Issued · ${stats.draftBillsCount} Drafts`
      })
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Local Bills' }),
      el('p', { className: 'card-value', text: String(stats.localBillsCount) }),
      el('p', { className: 'card-meta', text: 'Single-page A4 manual transport invoices' })
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Monthly Bills' }),
      el('p', { className: 'card-value', text: String(stats.monthlyBillsCount) }),
      el('p', {
        className: 'card-meta',
        text: `${stats.activeMonthlyCompaniesCount} active MONTHLY companies available`
      })
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Latest Invoice Number' }),
      el('p', {
        className: 'card-value',
        text: stats.latestInvoiceNumber || 'None issued yet'
      }),
      el('p', {
        className: 'card-meta',
        text: stats.latestInvoiceDate
          ? `Issued date: ${formatDisplayDate(stats.latestInvoiceDate)}`
          : `Next invoice preview: ${stats.nextInvoiceNumberPreview}`
      })
    ])
  ]);

  // Quick Bill Navigation Actions
  const actionsTitle = el('h3', {
    className: 'section-title',
    text: 'Billing Workflows',
    attrs: { style: 'font-size: 1.05rem; margin: 8px 0 12px;' }
  });

  const actionGrid = el('div', { className: 'action-grid', attrs: { style: 'margin-bottom: 20px;' } }, [
    el(
      'button',
      {
        className: 'action-tile',
        attrs: { type: 'button' },
        on: { click: () => navigate('local-bill') }
      },
      [
        el('span', { className: 'action-tile-title', text: 'Create Local Bill (Stage 2)' }),
        el('span', {
          className: 'action-tile-desc',
          text: 'Manual receiver & transportation rows using the Nikhil Transports A4 layout.'
        })
      ]
    ),
    el(
      'button',
      {
        className: 'action-tile',
        attrs: { type: 'button' },
        on: { click: () => navigate('monthly-bill') }
      },
      [
        el('span', { className: 'action-tile-title', text: 'Create Monthly Bill (Stage 3)' }),
        el('span', {
          className: 'action-tile-desc',
          text: 'Searchable COM-XXX | Company selector with linked Daily Trips & supporting pages.'
        })
      ]
    ),
    el(
      'button',
      {
        className: 'action-tile',
        attrs: { type: 'button' },
        on: { click: () => navigate('all-bills') }
      },
      [
        el('span', { className: 'action-tile-title', text: 'All Bills' }),
        el('span', {
          className: 'action-tile-desc',
          text: `View all ${stats.totalBills} saved bill(s) across folders and Unfiled.`
        })
      ]
    ),
    el(
      'button',
      {
        className: 'action-tile',
        attrs: { type: 'button' },
        on: { click: () => navigate('all-bills') }
      },
      [
        el('span', { className: 'action-tile-title', text: 'Search Bills' }),
        el('span', {
          className: 'action-tile-desc',
          text: 'Filter bills by invoice number, receiver/company, date range, or folder.'
        })
      ]
    )
  ]);

  // Sequence, Folder & Design Readiness Cards
  const configGrid = el('div', { className: 'card-grid' }, [
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Invoice Numbering' }),
      el('p', { className: 'card-value', text: stats.nextInvoiceNumberPreview }),
      el('p', {
        className: 'card-meta',
        text: `Prefix: "${stats.sequenceConfig.prefix}" · Continuous (No Yearly Reset)`
      }),
      el('div', { attrs: { style: 'margin-top: 10px;' } }, [
        el('button', {
          className: 'btn btn-sm',
          text: 'Configure Prefix in Settings',
          attrs: { type: 'button' },
          on: { click: () => navigate('settings') }
        })
      ])
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Bill Folders' }),
      el('p', { className: 'card-value', text: `${stats.folderCount} Folders` }),
      el('p', {
        className: 'card-meta',
        text: `${stats.unfiledCount} Unfiled bill(s)`
      }),
      el('div', { attrs: { style: 'margin-top: 10px;' } }, [
        el('button', {
          className: 'btn btn-sm',
          text: 'Open My Folders',
          attrs: { type: 'button' },
          on: { click: () => navigate('folders') }
        })
      ])
    ]),
    el('section', { className: 'card' }, [
      el('h3', { className: 'card-title', text: 'Approved Bill Format' }),
      el('p', { className: 'card-value', text: 'A4 Portrait' }),
      el('p', {
        className: 'card-meta',
        text: `Default background: ${stats.defaultBackgroundColor} (White) · Black-and-white ruled layout`
      })
    ])
  ]);

  container.append(header, stageBanner, statsGrid, actionsTitle, actionGrid, configGrid);
}
