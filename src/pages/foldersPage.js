import { clearElement, el } from '../utils/sanitize.js';
import { formatDisplayDate } from '../utils/dates.js';
import { formatINR } from '../utils/money.js';
import { confirmAction, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';
import {
  confirmAndDeleteBill,
  openBillViewModal,
  openMoveBillToFolderModal
} from '../components/billViewModal.js';

export async function renderFoldersPage(container, context) {
  const { services, navigate, route } = context;
  const activeObjectUrls = [];

  const cleanupUrls = () => {
    while (activeObjectUrls.length > 0) {
      URL.revokeObjectURL(activeObjectUrls.pop());
    }
  };

  let activeFolderFilter = route?.params?.folderId || 'ALL'; // 'ALL' | 'UNFILED' | folder UUID
  let searchQuery = '';
  let billTypeFilter = 'ALL';
  let statusFilter = 'ALL';
  const selectedBillIds = new Set();

  function openCreateFolderModal() {
    const nameIn = el('input', {
      className: 'input',
      attrs: { type: 'text', required: true, maxlength: 80, placeholder: 'e.g. December 2026 / Priority' }
    });
    let modalCtrl = null;
    const form = el(
      'form',
      {
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              const created = await services.folderService.createFolder(nameIn.value);
              activeFolderFilter = created.id;
              selectedBillIds.clear();
              modalCtrl?.close();
              showToast(`Created folder "${created.name}".`, 'success');
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 14px;' } }, [
          el('label', { className: 'form-label', text: 'Folder Name *' }),
          nameIn
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Create Folder', attrs: { type: 'submit' } }),
          el('button', {
            className: 'btn',
            text: 'Cancel',
            attrs: { type: 'button' },
            on: { click: () => modalCtrl?.close() }
          })
        ])
      ]
    );
    modalCtrl = openModal({ title: 'Create New Folder', content: form, maxWidth: '400px' });
    nameIn.focus();
  }

  function openRenameFolderModal(folder) {
    const nameIn = el('input', {
      className: 'input',
      attrs: { type: 'text', required: true, maxlength: 80, value: folder.name }
    });
    let modalCtrl = null;
    const form = el(
      'form',
      {
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              const updated = await services.folderService.renameFolder(folder.id, nameIn.value);
              modalCtrl?.close();
              showToast(`Renamed folder to "${updated.name}".`, 'success');
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 14px;' } }, [
          el('label', { className: 'form-label', text: 'New Folder Name *' }),
          nameIn
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Save Name', attrs: { type: 'submit' } }),
          el('button', {
            className: 'btn',
            text: 'Cancel',
            attrs: { type: 'button' },
            on: { click: () => modalCtrl?.close() }
          })
        ])
      ]
    );
    modalCtrl = openModal({ title: `Rename "${folder.name}"`, content: form, maxWidth: '400px' });
    nameIn.focus();
    nameIn.select();
  }

  async function handleDeleteFolder(folder) {
    const ok = await confirmAction({
      title: `Delete folder "${folder.name}"?`,
      message: `Deleting this folder will NOT delete any saved bills. All ${folder.bill_count} bill(s) inside "${folder.name}" will safely move to Unfiled with their invoice numbers and snapshots intact.`,
      confirmLabel: 'Delete Folder Safely',
      danger: true
    });
    if (!ok) return;

    try {
      const res = await services.folderService.deleteFolder(folder.id);
      if (activeFolderFilter === folder.id) {
        activeFolderFilter = res.movedBillsCount > 0 ? 'UNFILED' : 'ALL';
      }
      selectedBillIds.clear();
      showToast(
        `Deleted folder "${folder.name}". Moved ${res.movedBillsCount} bill(s) safely to Unfiled.`,
        'info'
      );
      await render();
    } catch (err) {
      showToast(getUserFriendlyErrorMessage(err), 'error');
    }
  }

  async function render() {
    clearElement(container);

    const foldersData = await services.folderService.listFoldersWithCounts();
    if (
      activeFolderFilter !== 'ALL' &&
      activeFolderFilter !== 'UNFILED' &&
      !foldersData.folders.some((f) => f.id === activeFolderFilter)
    ) {
      activeFolderFilter = 'ALL';
    }

    const bills = await services.billFoundationService.listBills({
      folderId: activeFolderFilter,
      billType: billTypeFilter,
      billStatus: statusFilter,
      search: searchQuery
    });

    const visibleIds = new Set(bills.map((b) => b.id));
    for (const id of Array.from(selectedBillIds)) {
      if (!visibleIds.has(id)) selectedBillIds.delete(id);
    }

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'My Folders' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Create, rename, or safely delete folders and organise Local & Monthly Bills without altering invoices.'
        })
      ]),
      el('div', { className: 'table-actions' }, [
        el('button', {
          className: 'btn btn-primary btn-sm',
          text: '+ New Folder',
          attrs: { type: 'button' },
          on: { click: openCreateFolderModal }
        }),
        el('button', {
          className: 'btn btn-sm',
          text: 'All Bills & Search',
          attrs: { type: 'button' },
          on: { click: () => navigate('all-bills') }
        }),
        el('button', {
          className: 'btn btn-sm',
          text: 'Bill Management',
          attrs: { type: 'button' },
          on: { click: () => navigate('bills') }
        })
      ])
    ]);

    const folderGrid = el('div', { className: 'folder-grid', attrs: { style: 'margin-bottom: 22px;' } });

    // System View: All Folders
    folderGrid.appendChild(
      el(
        'div',
        {
          className: `folder-tile ${activeFolderFilter === 'ALL' ? 'is-active' : ''}`.trim(),
          attrs: {
            style:
              activeFolderFilter === 'ALL'
                ? 'border-color: var(--accent-primary); background: #eff6ff;'
                : ''
          },
          on: {
            click: () => {
              activeFolderFilter = 'ALL';
              selectedBillIds.clear();
              render();
            }
          }
        },
        [
          el('div', { className: 'folder-tile-title', text: 'All Bills (All Folders)' }),
          el('div', {
            className: 'folder-tile-meta',
            text: `${foldersData.totalBillsCount} total · ${foldersData.totalLocalCount} Local · ${foldersData.totalMonthlyCount} Monthly`
          })
        ]
      )
    );

    // System Category: Unfiled
    folderGrid.appendChild(
      el(
        'div',
        {
          className: `folder-tile ${activeFolderFilter === 'UNFILED' ? 'is-active' : ''}`.trim(),
          attrs: {
            style:
              activeFolderFilter === 'UNFILED'
                ? 'border-color: var(--accent-primary); background: #eff6ff;'
                : ''
          },
          on: {
            click: () => {
              activeFolderFilter = 'UNFILED';
              selectedBillIds.clear();
              render();
            }
          }
        },
        [
          el('div', { className: 'folder-tile-title', text: 'Unfiled (System)' }),
          el('div', {
            className: 'folder-tile-meta',
            text: `${foldersData.unfiledCount} bill(s) · ${foldersData.unfiledLocalCount} Local · ${foldersData.unfiledMonthlyCount} Monthly`
          })
        ]
      )
    );

    // User Folders
    for (const folder of foldersData.folders) {
      const isActive = activeFolderFilter === folder.id;
      folderGrid.appendChild(
        el(
          'div',
          {
            className: `folder-tile ${isActive ? 'is-active' : ''}`.trim(),
            attrs: {
              style: isActive
                ? 'border-color: var(--accent-primary); background: #eff6ff;'
                : ''
            },
            on: {
              click: () => {
                activeFolderFilter = folder.id;
                selectedBillIds.clear();
                render();
              }
            }
          },
          [
            el('div', { className: 'folder-tile-title', text: folder.name }),
            el('div', {
              className: 'folder-tile-meta',
              text: `${folder.bill_count} bill(s) · ${folder.local_count} Local · ${folder.monthly_count} Monthly`
            }),
            el(
              'div',
              {
                className: 'table-actions',
                attrs: { style: 'margin-top: 8px;' },
                on: { click: (e) => e.stopPropagation() }
              },
              [
                el('button', {
                  className: 'btn btn-sm',
                  text: 'Rename',
                  attrs: { type: 'button' },
                  on: { click: () => openRenameFolderModal(folder) }
                }),
                el('button', {
                  className: 'btn btn-danger btn-sm',
                  text: 'Delete',
                  attrs: { type: 'button' },
                  on: { click: () => handleDeleteFolder(folder) }
                })
              ]
            )
          ]
        )
      );
    }

    const activeFolderObj = foldersData.folders.find((f) => f.id === activeFolderFilter);
    const activeSectionTitle =
      activeFolderFilter === 'ALL'
        ? 'All Bills Across Folders'
        : activeFolderFilter === 'UNFILED'
          ? 'Unfiled Bills'
          : `Folder: ${activeFolderObj?.name || 'Selected Folder'}`;

    const searchIn = el('input', {
      className: 'input',
      attrs: {
        type: 'search',
        placeholder: 'Search Invoice No., Company, Bill Name…',
        value: searchQuery,
        style: 'max-width: 260px;'
      }
    });
    const typeSel = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'All Bill Types', attrs: { value: 'ALL', selected: billTypeFilter === 'ALL' } }),
      el('option', { text: 'Local Bills', attrs: { value: 'LOCAL', selected: billTypeFilter === 'LOCAL' } }),
      el('option', { text: 'Monthly Bills', attrs: { value: 'MONTHLY', selected: billTypeFilter === 'MONTHLY' } })
    ]);
    const statusSel = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'All Statuses', attrs: { value: 'ALL', selected: statusFilter === 'ALL' } }),
      el('option', { text: 'Issued', attrs: { value: 'ISSUED', selected: statusFilter === 'ISSUED' } }),
      el('option', { text: 'Draft', attrs: { value: 'DRAFT', selected: statusFilter === 'DRAFT' } })
    ]);

    const filterToolbar = el(
      'form',
      {
        className: 'toolbar',
        on: {
          submit: (e) => {
            e.preventDefault();
            searchQuery = searchIn.value;
            billTypeFilter = typeSel.value;
            statusFilter = statusSel.value;
            render();
          }
        }
      },
      [
        el('div', { className: 'toolbar-group' }, [
          searchIn,
          typeSel,
          statusSel,
          el('button', { className: 'btn btn-sm', text: 'Filter', attrs: { type: 'submit' } }),
          el('button', {
            className: 'btn btn-sm',
            text: 'Reset',
            attrs: { type: 'button' },
            on: {
              click: () => {
                searchQuery = '';
                billTypeFilter = 'ALL';
                statusFilter = 'ALL';
                render();
              }
            }
          })
        ])
      ]
    );

    // Bulk Move Bar
    const bulkTargetSelect = el('select', { className: 'select', attrs: { style: 'width: auto;' } }, [
      el('option', { text: 'Unfiled', attrs: { value: '' } }),
      ...foldersData.folders.map((f) => el('option', { text: f.name, attrs: { value: f.id } }))
    ]);
    const bulkMoveBtn = el('button', {
      className: 'btn btn-primary btn-sm',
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

    const bulkBar = el('div', { className: 'toolbar', attrs: { style: 'margin-bottom: 12px;' } }, [
      el('div', { className: 'toolbar-group' }, [
        el('span', { className: 'form-help', text: 'Bulk Organise:' }),
        bulkTargetSelect,
        bulkMoveBtn
      ])
    ]);

    const tableWrap = el('div', { className: 'table-wrap' });
    if (bills.length === 0) {
      tableWrap.appendChild(
        el('div', { className: 'empty-state' }, [
          el('p', { text: 'No bills in this folder view match your current filter.' })
        ])
      );
    } else {
      const selectAllCheck = el('input', {
        attrs: {
          type: 'checkbox',
          'aria-label': 'Select all bills in this view',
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

    container.append(
      header,
      folderGrid,
      el('div', { className: 'section-header', attrs: { style: 'margin-bottom: 10px;' } }, [
        el('h3', { className: 'section-title', text: activeSectionTitle, attrs: { style: 'font-size: 1.1rem;' } }),
        el('span', {
          className: 'status-pill status-pill--info',
          text: `${bills.length} bill${bills.length === 1 ? '' : 's'}`
        })
      ]),
      filterToolbar,
      bulkBar,
      tableWrap
    );
  }

  await render();
  return cleanupUrls;
}
