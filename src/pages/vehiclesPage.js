import { clearElement, el } from '../utils/sanitize.js';
import { showToast } from '../components/toast.js';
import { confirmAction } from '../components/modal.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';

export async function renderVehiclesPage(container, context) {
  const { vehicleService } = context.services;

  let searchQuery = '';
  let statusFilter = 'ACTIVE';
  let editingVehicle = null;
  let showForm = false;

  async function render() {
    clearElement(container);

    const vehicles = await vehicleService.listVehicles({
      search: searchQuery,
      status: statusFilter
    });

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'Vehicle Management' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Maintain registered transport vehicles. Historical trips preserve vehicle type and number snapshots.'
        })
      ]),
      el('button', {
        className: 'btn btn-primary',
        text: showForm ? 'Close Form' : '+ Add Vehicle',
        attrs: { type: 'button' },
        on: {
          click: () => {
            if (showForm) {
              showForm = false;
              editingVehicle = null;
            } else {
              editingVehicle = null;
              showForm = true;
            }
            render();
          }
        }
      })
    ]);

    const elements = [header];

    if (showForm) {
      const isEdit = Boolean(editingVehicle);
      const typeInput = el('input', {
        className: 'input',
        attrs: {
          id: 'veh-type',
          type: 'text',
          required: true,
          placeholder: 'e.g. Tempo / 407 / 14ft / Truck',
          value: editingVehicle?.vehicle_type || ''
        }
      });
      const numberInput = el('input', {
        className: 'input',
        attrs: {
          id: 'veh-number',
          type: 'text',
          required: true,
          placeholder: 'e.g. MH-04-AB-1234',
          value: editingVehicle?.vehicle_number || ''
        }
      });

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
                  vehicle_type: typeInput.value,
                  vehicle_number: numberInput.value
                };
                if (isEdit) {
                  await vehicleService.updateVehicle(editingVehicle.id, payload);
                  showToast(`Updated vehicle ${payload.vehicle_number.toUpperCase()}.`, 'success');
                } else {
                  const created = await vehicleService.createVehicle(payload);
                  showToast(`Added vehicle ${created.vehicle_number}.`, 'success');
                }
                showForm = false;
                editingVehicle = null;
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
            text: isEdit ? `Edit Vehicle (${editingVehicle.vehicle_number})` : 'Add New Vehicle',
            attrs: { style: 'font-size: 1.05rem; margin-bottom: 14px;' }
          }),
          el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Vehicle Type *', attrs: { for: 'veh-type' } }),
              typeInput
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Vehicle Number *', attrs: { for: 'veh-number' } }),
              numberInput
            ])
          ]),
          el('div', { className: 'form-actions' }, [
            el('button', {
              className: 'btn btn-primary',
              text: isEdit ? 'Save Changes' : 'Create Vehicle',
              attrs: { type: 'submit' }
            }),
            el('button', {
              className: 'btn',
              text: 'Cancel',
              attrs: { type: 'button' },
              on: {
                click: () => {
                  showForm = false;
                  editingVehicle = null;
                  render();
                }
              }
            })
          ])
        ]
      );
      elements.push(formCard);
    }

    const searchInput = el('input', {
      className: 'input',
      attrs: {
        type: 'search',
        placeholder: 'Search by Vehicle Type or Number…',
        value: searchQuery,
        style: 'max-width: 320px;'
      },
      on: {
        input: () => {
          searchQuery = searchInput.value;
          renderTableOnly();
        }
      }
    });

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
      el('div', { className: 'toolbar-group' }, [searchInput, statusSelectFilter])
    ]);

    const tableContainer = el('div', { className: 'table-wrap' });

    function populateTable(rows) {
      clearElement(tableContainer);
      if (rows.length === 0) {
        tableContainer.appendChild(
          el('div', { className: 'empty-state' }, [
            el('p', { text: 'No vehicles match the current search/filter.' })
          ])
        );
        return;
      }

      const tbody = el('tbody');
      for (const veh of rows) {
        const isActive = veh.is_active !== false;
        const tr = el('tr', {}, [
          el('td', {}, [el('strong', { text: veh.vehicle_number })]),
          el('td', { text: veh.vehicle_type }),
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
                    editingVehicle = veh;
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
                      title: `${actionWord} ${veh.vehicle_number}?`,
                      message: isActive
                        ? `Deactivating "${veh.vehicle_number}" hides it from new trips while preserving historical trip records.`
                        : `Reactivating "${veh.vehicle_number}" allows selecting it on new trips again.`,
                      confirmLabel: actionWord,
                      danger: isActive
                    });
                    if (!ok) return;
                    try {
                      await vehicleService.setVehicleActive(veh.id, !isActive);
                      showToast(`Vehicle ${veh.vehicle_number} ${isActive ? 'deactivated' : 'reactivated'}.`, 'success');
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
            el('th', { text: 'Vehicle Number' }),
            el('th', { text: 'Vehicle Type' }),
            el('th', { text: 'Status' }),
            el('th', { text: 'Actions' })
          ])
        ]),
        tbody
      ]);

      tableContainer.appendChild(table);
    }

    async function renderTableOnly() {
      const filtered = await vehicleService.listVehicles({
        search: searchQuery,
        status: statusFilter
      });
      populateTable(filtered);
    }

    populateTable(vehicles);
    elements.push(toolbar, tableContainer);
    container.append(...elements);
  }

  await render();
}
