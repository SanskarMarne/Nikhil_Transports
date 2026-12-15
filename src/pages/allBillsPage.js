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

export async function renderAllBillsPage(container, context) {
  const { services, navigate, route } = context;
  const activeObjectUrls = [];

  const cleanupUrls = () => {
    while (activeObjectUrls.length > 0) {
      URL.revokeObjectURL(activeObjectUrls.pop());
    }
  };

  let searchQuery = '';
  let folderFilter = route?.params?.folderId || 'ALL';
  let billTypeFilter = route?.params?.billType || 'ALL';
  let statusFilter = 'ALL';
  let companyFilter = 'ALL';
  let startDateFilter = '';
  let endDateFilter = '';
  const selectedBillIds = new Set();

  async function render() {
    clearElement(container);

    const [foldersData, allCompanies, bills] = await Promise.all([
      services.folderService.listFoldersWithCounts(),
      services.companyService.listCompanies({ includeInactive: true }),
      services.billFoundationService.listBills({
        folderId: folderFilter,
        billType: billTypeFilter,
        billStatus: statusFilter,
        companyId: companyFilter,
        search: searchQuery,
        startDate: startDateFilter,
        endDate: endDateFilter
      })
    ]);

    const visibleIds = new Set(bills.map((b) => b.id));
    for (const id of Array.from(selectedBillIds)) {
      if (!visibleIds.has(id)) selectedBillIds.delete(id);
    }

    const totalMatchedPaise = bills.reduce(
      (sum, b) => sum + (Number.isSafeInteger(b.total_amount_paise) ? b.total_amount_paise : 0),
      0
    );
    const localCount = bills.filter((b) => b.bill_type === 'LOCAL').length;
    const monthlyCount = bills.filter((b) => b.bill_type === 'MONTHLY').length;

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'All Bills & Cross-Folder Search' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Search and filter Local and Monthly Bills across every folder and Unfiled.'
        })
      ]),
      el('div', { className: 'table-actions' }, [
        el('button', {
          className: 'btn btn-primary btn-sm',
          text: '+ Create Local Bill',
          attrs: { type: 'button' },
          on: { click: () => navigate('local-bill') }
        }),
        el('button', {
          className: 'btn btn-primary btn-sm',
          text: '+ Create Monthly Bill',
          attrs: { type: 'button' },
          on: { click: () => navigate('monthly-bill') }
        }),
        el('button', {
          className: 'btn btn-sm',
          text: 'Manage Folders',
          attrs: { type: 'button' },
          on: { click: () => navigate('folders') }
        })
      ])
    ]);

    const searchIn = el('input', {
      className: 'input',
      attrs: {
        type: 'search',
        placeholder: 'Search Invoice No., Company Name, ID, GSTIN, Bill Name, Folder…',
        value: searchQuery,
        style: 'min-width: 240px; flex: 1;'
      }
    });
    const folderSel = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'All Folders', attrs: { value: 'ALL', selected: folderFilter === 'ALL' } }),
      el('option', {
        text: `Unfiled (${foldersData.unfiledCount})`,
        attrs: { value: 'UNFILED', selected: folderFilter === 'UNFILED' }
      }),
      ...foldersData.folders.map((f) =>
        el('option', {
          text: `${f.name} (${f.bill_count})`,
          attrs: { value: f.id, selected: folderFilter === f.id }
        })
      )
    ]);
    const typeSel = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'All Types', attrs: { value: 'ALL', selected: billTypeFilter === 'ALL' } }),
      el('option', { text: 'Local', attrs: { value: 'LOCAL', selected: billTypeFilter === 'LOCAL' } }),
      el('option', { text: 'Monthly', attrs: { value: 'MONTHLY', selected: billTypeFilter === 'MONTHLY' } })
    ]);
    const companySel = el('select', { className: 'select', attrs: { style: 'width: auto; max-width: 220px;' } }, [
      el('option', { text: 'All Companies', attrs: { value: 'ALL', selected: companyFilter === 'ALL' } }),
      ...allCompanies.map((c) =>
        el('option', {
          text: `${c.company_code} | ${c.name}`,
          attrs: { value: c.id, selected: companyFilter === c.id }
        })
      )
    ]);
    const statusSel = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'All Statuses', attrs: { value: 'ALL', selected: statusFilter === 'ALL' } }),
      el('option', { text: 'Issued', attrs: { value: 'ISSUED', selected: statusFilter === 'ISSUED' } }),
      el('option', { text: 'Draft', attrs: { value: 'DRAFT', selected: statusFilter === 'DRAFT' } })
    ]);
    const startIn = el('input', {
      className: 'input',
      attrs: {
        type: 'date',
        value: startDateFilter,
        'aria-label': 'Invoice date from',
        style: 'width: auto;'
      }
    });
    const endIn = el('input', {
      className: 'input',
      attrs: {
        type: 'date',
        value: endDateFilter,
        'aria-label': 'Invoice date to',
        style: 'width: auto;'
      }
    });

    const filterForm = el(
      'form',
      {
        className: 'card',
        attrs: { style: 'margin-bottom: 14px;' },
        on: {
          submit: (e) => {
            e.preventDefault();
            searchQuery = searchIn.value;
            folderFilter = folderSel.value;
            billTypeFilter = typeSel.value;
            companyFilter = companySel.value;
            statusFilter = statusSel.value;
            startDateFilter = startIn.value;
            endDateFilter = endIn.value;
            render();
          }
        }
      },
      [
        el('div', { className: 'toolbar-group', attrs: { style: 'margin-bottom: 10px;' } }, [
          searchIn,
          folderSel,
          typeSel,
          companySel,
          statusSel
        ]),
        el('div', { className: 'toolbar-group' }, [
          el('span', { className: 'form-help', text: 'Invoice Date:' }),
          startIn,
          el('span', { className: 'form-help', text: 'to' }),
          endIn,
          el('button', { className: 'btn btn-primary btn-sm', text: 'Search & Filter', attrs: { type: 'submit' } }),
          el('button', {
            className: 'btn btn-sm',
            text: 'Reset',
            attrs: { type: 'button' },
            on: {
              click: () => {
                searchQuery = '';
                folderFilter = 'ALL';
                billTypeFilter = 'ALL';
                companyFilter = 'ALL';
                statusFilter = 'ALL';
                startDateFilter = '';
                endDateFilter = '';
                selectedBillIds.clear();
                render();
              }
            }
          })
        ])
      ]
    );

    const bulkTargetSelect = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'Unfiled', attrs: { value: '' } }),
      ...foldersData.folders.map((f) => el('option', { text: f.name, attrs: { value: f.id } }))
    ]);
    const bulkMoveBtn = el('button', {
      className: 'btn btn-sm',
      text: `Move Selected (${selectedBillIds.size})`,
      attrs: { type: 'button', disabled: selectedBillIds.size === 0 },
      on: {
        click: async () => {
          try {
            const targetId = bulkTargetSelect.value || null;
            const res = await services.folderService.moveBillsToFolder(
              Array.from(selectedBillIds),
              targetId
            );
            const targetLabel =
              foldersData.folders.find((f) => f.id === targetId)?.name || 'Unfiled';
            selectedBillIds.clear();
            showToast(`Moved ${res.movedCount} bill(s) to "${targetLabel}".`, 'success');
            await render();
          } catch (err) {
            showToast(getUserFriendlyErrorMessage(err), 'error');
          }
        }
      }
    });

    const summaryBar = el(
      'div',
      {
        className: 'alert-box alert-box--info',
        attrs: {
          style: 'display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px;'
        }
      },
      [
        el('div', {}, [
          el('strong', { text: `${bills.length} Bill${bills.length === 1 ? '' : 's'} Found` }),
          el('span', {
            text: ` (${localCount} Local · ${monthlyCount} Monthly) · Combined Total: `
          }),
          el('strong', { text: formatINR(totalMatchedPaise) })
        ]),
        el('div', { className: 'toolbar-group' }, [bulkTargetSelect, bulkMoveBtn])
      ]
    );

    const tableWrap = el('div', { className: 'table-wrap' });
    if (bills.length === 0) {
      tableWrap.appendChild(
        el('div', { className: 'empty-state' }, [
          el('p', { text: 'No bills match your cross-folder search criteria.' })
        ])
      );
    } else {
      const selectAllCheck = el('input', {
        attrs: {
          type: 'checkbox',
          'aria-label': 'Select all matched bills',
          checked: bills.length > 0 && bills.every((b) => selectedBillIds.has(b.id))
        },
        on: {
          change: () => {
            if (selectAllCheck.checked) {
              for (const b of bills) selectedBillIds.add(b.id);
            } else {
              selectedBillIds.clear();
            }
            render();
          }
        }
      });

      tableWrap.appendChild(
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', {}, [selectAllCheck]),
              el('th', { text: 'Invoice No.' }),
              el('th', { text: 'Type' }),
              el('th', { text: 'Invoice Date' }),
              el('th', { text: 'Company' }),
              el('th', { text: 'Folder' }),
              el('th', { text: 'Total Amount' }),
              el('th', { text: 'Status' }),
              el('th', { text: 'Actions' })
            ])
          ]),
          el(
            'tbody',
            {},
            bills.map((bill) => {
              const rowCheck = el('input', {
                attrs: {
                  type: 'checkbox',
                  'aria-label': `Select ${bill.invoice_number}`,
                  checked: selectedBillIds.has(bill.id)
                },
                on: {
                  change: () => {
                    if (rowCheck.checked) selectedBillIds.add(bill.id);
                    else selectedBillIds.delete(bill.id);
                    bulkMoveBtn.disabled = selectedBillIds.size === 0;
                    bulkMoveBtn.textContent = `Move Selected (${selectedBillIds.size})`;
                  }
                }
              });

              return el('tr', {}, [
                el('td', {}, [rowCheck]),
                el('td', {}, [
                  el('strong', { text: bill.invoice_number }),
                  bill.revision_number > 0
                    ? el('div', { className: 'form-help', text: `Rev #${bill.revision_number}` })
                    : null
                ]),
                el('td', {}, [
                  el('span', {
                    className: 'status-pill status-pill--info',
                    text: bill.bill_type
                  })
                ]),
                el('td', { text: formatDisplayDate(bill.invoice_date) }),
                el('td', {
                  text: bill.company_code_snapshot
                    ? `${bill.company_code_snapshot} | ${bill.company_name_snapshot || bill.receiver_name}`
                    : bill.receiver_name || '—'
                }),
                el('td', { text: bill.folder_name || 'Unfiled' }),
                el('td', {}, [el('strong', { text: formatINR(bill.total_amount_paise) })]),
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
                      attrs: { type: 'button' },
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
                      on: {
                        click: () =>
                          navigate(bill.bill_type === 'MONTHLY' ? 'monthly-bill' : 'local-bill', {
                            id: bill.id
                          })
                      }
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
              ]);
            })
          )
        ])
      );
    }

    container.append(header, filterForm, summaryBar, tableWrap);
  }

  await render();
  return cleanupUrls;
}
