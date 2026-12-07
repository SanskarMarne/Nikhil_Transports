import { clearElement, el } from '../utils/sanitize.js';
import { showToast } from '../components/toast.js';
import { confirmAction } from '../components/modal.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';

export async function renderCompaniesPage(container, context) {
  const { companyService } = context.services;

  let searchQuery = '';
  let typeFilter = 'ALL';
  let statusFilter = 'ACTIVE';
  let editingCompany = null;
  let showForm = false;
  let nextAutoCode = '';

  async function render() {
    clearElement(container);

    const companies = await companyService.listCompanies({
      search: searchQuery,
      type: typeFilter,
      status: statusFilter
    });

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'Company Management' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Manage LOCAL and MONTHLY transport customers. Company IDs are unique and permanent.'
        })
      ]),
      el('button', {
        className: 'btn btn-primary',
        text: showForm ? 'Close Form' : '+ Add Company',
        attrs: { type: 'button' },
        on: {
          click: async () => {
            if (showForm) {
              showForm = false;
              editingCompany = null;
            } else {
              editingCompany = null;
              nextAutoCode = await companyService.generateNextCompanyCode();
              showForm = true;
            }
            render();
          }
        }
      })
    ]);

    const elements = [header];

    if (showForm) {
      const isEdit = Boolean(editingCompany);
      const codeInput = el('input', {
        className: 'input',
        attrs: {
          id: 'co-code',
          type: 'text',
          required: true,
          readonly: isEdit,
          placeholder: 'e.g. COM-001',
          value: isEdit ? editingCompany.company_code : nextAutoCode
        }
      });
      const nameInput = el('input', {
        className: 'input',
        attrs: {
          id: 'co-name',
          type: 'text',
          required: true,
          placeholder: 'Company legal / display name',
          value: editingCompany?.name || ''
        }
      });
      const typeSelect = el(
        'select',
        { className: 'select', attrs: { id: 'co-type', required: true } },
        [
          el('option', {
            text: 'LOCAL (Trip-by-trip payment tracking)',
            attrs: { value: 'LOCAL', selected: (editingCompany?.company_type || 'LOCAL') === 'LOCAL' }
          }),
          el('option', {
            text: 'MONTHLY (Accumulate trips for Monthly Bill)',
            attrs: { value: 'MONTHLY', selected: editingCompany?.company_type === 'MONTHLY' }
          })
        ]
      );
      const contactInput = el('input', {
        className: 'input',
        attrs: {
          id: 'co-contact',
          type: 'text',
          placeholder: 'Optional',
          value: editingCompany?.contact_person || ''
        }
      });
      const mobileInput = el('input', {
        className: 'input',
        attrs: {
          id: 'co-mobile',
          type: 'text',
          placeholder: 'Optional',
          value: editingCompany?.mobile || ''
        }
      });
      const gstinInput = el('input', {
        className: 'input',
        attrs: {
          id: 'co-gstin',
          type: 'text',
          maxlength: '15',
          placeholder: 'Optional 15-char GSTIN',
          value: editingCompany?.gstin || ''
        }
      });
      const addressInput = el('textarea', {
        className: 'textarea',
        attrs: { id: 'co-address', placeholder: 'Optional billing address' }
      });
      addressInput.value = editingCompany?.address || '';

      const formCard = el(
        'form',
        {
          className: 'card',
          attrs: { style: 'margin-bottom: 18px;' },
          on: {
            submit: async (e) => {
              e.preventDefault();
              try {
                const payload = {
                  company_code: codeInput.value,
                  name: nameInput.value,
                  company_type: typeSelect.value,
                  contact_person: contactInput.value,
                  mobile: mobileInput.value,
                  gstin: gstinInput.value,
                  address: addressInput.value
                };
                if (isEdit) {
                  await companyService.updateCompany(editingCompany.id, payload);
                  showToast(`Updated company ${editingCompany.company_code}.`, 'success');
                } else {
                  const created = await companyService.createCompany(payload);
                  showToast(`Added company ${created.company_code}.`, 'success');
                }
                showForm = false;
                editingCompany = null;
                await render();
              } catch (err) {
                showToast(getUserFriendlyErrorMessage(err), 'error');
              }
            }
          }
        },
        [
          el('h3', {
            className: 'section-title',
            text: isEdit ? `Edit Company (${editingCompany.company_code})` : 'Add New Company',
            attrs: { style: 'font-size: 1.05rem; margin-bottom: 14px;' }
          }),
          el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Company ID / Code *', attrs: { for: 'co-code' } }),
              codeInput,
              el('span', {
                className: 'form-help',
                text: isEdit
                  ? 'Permanent ID cannot be modified.'
                  : 'Auto-generated unique ID (COM-001, COM-002, ...).'
              })
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Company Name *', attrs: { for: 'co-name' } }),
              nameInput
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Company Type *', attrs: { for: 'co-type' } }),
              typeSelect
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Contact Person', attrs: { for: 'co-contact' } }),
              contactInput
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Mobile / Phone', attrs: { for: 'co-mobile' } }),
              mobileInput
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'GSTIN (optional)', attrs: { for: 'co-gstin' } }),
              gstinInput
            ]),
            el('div', { className: 'form-field form-field--full' }, [
              el('label', { className: 'form-label', text: 'Address', attrs: { for: 'co-address' } }),
              addressInput
            ])
          ]),
          el('div', { className: 'form-actions' }, [
            el('button', {
              className: 'btn btn-primary',
              text: isEdit ? 'Save Changes' : 'Create Company',
              attrs: { type: 'submit' }
            }),
            el('button', {
              className: 'btn',
              text: 'Cancel',
              attrs: { type: 'button' },
              on: {
                click: () => {
                  showForm = false;
                  editingCompany = null;
                  render();
                }
              }
            })
          ])
        ]
      );
      elements.push(formCard);
    }

    // Search & Filter Toolbar
    const searchInput = el('input', {
      className: 'input',
      attrs: {
        type: 'search',
        placeholder: 'Search by Company ID, Name, Contact, Mobile…',
        value: searchQuery,
        style: 'max-width: 340px;'
      },
      on: {
        input: () => {
          searchQuery = searchInput.value;
          renderTableOnly();
        }
      }
    });

    const typeSelectFilter = el(
      'select',
      {
        className: 'select',
        attrs: { 'aria-label': 'Filter by company type', style: 'width: auto;' },
        on: {
          change: () => {
            typeFilter = typeSelectFilter.value;
            render();
          }
        }
      },
      [
        el('option', { text: 'All Types', attrs: { value: 'ALL', selected: typeFilter === 'ALL' } }),
        el('option', { text: 'LOCAL', attrs: { value: 'LOCAL', selected: typeFilter === 'LOCAL' } }),
        el('option', { text: 'MONTHLY', attrs: { value: 'MONTHLY', selected: typeFilter === 'MONTHLY' } })
      ]
    );

    const statusSelectFilter = el(
      'select',
      {
        className: 'select',
        attrs: { 'aria-label': 'Filter by status', style: 'width: auto;' },
        on: {
          change: () => {
            statusFilter = statusSelectFilter.value;
            render();
          }
        }
      },
      [
        el('option', { text: 'Active Only', attrs: { value: 'ACTIVE', selected: statusFilter === 'ACTIVE' } }),
        el('option', { text: 'Inactive Only', attrs: { value: 'INACTIVE', selected: statusFilter === 'INACTIVE' } }),
        el('option', { text: 'All Statuses', attrs: { value: 'ALL', selected: statusFilter === 'ALL' } })
      ]
    );

    const toolbar = el('div', { className: 'toolbar' }, [
      el('div', { className: 'toolbar-group' }, [searchInput, typeSelectFilter, statusSelectFilter])
    ]);

    const tableContainer = el('div', { className: 'table-wrap' });

    function populateTable(rows) {
      clearElement(tableContainer);
      if (rows.length === 0) {
        tableContainer.appendChild(
          el('div', { className: 'empty-state' }, [
            el('p', { text: 'No companies match the current search/filter.' })
          ])
        );
        return;
      }

      const tbody = el('tbody');
      for (const co of rows) {
        const isActive = co.is_active !== false;
        const tr = el('tr', {}, [
          el('td', {}, [el('strong', { text: co.company_code })]),
          el('td', { text: co.name }),
          el('td', {}, [
            el('span', {
              className: `status-pill ${co.company_type === 'MONTHLY' ? 'status-pill--info' : 'status-pill--warning'}`,
              text: co.company_type
            })
          ]),
          el('td', { text: co.contact_person || '—' }),
          el('td', { text: co.mobile || '—' }),
          el('td', {}, [
            el('span', {
              className: `status-pill ${isActive ? 'status-pill--success' : 'status-pill--danger'}`,
              text: isActive ? 'Active' : 'Inactive'
            })
          ]),
          el('td', {}, [
            el('div', { className: 'table-actions' }, [
              el('button', {
                className: 'btn btn-sm',
                text: 'Edit',
                attrs: { type: 'button' },
                on: {
                  click: () => {
                    editingCompany = co;
                    showForm = true;
                    render();
                  }
                }
              }),
              el('button', {
                className: `btn btn-sm ${isActive ? 'btn-danger' : ''}`,
                text: isActive ? 'Deactivate' : 'Reactivate',
                attrs: { type: 'button' },
                on: {
                  click: async () => {
                    const actionWord = isActive ? 'Deactivate' : 'Reactivate';
                    const ok = await confirmAction({
                      title: `${actionWord} ${co.company_code}?`,
                      message: isActive
                        ? `Deactivating "${co.name}" hides it from new entries while preserving all historical trips and bills.`
                        : `Reactivating "${co.name}" makes it selectable for new trips and bills again.`,
                      confirmLabel: actionWord,
                      danger: isActive
                    });
                    if (!ok) return;
                    try {
                      await companyService.setCompanyActive(co.id, !isActive);
                      showToast(`Company ${co.company_code} ${isActive ? 'deactivated' : 'reactivated'}.`, 'success');
                      await render();
                    } catch (err) {
                      showToast(getUserFriendlyErrorMessage(err), 'error');
                    }
                  }
                }
              })
            ])
          ])
        ]);
        tbody.appendChild(tr);
      }

      const table = el('table', { className: 'data-table' }, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: 'Company ID' }),
            el('th', { text: 'Name' }),
            el('th', { text: 'Type' }),
            el('th', { text: 'Contact' }),
            el('th', { text: 'Mobile' }),
            el('th', { text: 'Status' }),
            el('th', { text: 'Actions' })
          ])
        ]),
        tbody
      ]);

      tableContainer.appendChild(table);
    }

    async function renderTableOnly() {
      const filtered = await companyService.listCompanies({
        search: searchQuery,
        type: typeFilter,
        status: statusFilter
      });
      populateTable(filtered);
    }

    populateTable(companies);
    elements.push(toolbar, tableContainer);
    container.append(...elements);
  }

  await render();
}
