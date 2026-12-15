import { clearElement, el } from '../utils/sanitize.js';
import { formatDisplayDate } from '../utils/dates.js';
import { formatINR } from '../utils/money.js';
import { showToast } from '../components/toast.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';
import {
  confirmAndDeleteBill,
  openBillViewModal,
  openMoveBillToFolderModal
} from '../components/billViewModal.js';

export async function renderBillManagementPage(container, context) {
  const { services, navigate } = context;
  const activeObjectUrls = [];

  const cleanupUrls = () => {
    while (activeObjectUrls.length > 0) {
      URL.revokeObjectURL(activeObjectUrls.pop());
    }
  };

  let searchQuery = '';
  let folderFilter = 'ALL';
  let statusFilter = 'ALL';
  let startDateFilter = '';
  let endDateFilter = '';

  async function render() {
    clearElement(container);

    const [stats, foldersData, localBills, monthlyBills] = await Promise.all([
      services.billFoundationService.getBillStatistics(),
      services.folderService.listFoldersWithCounts(),
      services.billFoundationService.listBills({
        billType: 'LOCAL',
        folderId: folderFilter,
        billStatus: statusFilter,
        search: searchQuery,
        startDate: startDateFilter,
        endDate: endDateFilter
      }),
      services.billFoundationService.listBills({
        billType: 'MONTHLY',
        folderId: folderFilter,
        billStatus: statusFilter,
        search: searchQuery,
        startDate: startDateFilter,
        endDate: endDateFilter
      })
    ]);

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'Bill Management' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Create, search, preview, revise, and organise Local & Monthly Bills stored locally in IndexedDB.'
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
      el('strong', { text: 'Billing, PDF & Folder Organisation Active: ' }),
      el('span', {
        text: 'Create Local and Monthly Bills with offline A4 PDF download, manage Folders in My Folders, and search across all folders in All Bills.'
      })
    ]);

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
        el('p', { className: 'card-meta', text: 'Shared Customer Companies (LOCAL)' })
      ]),
      el('section', { className: 'card' }, [
        el('h3', { className: 'card-title', text: 'Monthly Bills' }),
        el('p', { className: 'card-value', text: String(stats.monthlyBillsCount) }),
        el('p', {
          className: 'card-meta',
          text: `${stats.activeMonthlyCompaniesCount} active MONTHLY companies ready`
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
            ? `Issued date: ${formatDisplayDate(stats.latestInvoiceDate)} · Next: ${stats.nextInvoiceNumberPreview}`
            : `Next invoice preview: ${stats.nextInvoiceNumberPreview}`
        })
      ])
    ]);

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
          el('span', { className: 'action-tile-title', text: 'Create Local Bill' }),
          el('span', {
            className: 'action-tile-desc',
            text: 'Select LOCAL company, enter rows manually, preview A4 layout, and save.'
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
          el('span', { className: 'action-tile-title', text: 'Create Monthly Bill' }),
          el('span', {
            className: 'action-tile-desc',
            text: 'Searchable COM-XXX | Company selector with automatic Daily Trips & supporting pages.'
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
          on: { click: () => navigate('folders') }
        },
        [
          el('span', { className: 'action-tile-title', text: 'My Folders' }),
          el('span', {
            className: 'action-tile-desc',
            text: `${stats.folderCount} folder(s) · ${stats.unfiledCount} Unfiled`
          })
        ]
      )
    ]);

    // Local Bills Section (with search & filters + View / Edit / Delete)
    const localSectionHeader = el('div', { className: 'section-header', attrs: { style: 'margin-top: 12px;' } }, [
      el('h3', { className: 'section-title', text: 'Local Bills', attrs: { style: 'font-size: 1.1rem;' } }),
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: '+ New Local Bill',
        attrs: { type: 'button' },
        on: { click: () => navigate('local-bill') }
      })
    ]);

    const searchIn = el('input', {
      className: 'input',
      attrs: {
        type: 'search',
        placeholder: 'Search Invoice No., Company Name, Bill Name…',
        value: searchQuery,
        style: 'max-width: 280px;'
      }
    });
    const folderSel = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'All Folders', attrs: { value: 'ALL', selected: folderFilter === 'ALL' } }),
      el('option', { text: 'Unfiled', attrs: { value: 'UNFILED', selected: folderFilter === 'UNFILED' } }),
      ...foldersData.folders.map((f) =>
        el('option', { text: f.name, attrs: { value: f.id, selected: folderFilter === f.id } })
      )
    ]);
    const statusSel = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'All Statuses', attrs: { value: 'ALL', selected: statusFilter === 'ALL' } }),
      el('option', { text: 'Issued', attrs: { value: 'ISSUED', selected: statusFilter === 'ISSUED' } }),
      el('option', { text: 'Draft', attrs: { value: 'DRAFT', selected: statusFilter === 'DRAFT' } })
    ]);
    const startIn = el('input', {
      className: 'input',
      attrs: { type: 'date', value: startDateFilter, 'aria-label': 'Filter start date', style: 'width: auto;' }
    });
    const endIn = el('input', {
      className: 'input',
      attrs: { type: 'date', value: endDateFilter, 'aria-label': 'Filter end date', style: 'width: auto;' }
    });

    const filterForm = el(
      'form',
      {
        className: 'toolbar',
        on: {
          submit: (e) => {
            e.preventDefault();
            searchQuery = searchIn.value;
            folderFilter = folderSel.value;
            statusFilter = statusSel.value;
            startDateFilter = startIn.value;
            endDateFilter = endIn.value;
            render();
          }
        }
      },
      [
        el('div', { className: 'toolbar-group' }, [
          searchIn,
          folderSel,
          statusSel,
          startIn,
          endIn,
          el('button', { className: 'btn btn-sm', text: 'Filter', attrs: { type: 'submit' } }),
          el('button', {
            className: 'btn btn-sm',
            text: 'Reset',
            attrs: { type: 'button' },
            on: {
              click: () => {
                searchQuery = '';
                folderFilter = 'ALL';
                statusFilter = 'ALL';
                startDateFilter = '';
                endDateFilter = '';
                render();
              }
            }
          })
        ])
      ]
    );

    const tableWrap = el('div', { className: 'table-wrap' });
    if (localBills.length === 0) {
      tableWrap.appendChild(
        el('div', { className: 'empty-state' }, [
          el('p', { text: 'No Local Bills match the current search/filter.' })
        ])
      );
    } else {
      tableWrap.appendChild(
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Invoice Number' }),
              el('th', { text: 'Invoice Date' }),
              el('th', { text: 'Company Name' }),
              el('th', { text: 'Total Amount' }),
              el('th', { text: 'Folder' }),
              el('th', { text: 'Creation Date' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Actions' })
            ])
          ]),
          el(
            'tbody',
            {},
            localBills.map((bill) =>
              el('tr', {}, [
                el('td', {}, [
                  el('strong', { text: bill.invoice_number }),
                  bill.revision_number > 0
                    ? el('div', { className: 'form-help', text: `Rev #${bill.revision_number}` })
                    : null
                ]),
                el('td', { text: formatDisplayDate(bill.invoice_date) }),
                el('td', {
                  text: bill.company_code_snapshot
                    ? `${bill.company_code_snapshot} | ${bill.company_name_snapshot || bill.receiver_name}`
                    : bill.receiver_name || '—'
                }),
                el('td', {}, [el('strong', { text: formatINR(bill.total_amount_paise) })]),
                el('td', { text: bill.folder_name || 'Unfiled' }),
                el('td', { text: formatDisplayDate(bill.created_at.slice(0, 10)) }),
                el('td', {}, [
                  el('span', {
                    className: `status-pill ${bill.bill_status === 'ISSUED' ? 'status-pill--success' : 'status-pill--warning'}`,
                    text: bill.bill_status
                  })
                ]),
                el('td', {}, [
                  el('div', { className: 'table-actions' }, [
                    el('button', {
                      className: 'btn btn-sm',
                      text: 'View',
                      attrs: { type: 'button' },
                      on: { click: () => openBillViewModal(bill.id, { services, activeObjectUrls }) }
                    }),
                    el('button', {
                      className: 'btn btn-primary btn-sm',
                      text: 'PDF',
                      attrs: { type: 'button', title: `Download PDF for ${bill.invoice_number}` },
                      on: {
                        click: async () => {
                          try {
                            const res = await services.billPdfService.downloadBillPdf(bill.id);
                            showToast(`Downloaded ${res.filename}.`, 'success');
                          } catch (err) {
                            showToast(getUserFriendlyErrorMessage(err), 'error');
                          }
                        }
                      }
                    }),
                    el('button', {
                      className: 'btn btn-sm',
                      text: 'Move',
                      attrs: { type: 'button' },
                      on: {
                        click: () =>
                          openMoveBillToFolderModal(bill, {
                            folders: foldersData.folders,
                            services,
                            onMoved: () => render()
                          })
                      }
                    }),
                    el('button', {
                      className: 'btn btn-sm',
                      text: 'Edit',
                      attrs: { type: 'button' },
                      on: { click: () => navigate('local-bill', { id: bill.id }) }
                    }),
                    el('button', {
                      className: 'btn btn-danger btn-sm',
                      text: 'Delete',
                      attrs: { type: 'button' },
                      on: {
                        click: () =>
                          confirmAndDeleteBill(bill, {
                            services,
                            onDeleted: () => render()
                          })
                      }
                    })
                  ])
                ])
              ])
            )
          )
        ])
      );
    }

    // Monthly Bills Section
    const monthlySectionHeader = el('div', { className: 'section-header', attrs: { style: 'margin-top: 24px;' } }, [
      el('h3', { className: 'section-title', text: 'Monthly Bills', attrs: { style: 'font-size: 1.1rem;' } }),
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: '+ New Monthly Bill',
        attrs: { type: 'button' },
        on: { click: () => navigate('monthly-bill') }
      })
    ]);

    const monthlyTableWrap = el('div', { className: 'table-wrap' });
    if (monthlyBills.length === 0) {
      monthlyTableWrap.appendChild(
        el('div', { className: 'empty-state' }, [
          el('p', { text: 'No Monthly Bills match the current search/filter.' })
        ])
      );
    } else {
      monthlyTableWrap.appendChild(
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Invoice Number' }),
              el('th', { text: 'Company Name' }),
              el('th', { text: 'Billing Period' }),
              el('th', { text: 'Invoice Date' }),
              el('th', { text: 'Total Amount' }),
              el('th', { text: 'Trips' }),
              el('th', { text: 'Folder' }),
              el('th', { text: 'Creation Date' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Actions' })
            ])
          ]),
          el(
            'tbody',
            {},
            monthlyBills.map((bill) =>
              el('tr', {}, [
                el('td', {}, [
                  el('strong', { text: bill.invoice_number }),
                  bill.revision_number > 0
                    ? el('div', { className: 'form-help', text: `Rev #${bill.revision_number}` })
                    : null
                ]),
                el('td', {
                  text: bill.company_code_snapshot
                    ? `${bill.company_code_snapshot} | ${bill.company_name_snapshot || bill.receiver_name}`
                    : bill.receiver_name || '—'
                }),
                el('td', {
                  text:
                    bill.period_start && bill.period_end
                      ? `${formatDisplayDate(bill.period_start)} – ${formatDisplayDate(bill.period_end)}`
                      : '—'
                }),
                el('td', { text: formatDisplayDate(bill.invoice_date) }),
                el('td', {}, [el('strong', { text: formatINR(bill.total_amount_paise) })]),
                el('td', { text: String(bill.trip_count_snapshot || 0) }),
                el('td', { text: bill.folder_name || 'Unfiled' }),
                el('td', { text: formatDisplayDate(bill.created_at.slice(0, 10)) }),
                el('td', {}, [
                  el('span', {
                    className: `status-pill ${bill.bill_status === 'ISSUED' ? 'status-pill--success' : 'status-pill--warning'}`,
                    text: bill.bill_status
                  })
                ]),
                el('td', {}, [
                  el('div', { className: 'table-actions' }, [
                    el('button', {
                      className: 'btn btn-sm',
                      text: 'View',
                      attrs: { type: 'button' },
                      on: { click: () => openBillViewModal(bill.id, { services, activeObjectUrls }) }
                    }),
                    el('button', {
                      className: 'btn btn-primary btn-sm',
                      text: 'PDF',
                      attrs: { type: 'button', title: `Download PDF for ${bill.invoice_number}` },
                      on: {
                        click: async () => {
                          try {
                            const res = await services.billPdfService.downloadBillPdf(bill.id);
                            showToast(`Downloaded ${res.filename} (${res.pageCount} page${res.pageCount === 1 ? '' : 's'}).`, 'success');
                          } catch (err) {
                            showToast(getUserFriendlyErrorMessage(err), 'error');
                          }
                        }
                      }
                    }),
                    el('button', {
                      className: 'btn btn-sm',
                      text: 'Move',
                      attrs: { type: 'button' },
                      on: {
                        click: () =>
                          openMoveBillToFolderModal(bill, {
                            folders: foldersData.folders,
                            services,
                            onMoved: () => render()
                          })
                      }
                    }),
                    el('button', {
                      className: 'btn btn-sm',
                      text: 'Edit',
                      attrs: { type: 'button' },
                      on: { click: () => navigate('monthly-bill', { id: bill.id }) }
                    }),
                    el('button', {
                      className: 'btn btn-danger btn-sm',
                      text: 'Delete',
                      attrs: { type: 'button' },
                      on: {
                        click: () =>
                          confirmAndDeleteBill(bill, {
                            services,
                            onDeleted: () => render()
                          })
                      }
                    })
                  ])
                ])
              ])
            )
          )
        ])
      );
    }

    container.append(
      header,
      stageBanner,
      statsGrid,
      actionsTitle,
      actionGrid,
      localSectionHeader,
      filterForm,
      tableWrap,
      monthlySectionHeader,
      monthlyTableWrap
    );
  }

  await render();
  return cleanupUrls;
}
