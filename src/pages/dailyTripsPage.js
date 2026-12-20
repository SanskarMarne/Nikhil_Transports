import { clearElement, el } from '../utils/sanitize.js';
import { showToast } from '../components/toast.js';
import { confirmAction, openModal } from '../components/modal.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';
import {
  formatDateParts,
  formatDisplayDate,
  getMonthName,
  getTodayLocalDateString,
  parseDateString
} from '../utils/dates.js';
import { formatINR } from '../utils/money.js';

function formatPaymentStateLabel(trip) {
  if (trip.company_type_snapshot === 'MONTHLY' || trip.payment_state === 'NOT_APPLICABLE') {
    return { text: 'N/A (Monthly)', pill: 'status-pill--info' };
  }
  if (trip.payment_state === 'PAID') {
    return { text: 'Paid (NIL due)', pill: 'status-pill--success' };
  }
  if (trip.payment_state === 'PARTIALLY_PAID') {
    return {
      text: `Partial · Paid ${formatINR(trip.paid_amount_paise)} · Due ${formatINR(trip.remaining_paise)}`,
      pill: 'status-pill--warning'
    };
  }
  return {
    text: `Pending (${formatINR(trip.remaining_paise)} due)`,
    pill: 'status-pill--danger'
  };
}

function formatPaymentMethods(trip) {
  if (trip.company_type_snapshot === 'MONTHLY') return '—';
  if (!trip.payments || trip.payments.length === 0) return '—';
  const uniqueMethods = Array.from(new Set(trip.payments.map((p) => p.payment_method)));
  return uniqueMethods.join(', ');
}

export async function renderDailyTripsPage(container, context) {
  const { dailyTripService, paymentLedgerService, tripReportService, companyService, vehicleService } =
    context.services;

  let activeTab = 'browse'; // 'browse' | 'reports'
  let selectedYear = null;
  let selectedMonth = null;
  let selectedFileId = null;
  let editingTrip = null;

  // Report filter state
  let reportSubTab = 'trips'; // 'trips' | 'receipts' | 'pendingAsOf'
  let tripFilters = {
    startDate: '',
    endDate: '',
    vehicleId: 'ALL',
    companyQuery: '',
    companyType: 'ALL',
    paymentStatus: 'ALL',
    paymentMethod: 'ALL'
  };
  let receiptFilters = {
    startDate: '',
    endDate: '',
    paymentMethod: 'ALL'
  };
  let pendingAsOfDate = getTodayLocalDateString();

  function openNewDailyFileDialog(defaultYear, defaultMonth) {
    const today = getTodayLocalDateString();
    const todayParts = parseDateString(today);
    let initialDate = today;
    if (defaultYear && defaultMonth) {
      if (todayParts.year !== defaultYear || todayParts.month !== defaultMonth) {
        initialDate = formatDateParts(defaultYear, defaultMonth, 1);
      }
    } else if (defaultYear && todayParts.year !== defaultYear) {
      initialDate = formatDateParts(defaultYear, 1, 1);
    }

    const dateInput = el('input', {
      className: 'input',
      attrs: { id: 'new-df-date', type: 'date', required: true, value: initialDate }
    });
    const nameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'new-df-name',
        type: 'text',
        placeholder: `Daily Trips - ${formatDisplayDate(initialDate)}`
      }
    });

    dateInput.addEventListener('change', () => {
      if (dateInput.value) {
        nameInput.placeholder = `Daily Trips - ${formatDisplayDate(dateInput.value)}`;
      }
    });

    let modalCtrl = null;
    const form = el(
      'form',
      {
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              const entryDate = dateInput.value;
              const existing = await dailyTripService.findFilesByEntryDate(entryDate);
              let allowDuplicateDate = false;
              if (existing.length > 0) {
                const confirmed = await confirmAction({
                  title: 'File Already Exists for This Date',
                  message: `${existing.length} daily trip file(s) already exist for ${formatDisplayDate(entryDate)}. Do you want to create another file for this same Entry Date?`,
                  confirmLabel: 'Create Another File',
                  danger: false
                });
                if (!confirmed) return;
                allowDuplicateDate = true;
              }

              const created = await dailyTripService.createDailyFile({
                entryDate,
                fileName: nameInput.value,
                allowDuplicateDate
              });

              modalCtrl?.close();
              selectedYear = created.entry_year;
              selectedMonth = created.entry_month;
              selectedFileId = created.id;
              editingTrip = null;
              showToast(`Created "${created.file_name}" under ${getMonthName(created.entry_month)} ${created.entry_year}.`, 'success');
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 12px;' } }, [
          el('label', { className: 'form-label', text: 'Entry Date (Official Trip Date) *', attrs: { for: 'new-df-date' } }),
          dateInput,
          el('span', { className: 'form-help', text: 'File will be placed in the Year and Month folder of this Entry Date (late entries supported).' })
        ]),
        el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 16px;' } }, [
          el('label', { className: 'form-label', text: 'File Display Name', attrs: { for: 'new-df-name' } }),
          nameInput
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Create Daily File', attrs: { type: 'submit' } })
        ])
      ]
    );

    modalCtrl = openModal({ title: 'New Daily Trip File', content: form });
  }

  function openRenameFileDialog(file) {
    const nameInput = el('input', {
      className: 'input',
      attrs: { id: 'rename-df-input', type: 'text', required: true, value: file.file_name }
    });
    let modalCtrl = null;
    const form = el(
      'form',
      {
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              const updated = await dailyTripService.renameDailyFile(file.id, nameInput.value);
              modalCtrl?.close();
              showToast(`Renamed file to "${updated.file_name}". Entry Date unchanged.`, 'success');
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('p', {
          className: 'form-help',
          text: `Entry Date remains ${formatDisplayDate(file.entry_date)}.`,
          attrs: { style: 'margin-top: 0;' }
        }),
        el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 14px;' } }, [
          el('label', { className: 'form-label', text: 'New File Name *', attrs: { for: 'rename-df-input' } }),
          nameInput
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Save Name', attrs: { type: 'submit' } })
        ])
      ]
    );
    modalCtrl = openModal({ title: 'Rename Daily Trip File', content: form });
  }

  function openChangeDateDialog(file) {
    const dateInput = el('input', {
      className: 'input',
      attrs: { id: 'change-df-date', type: 'date', required: true, value: file.entry_date }
    });
    let modalCtrl = null;
    const form = el(
      'form',
      {
        on: {
          submit: async (e) => {
            e.preventDefault();
            const newDate = dateInput.value;
            if (newDate === file.entry_date) {
              modalCtrl?.close();
              return;
            }
            const ok = await confirmAction({
              title: 'Confirm Entry Date Relocation',
              message: `Change Entry Date from ${formatDisplayDate(file.entry_date)} to ${formatDisplayDate(newDate)}? This moves the file and updates the business date of all trips inside it.`,
              confirmLabel: 'Move to New Date'
            });
            if (!ok) return;

            try {
              const updated = await dailyTripService.changeDailyFileEntryDate(file.id, newDate);
              modalCtrl?.close();
              selectedYear = updated.entry_year;
              selectedMonth = updated.entry_month;
              showToast(
                `Moved file to ${getMonthName(updated.entry_month)} ${updated.entry_year} (${formatDisplayDate(updated.entry_date)}).`,
                'success'
              );
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('div', { className: 'alert-box alert-box--warning' }, [
          el('span', {
            text: 'Changing Entry Date moves this file to the new Year/Month folder and updates all trips inside it.'
          })
        ]),
        el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 14px;' } }, [
          el('label', { className: 'form-label', text: 'New Entry Date *', attrs: { for: 'change-df-date' } }),
          dateInput
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Update Entry Date', attrs: { type: 'submit' } })
        ])
      ]
    );
    modalCtrl = openModal({ title: 'Change Entry Date', content: form });
  }

  function openRecordPaymentDialog(trip) {
    const remainingRupees = (trip.remaining_paise / 100).toFixed(2);
    const dateInput = el('input', {
      className: 'input',
      attrs: { id: 'pay-date', type: 'date', required: true, value: getTodayLocalDateString() }
    });
    const methodSelect = el('select', { className: 'select', attrs: { id: 'pay-method', required: true } }, [
      el('option', { text: 'CASH', attrs: { value: 'CASH' } }),
      el('option', { text: 'UPI', attrs: { value: 'UPI' } })
    ]);
    const amountInput = el('input', {
      className: 'input',
      attrs: {
        id: 'pay-amount',
        type: 'number',
        step: '0.01',
        min: '0.01',
        max: remainingRupees,
        required: true,
        value: remainingRupees
      }
    });
    const notesInput = el('input', {
      className: 'input',
      attrs: { id: 'pay-notes', type: 'text', placeholder: 'Optional receipt note / reference' }
    });

    let modalCtrl = null;
    const form = el(
      'form',
      {
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              const res = await paymentLedgerService.recordPayment({
                tripId: trip.id,
                paymentDate: dateInput.value,
                paymentMethod: methodSelect.value,
                amountRupees: amountInput.value,
                notes: notesInput.value
              });
              modalCtrl?.close();
              showToast(
                res.remaining_paise === 0
                  ? 'Payment recorded. Trip is now Fully Paid (NIL due).'
                  : `Partial payment recorded. Remaining balance: ${formatINR(res.remaining_paise)}.`,
                'success'
              );
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('div', { className: 'alert-box alert-box--info' }, [
          el('div', { text: `${trip.company_code_snapshot} — ${trip.company_name_snapshot}` }),
          el('div', {
            text: `Trip Date: ${formatDisplayDate(trip.entry_date)} · Total: ${formatINR(trip.charges_paise)} · Remaining: ${formatINR(trip.remaining_paise)}`
          })
        ]),
        el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Payment Date *', attrs: { for: 'pay-date' } }),
            dateInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Payment Method *', attrs: { for: 'pay-method' } }),
            methodSelect
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Amount Received (₹) *', attrs: { for: 'pay-amount' } }),
            amountInput,
            el('span', { className: 'form-help', text: `Enter partial amount or full ${formatINR(trip.remaining_paise)}.` })
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Notes', attrs: { for: 'pay-notes' } }),
            notesInput
          ])
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Save Payment Entry', attrs: { type: 'submit' } })
        ])
      ]
    );

    modalCtrl = openModal({ title: 'Record Payment (Append-Only Ledger)', content: form });
  }

  async function openPaymentHistoryDialog(trip) {
    const payments = await paymentLedgerService.getPaymentsForTrip(trip.id);

    const content = el('div', {}, [
      el('div', { className: 'alert-box alert-box--info' }, [
        el('div', { text: `${trip.company_code_snapshot} — ${trip.company_name_snapshot}` }),
        el('div', {
          text: `Trip Date: ${formatDisplayDate(trip.entry_date)} · Charges: ${formatINR(trip.charges_paise)} · Paid: ${formatINR(trip.paid_amount_paise)} · Remaining: ${formatINR(trip.remaining_paise)}`
        })
      ]),
      payments.length === 0
        ? el('p', { className: 'form-help', text: 'No payment transactions recorded for this trip yet.' })
        : el('div', { className: 'table-wrap' }, [
            el('table', { className: 'data-table' }, [
              el('thead', {}, [
                el('tr', {}, [
                  el('th', { text: 'Payment Date' }),
                  el('th', { text: 'Method' }),
                  el('th', { text: 'Amount' }),
                  el('th', { text: 'Notes' })
                ])
              ]),
              el(
                'tbody',
                {},
                payments.map((p) =>
                  el('tr', {}, [
                    el('td', { text: formatDisplayDate(p.payment_date) }),
                    el('td', { text: p.payment_method }),
                    el('td', { text: formatINR(p.amount_received_paise) }),
                    el('td', { text: p.notes || '—' })
                  ])
                )
              )
            ])
          ])
    ]);

    openModal({ title: `Payment History (Sr. #${trip.serial_number})`, content, maxWidth: '620px' });
  }

  async function renderBrowseView(root) {
    // Breadcrumb
    const crumbs = el('nav', { className: 'breadcrumb', attrs: { 'aria-label': 'Daily Trips hierarchy' } });
    crumbs.appendChild(
      el('button', {
        className: selectedYear === null ? 'breadcrumb-link breadcrumb-current' : 'breadcrumb-link',
        text: 'All Years',
        attrs: { type: 'button' },
        on: {
          click: () => {
            selectedYear = null;
            selectedMonth = null;
            selectedFileId = null;
            editingTrip = null;
            render();
          }
        }
      })
    );

    if (selectedYear !== null) {
      crumbs.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));
      crumbs.appendChild(
        el('button', {
          className: selectedMonth === null ? 'breadcrumb-link breadcrumb-current' : 'breadcrumb-link',
          text: String(selectedYear),
          attrs: { type: 'button' },
          on: {
            click: () => {
              selectedMonth = null;
              selectedFileId = null;
              editingTrip = null;
              render();
            }
          }
        })
      );
    }

    if (selectedMonth !== null) {
      crumbs.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));
      crumbs.appendChild(
        el('button', {
          className: selectedFileId === null ? 'breadcrumb-link breadcrumb-current' : 'breadcrumb-link',
          text: getMonthName(selectedMonth),
          attrs: { type: 'button' },
          on: {
            click: () => {
              selectedFileId = null;
              editingTrip = null;
              render();
            }
          }
        })
      );
    }

    root.appendChild(crumbs);

    // Level 1: Years
    if (selectedYear === null) {
      const years = await dailyTripService.listAvailableYears();
      const toolbar = el('div', { className: 'toolbar' }, [
        el('p', {
          className: 'section-subtitle',
          text: 'Select a year folder (grouped by Entry Date) or create a daily trip file for any date.'
        }),
        el('button', {
          className: 'btn btn-primary',
          text: '+ New Daily Trip File',
          attrs: { type: 'button' },
          on: { click: () => openNewDailyFileDialog(null, null) }
        })
      ]);

      const grid = el('div', { className: 'folder-grid' });
      for (const yr of years) {
        const monthSummaries = await dailyTripService.getYearMonthSummaries(yr);
        const totalFiles = monthSummaries.reduce((acc, m) => acc + m.fileCount, 0);
        const totalTrips = monthSummaries.reduce((acc, m) => acc + m.tripCount, 0);
        const totalPaise = monthSummaries.reduce((acc, m) => acc + m.totalChargesPaise, 0);

        grid.appendChild(
          el(
            'button',
            {
              className: 'folder-tile',
              attrs: { type: 'button' },
              on: {
                click: () => {
                  selectedYear = yr;
                  render();
                }
              }
            },
            [
              el('span', { className: 'folder-tile-title', text: `${yr}` }),
              el('span', {
                className: 'folder-tile-meta',
                text: `${totalFiles} Files · ${totalTrips} Trips`
              }),
              el('span', { className: 'folder-tile-meta', text: `Total: ${formatINR(totalPaise)}` })
            ]
          )
        );
      }

      root.append(toolbar, grid);
      return;
    }

    // Level 2: 12 Months inside Year
    if (selectedMonth === null) {
      const months = await dailyTripService.getYearMonthSummaries(selectedYear);
      const toolbar = el('div', { className: 'toolbar' }, [
        el('h3', { className: 'section-title', text: `${selectedYear} — 12 Month Folders`, attrs: { style: 'font-size: 1.05rem;' } }),
        el('button', {
          className: 'btn btn-primary',
          text: '+ New Daily Trip File',
          attrs: { type: 'button' },
          on: { click: () => openNewDailyFileDialog(selectedYear, null) }
        })
      ]);

      const grid = el('div', { className: 'folder-grid' });
      for (const m of months) {
        grid.appendChild(
          el(
            'button',
            {
              className: 'folder-tile',
              attrs: { type: 'button' },
              on: {
                click: () => {
                  selectedMonth = m.month;
                  render();
                }
              }
            },
            [
              el('span', { className: 'folder-tile-title', text: getMonthName(m.month) }),
              el('span', {
                className: 'folder-tile-meta',
                text: `${m.fileCount} Files · ${m.tripCount} Trips`
              }),
              el('span', {
                className: 'folder-tile-meta',
                text: m.totalChargesPaise > 0 ? `Total: ${formatINR(m.totalChargesPaise)}` : 'No trips yet'
              })
            ]
          )
        );
      }
      root.append(toolbar, grid);
      return;
    }

    // Level 3: Daily Trip Files inside Month
    if (selectedFileId === null) {
      const files = await dailyTripService.listDailyFilesInMonth(selectedYear, selectedMonth);
      const toolbar = el('div', { className: 'toolbar' }, [
        el('h3', {
          className: 'section-title',
          text: `${getMonthName(selectedMonth)} ${selectedYear} — Daily Trip Files`,
          attrs: { style: 'font-size: 1.05rem;' }
        }),
        el('button', {
          className: 'btn btn-primary',
          text: '+ New Daily Trip File',
          attrs: { type: 'button' },
          on: { click: () => openNewDailyFileDialog(selectedYear, selectedMonth) }
        })
      ]);

      const wrap = el('div', { className: 'table-wrap' });
      if (files.length === 0) {
        wrap.appendChild(
          el('div', { className: 'empty-state' }, [
            el('p', {
              text: `No daily trip files for ${getMonthName(selectedMonth)} ${selectedYear} yet. Click "+ New Daily Trip File" to create one.`
            })
          ])
        );
      } else {
        const tbody = el('tbody');
        for (const f of files) {
          tbody.appendChild(
            el('tr', {}, [
              el('td', {}, [el('strong', { text: formatDisplayDate(f.entry_date) })]),
              el('td', { text: f.file_name }),
              el('td', { text: String(f.trip_count) }),
              el('td', { text: formatINR(f.total_charges_paise) }),
              el('td', {
                text: f.local_pending_paise > 0 ? formatINR(f.local_pending_paise) : 'NIL'
              }),
              el('td', { text: formatDisplayDate(f.created_at.slice(0, 10)) }),
              el('td', {}, [
                el('div', { className: 'table-actions' }, [
                  el('button', {
                    className: 'btn btn-primary btn-sm',
                    text: 'Open',
                    attrs: { type: 'button' },
                    on: {
                      click: () => {
                        selectedFileId = f.id;
                        editingTrip = null;
                        render();
                      }
                    }
                  }),
                  el('button', {
                    className: 'btn btn-sm',
                    text: 'Rename',
                    attrs: { type: 'button' },
                    on: { click: () => openRenameFileDialog(f) }
                  }),
                  el('button', {
                    className: 'btn btn-sm',
                    text: 'Change Date',
                    attrs: { type: 'button' },
                    on: { click: () => openChangeDateDialog(f) }
                  }),
                  el('button', {
                    className: 'btn btn-danger btn-sm',
                    text: 'Delete',
                    attrs: { type: 'button' },
                    on: {
                      click: async () => {
                        const ok = await confirmAction({
                          title: `Delete "${f.file_name}"?`,
                          message: `This will remove the daily file (${formatDisplayDate(f.entry_date)}) and its ${f.trip_count} trip record(s).`,
                          confirmLabel: 'Delete File',
                          danger: true
                        });
                        if (!ok) return;
                        try {
                          await dailyTripService.deleteDailyFile(f.id);
                          showToast('Daily trip file deleted.', 'info');
                          await render();
                        } catch (err) {
                          showToast(getUserFriendlyErrorMessage(err), 'error');
                        }
                      }
                    }
                  })
                ])
              ])
            ])
          );
        }

        wrap.appendChild(
          el('table', { className: 'data-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: 'Entry Date' }),
                el('th', { text: 'File Name' }),
                el('th', { text: 'Trips' }),
                el('th', { text: 'Total Charges' }),
                el('th', { text: 'Local Pending' }),
                el('th', { text: 'Created On' }),
                el('th', { text: 'Actions' })
              ])
            ]),
            tbody
          ])
        );
      }

      root.append(toolbar, wrap);
      return;
    }

    // Level 4: Daily File Detail & Trip Entry
    const [{ file, trips, summary }, activeCompanies, activeVehicles] = await Promise.all([
      dailyTripService.getDailyFileDetails(selectedFileId),
      companyService.listCompanies({ status: 'ACTIVE' }),
      vehicleService.listVehicles({ status: 'ACTIVE' })
    ]);

    crumbs.appendChild(el('span', { className: 'breadcrumb-sep', text: '/' }));
    crumbs.appendChild(el('span', { className: 'breadcrumb-current', text: file.file_name }));

    const fileHeader = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h3', { className: 'section-title', text: file.file_name, attrs: { style: 'font-size: 1.15rem;' } }),
        el('p', {
          className: 'section-subtitle',
          text: `Entry Date: ${formatDisplayDate(file.entry_date)} · Record Created: ${formatDisplayDate(file.created_at.slice(0, 10))}`
        })
      ]),
      el('div', { className: 'table-actions' }, [
        el('button', {
          className: 'btn btn-sm',
          text: 'Rename File',
          attrs: { type: 'button' },
          on: { click: () => openRenameFileDialog(file) }
        }),
        el('button', {
          className: 'btn btn-sm',
          text: 'Change Entry Date',
          attrs: { type: 'button' },
          on: { click: () => openChangeDateDialog(file) }
        })
      ])
    ]);

    const summaryGrid = el('div', { className: 'card-grid' }, [
      el('div', { className: 'card' }, [
        el('h4', { className: 'card-title', text: 'Trip Count' }),
        el('p', { className: 'card-value', text: String(summary.tripCount) })
      ]),
      el('div', { className: 'card' }, [
        el('h4', { className: 'card-title', text: 'Daily Total Charges' }),
        el('p', { className: 'card-value', text: formatINR(summary.totalChargesPaise) })
      ]),
      el('div', { className: 'card' }, [
        el('h4', { className: 'card-title', text: 'Local Paid / Pending' }),
        el('p', {
          className: 'card-value',
          text: `${formatINR(summary.totalLocalPaidPaise)} / ${formatINR(summary.totalLocalPendingPaise)}`
        })
      ]),
      el('div', { className: 'card' }, [
        el('h4', { className: 'card-title', text: 'Monthly Co. Total' }),
        el('p', { className: 'card-value', text: formatINR(summary.totalMonthlyChargesPaise) })
      ])
    ]);

    // Trip Add / Edit Form
    const isEditing = Boolean(editingTrip);
    const vehicleSelect = el(
      'select',
      { className: 'select', attrs: { id: 'trip-vehicle', required: true } },
      [
        el('option', { text: 'Select Vehicle…', attrs: { value: '' } }),
        ...activeVehicles.map((v) =>
          el('option', {
            text: `${v.vehicle_number} (${v.vehicle_type})`,
            attrs: { value: v.id, selected: editingTrip?.vehicle_id === v.id }
          })
        )
      ]
    );

    const companyCodeQuickInput = el('input', {
      className: 'input',
      attrs: {
        id: 'trip-company-code',
        type: 'text',
        placeholder: 'Type ID (e.g. COM-001)',
        disabled: isEditing,
        value: editingTrip?.company_code_snapshot || ''
      }
    });

    const companySelect = el(
      'select',
      {
        className: 'select',
        attrs: { id: 'trip-company', required: true, disabled: isEditing }
      },
      [
        el('option', { text: 'Select Company…', attrs: { value: '' } }),
        ...activeCompanies.map((c) =>
          el('option', {
            text: `${c.company_code} — ${c.name} (${c.company_type})`,
            attrs: { value: c.id, selected: editingTrip?.company_id === c.id }
          })
        )
      ]
    );

    const companyAutofillBadge = el('span', { className: 'form-help' });
    const particularsInput = el('input', {
      className: 'input',
      attrs: {
        id: 'trip-particulars',
        type: 'text',
        placeholder: 'Optional route / load / particulars notes',
        value: editingTrip?.particulars || ''
      }
    });
    const chargesInput = el('input', {
      className: 'input',
      attrs: {
        id: 'trip-charges',
        type: 'number',
        step: '0.01',
        min: '0.01',
        required: true,
        placeholder: '0.00',
        value: editingTrip ? (editingTrip.charges_paise / 100).toFixed(2) : ''
      }
    });

    // LOCAL Payment Controls (hidden for MONTHLY companies and hidden during edit since ledger is append-only)
    const localPaymentSection = el('div', { className: 'form-grid', attrs: { style: 'margin-top: 12px;' } });
    const monthlyPaymentNotice = el('div', {
      className: 'alert-box alert-box--info',
      attrs: { style: 'margin-top: 12px;', hidden: true }
    }, [
      el('span', {
        text: 'MONTHLY company selected — daily payment controls are hidden. Charges accumulate for Monthly Bill.'
      })
    ]);

    const initModeSelect = el('select', { className: 'select', attrs: { id: 'trip-pay-mode' } }, [
      el('option', { text: 'Pending (Outstanding)', attrs: { value: 'PENDING' } }),
      el('option', { text: 'Paid (Full Settlement)', attrs: { value: 'PAID' } }),
      el('option', { text: 'Partially Paid', attrs: { value: 'PARTIAL' } })
    ]);
    const initMethodSelect = el('select', { className: 'select', attrs: { id: 'trip-pay-method' } }, [
      el('option', { text: 'CASH', attrs: { value: 'CASH' } }),
      el('option', { text: 'UPI', attrs: { value: 'UPI' } })
    ]);
    const initPayDateInput = el('input', {
      className: 'input',
      attrs: { id: 'trip-pay-date', type: 'date', value: file.entry_date }
    });
    const initPartialAmountInput = el('input', {
      className: 'input',
      attrs: {
        id: 'trip-pay-partial',
        type: 'number',
        step: '0.01',
        min: '0.01',
        placeholder: 'Partial amount (₹)'
      }
    });

    const methodField = el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: 'Payment Method *', attrs: { for: 'trip-pay-method' } }),
      initMethodSelect
    ]);
    const payDateField = el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: 'Payment Date *', attrs: { for: 'trip-pay-date' } }),
      initPayDateInput
    ]);
    const partialAmountField = el('div', { className: 'form-field' }, [
      el('label', { className: 'form-label', text: 'Initial Partial Amount (₹) *', attrs: { for: 'trip-pay-partial' } }),
      initPartialAmountInput
    ]);

    localPaymentSection.append(
      el('div', { className: 'form-field' }, [
        el('label', { className: 'form-label', text: 'Payment Status *', attrs: { for: 'trip-pay-mode' } }),
        initModeSelect
      ]),
      methodField,
      payDateField,
      partialAmountField
    );

    function syncPaymentFieldsVisibility() {
      const paymentInputs = [
        initModeSelect,
        initMethodSelect,
        initPayDateInput,
        initPartialAmountInput
      ];

      if (isEditing) {
        localPaymentSection.hidden = true;
        localPaymentSection.style.display = 'none';
        monthlyPaymentNotice.hidden = true;
        monthlyPaymentNotice.style.display = 'none';
        for (const inp of paymentInputs) inp.disabled = true;
        return;
      }

      const company = activeCompanies.find((c) => c.id === companySelect.value);
      if (!company) {
        companyAutofillBadge.textContent = 'Select or type Company ID to autofill name & type.';
        localPaymentSection.hidden = true;
        localPaymentSection.style.display = 'none';
        monthlyPaymentNotice.hidden = true;
        monthlyPaymentNotice.style.display = 'none';
        for (const inp of paymentInputs) inp.disabled = true;
        return;
      }

      companyAutofillBadge.textContent = `${company.name} · Type: ${company.company_type}`;
      if (company.company_type === 'MONTHLY') {
        localPaymentSection.hidden = true;
        localPaymentSection.style.display = 'none';
        monthlyPaymentNotice.hidden = false;
        monthlyPaymentNotice.style.display = '';
        initModeSelect.value = 'PENDING';
        initPartialAmountInput.value = '';
        for (const inp of paymentInputs) inp.disabled = true;
      } else {
        monthlyPaymentNotice.hidden = true;
        monthlyPaymentNotice.style.display = 'none';
        localPaymentSection.hidden = false;
        localPaymentSection.style.display = '';
        for (const inp of paymentInputs) inp.disabled = false;
        const mode = initModeSelect.value;
        const showMethodAndDate = mode === 'PAID' || mode === 'PARTIAL';
        methodField.hidden = !showMethodAndDate;
        methodField.style.display = showMethodAndDate ? '' : 'none';
        payDateField.hidden = !showMethodAndDate;
        payDateField.style.display = showMethodAndDate ? '' : 'none';
        partialAmountField.hidden = mode !== 'PARTIAL';
        partialAmountField.style.display = mode === 'PARTIAL' ? '' : 'none';
        initMethodSelect.disabled = !showMethodAndDate;
        initPayDateInput.disabled = !showMethodAndDate;
        initPartialAmountInput.disabled = mode !== 'PARTIAL';
      }
    }

    companySelect.addEventListener('change', () => {
      const company = activeCompanies.find((c) => c.id === companySelect.value);
      companyCodeQuickInput.value = company ? company.company_code : '';
      syncPaymentFieldsVisibility();
    });

    companyCodeQuickInput.addEventListener('input', () => {
      const typed = companyCodeQuickInput.value.trim().toUpperCase();
      const matched = activeCompanies.find((c) => c.company_code === typed);
      if (matched) {
        companySelect.value = matched.id;
      }
      syncPaymentFieldsVisibility();
    });

    initModeSelect.addEventListener('change', syncPaymentFieldsVisibility);
    syncPaymentFieldsVisibility();

    const tripForm = el(
      'form',
      {
        className: 'card',
        attrs: { style: 'margin-bottom: 18px;' },
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              if (isEditing) {
                await dailyTripService.updateTrip(editingTrip.id, {
                  vehicleId: vehicleSelect.value,
                  chargesRupees: chargesInput.value,
                  particulars: particularsInput.value
                });
                showToast(`Updated trip Sr. #${editingTrip.serial_number}.`, 'success');
                editingTrip = null;
              } else {
                await dailyTripService.addTrip({
                  dailyTripFileId: file.id,
                  vehicleId: vehicleSelect.value,
                  companyId: companySelect.value,
                  chargesRupees: chargesInput.value,
                  particulars: particularsInput.value,
                  initialPaymentMode: initModeSelect.value,
                  paymentMethod: initMethodSelect.value,
                  initialPaidRupees: initPartialAmountInput.value,
                  paymentDate: initPayDateInput.value
                });
                showToast('Trip saved to daily file.', 'success');
              }
              await render();
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('h4', {
          className: 'section-title',
          text: isEditing ? `Edit Trip (Sr. #${editingTrip.serial_number})` : 'Add Trip Entry',
          attrs: { style: 'font-size: 1rem; margin-bottom: 12px;' }
        }),
        activeCompanies.length === 0 || activeVehicles.length === 0
          ? el('div', { className: 'alert-box alert-box--warning' }, [
              el('span', {
                text: 'You need at least one active Company and one active Vehicle before adding trips.'
              })
            ])
          : null,
        el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Vehicle *', attrs: { for: 'trip-vehicle' } }),
            vehicleSelect
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Company ID Quick Lookup', attrs: { for: 'trip-company-code' } }),
            companyCodeQuickInput
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Company *', attrs: { for: 'trip-company' } }),
            companySelect,
            companyAutofillBadge
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Charges (₹) *', attrs: { for: 'trip-charges' } }),
            chargesInput
          ]),
          el('div', { className: 'form-field form-field--full' }, [
            el('label', { className: 'form-label', text: 'Particulars / Notes (Optional)', attrs: { for: 'trip-particulars' } }),
            particularsInput
          ])
        ]),
        monthlyPaymentNotice,
        localPaymentSection,
        el('div', { className: 'form-actions' }, [
          el('button', {
            className: 'btn btn-primary',
            text: isEditing ? 'Save Trip Changes' : 'Add Trip',
            attrs: {
              type: 'submit',
              disabled: activeCompanies.length === 0 || activeVehicles.length === 0
            }
          }),
          isEditing
            ? el('button', {
                className: 'btn',
                text: 'Cancel Edit',
                attrs: { type: 'button' },
                on: {
                  click: () => {
                    editingTrip = null;
                    render();
                  }
                }
              })
            : null
        ])
      ]
    );

    // Trips Table
    const tableWrap = el('div', { className: 'table-wrap' });
    if (trips.length === 0) {
      tableWrap.appendChild(
        el('div', { className: 'empty-state' }, [
          el('p', { text: 'No trips added to this daily file yet.' })
        ])
      );
    } else {
      const tbody = el('tbody');
      for (const trip of trips) {
        const statusInfo = formatPaymentStateLabel(trip);
        const isLocal = trip.company_type_snapshot === 'LOCAL';
        const hasRemaining = isLocal && trip.remaining_paise > 0;

        const rowActions = [
          hasRemaining
            ? el('button', {
                className: 'btn btn-primary btn-sm',
                text: 'Record Payment',
                attrs: { type: 'button' },
                on: { click: () => openRecordPaymentDialog(trip) }
              })
            : null,
          isLocal
            ? el('button', {
                className: 'btn btn-sm',
                text: `Payments (${trip.payments.length})`,
                attrs: { type: 'button' },
                on: { click: () => openPaymentHistoryDialog(trip) }
              })
            : null,
          el('button', {
            className: 'btn btn-sm',
            text: 'Edit',
            attrs: { type: 'button' },
            on: {
              click: () => {
                editingTrip = trip;
                render();
              }
            }
          }),
          el('button', {
            className: 'btn btn-danger btn-sm',
            text: 'Delete',
            attrs: { type: 'button' },
            on: {
              click: async () => {
                const ok = await confirmAction({
                  title: `Delete Trip Sr. #${trip.serial_number}?`,
                  message: `Remove ${trip.company_code_snapshot} (${formatINR(trip.charges_paise)}) from this daily file?`,
                  confirmLabel: 'Delete Trip',
                  danger: true
                });
                if (!ok) return;
                try {
                  await dailyTripService.deleteTrip(trip.id);
                  if (editingTrip?.id === trip.id) editingTrip = null;
                  showToast('Trip removed.', 'info');
                  await render();
                } catch (err) {
                  showToast(getUserFriendlyErrorMessage(err), 'error');
                }
              }
            }
          })
        ].filter(Boolean);

        tbody.appendChild(
          el('tr', {}, [
            el('td', { text: String(trip.serial_number) }),
            el('td', { text: `${trip.vehicle_number_snapshot} (${trip.vehicle_type_snapshot})` }),
            el('td', {}, [el('strong', { text: trip.company_code_snapshot })]),
            el('td', { text: trip.company_name_snapshot }),
            el('td', { text: trip.particulars || '—' }),
            el('td', {}, [el('strong', { text: formatINR(trip.charges_paise) })]),
            el('td', { text: formatPaymentMethods(trip) }),
            el('td', {}, [
              el('span', { className: `status-pill ${statusInfo.pill}`, text: statusInfo.text })
            ]),
            el('td', {}, [el('div', { className: 'table-actions' }, rowActions)])
          ])
        );
      }

      tableWrap.appendChild(
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Sr. No.' }),
              el('th', { text: 'Vehicle' }),
              el('th', { text: 'Company ID' }),
              el('th', { text: 'Company Name' }),
              el('th', { text: 'Particulars' }),
              el('th', { text: 'Charges' }),
              el('th', { text: 'Payment Method' }),
              el('th', { text: 'Payment Status' }),
              el('th', { text: 'Actions' })
            ])
          ]),
          tbody
        ])
      );
    }

    root.append(fileHeader, summaryGrid, tripForm, tableWrap);
  }

  async function renderReportsView(root) {
    const subTabs = el('div', { className: 'tab-bar' }, [
      el('button', {
        className: `tab-btn ${reportSubTab === 'trips' ? 'is-active' : ''}`.trim(),
        text: 'Search Trips (by Trip Entry Date)',
        attrs: { type: 'button' },
        on: {
          click: () => {
            reportSubTab = 'trips';
            render();
          }
        }
      }),
      el('button', {
        className: `tab-btn ${reportSubTab === 'receipts' ? 'is-active' : ''}`.trim(),
        text: 'Payment Receipts (by Payment Date)',
        attrs: { type: 'button' },
        on: {
          click: () => {
            reportSubTab = 'receipts';
            render();
          }
        }
      }),
      el('button', {
        className: `tab-btn ${reportSubTab === 'pendingAsOf' ? 'is-active' : ''}`.trim(),
        text: 'Pending Balance As-Of Date',
        attrs: { type: 'button' },
        on: {
          click: () => {
            reportSubTab = 'pendingAsOf';
            render();
          }
        }
      })
    ]);

    root.appendChild(subTabs);

    if (reportSubTab === 'trips') {
      const vehicles = await vehicleService.listVehicles({ status: 'ALL' });
      const startIn = el('input', {
        className: 'input',
        attrs: { type: 'date', value: tripFilters.startDate }
      });
      const endIn = el('input', {
        className: 'input',
        attrs: { type: 'date', value: tripFilters.endDate }
      });
      const companyIn = el('input', {
        className: 'input',
        attrs: { type: 'search', placeholder: 'Company ID, Name or Particulars…', value: tripFilters.companyQuery }
      });
      const vehicleSel = el('select', { className: 'select' }, [
        el('option', { text: 'All Vehicles', attrs: { value: 'ALL', selected: tripFilters.vehicleId === 'ALL' } }),
        ...vehicles.map((v) =>
          el('option', {
            text: `${v.vehicle_number} (${v.vehicle_type})`,
            attrs: { value: v.id, selected: tripFilters.vehicleId === v.id }
          })
        )
      ]);
      const statusSel = el('select', { className: 'select' }, [
        el('option', { text: 'All Payment Statuses', attrs: { value: 'ALL', selected: tripFilters.paymentStatus === 'ALL' } }),
        el('option', { text: 'Pending', attrs: { value: 'PENDING', selected: tripFilters.paymentStatus === 'PENDING' } }),
        el('option', { text: 'Partially Paid', attrs: { value: 'PARTIALLY_PAID', selected: tripFilters.paymentStatus === 'PARTIALLY_PAID' } }),
        el('option', { text: 'Paid', attrs: { value: 'PAID', selected: tripFilters.paymentStatus === 'PAID' } }),
        el('option', { text: 'N/A (Monthly)', attrs: { value: 'NOT_APPLICABLE', selected: tripFilters.paymentStatus === 'NOT_APPLICABLE' } })
      ]);
      const methodSel = el('select', { className: 'select' }, [
        el('option', { text: 'All Methods', attrs: { value: 'ALL', selected: tripFilters.paymentMethod === 'ALL' } }),
        el('option', { text: 'CASH', attrs: { value: 'CASH', selected: tripFilters.paymentMethod === 'CASH' } }),
        el('option', { text: 'UPI', attrs: { value: 'UPI', selected: tripFilters.paymentMethod === 'UPI' } })
      ]);

      const filterForm = el(
        'form',
        {
          className: 'card',
          attrs: { style: 'margin-bottom: 16px;' },
          on: {
            submit: (e) => {
              e.preventDefault();
              tripFilters = {
                startDate: startIn.value,
                endDate: endIn.value,
                vehicleId: vehicleSel.value,
                companyQuery: companyIn.value,
                companyType: 'ALL',
                paymentStatus: statusSel.value,
                paymentMethod: methodSel.value
              };
              render();
            }
          }
        },
        [
          el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Trip Entry Start Date' }),
              startIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Trip Entry End Date' }),
              endIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Company / Particulars' }),
              companyIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Vehicle' }),
              vehicleSel
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Payment Status' }),
              statusSel
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Payment Method' }),
              methodSel
            ])
          ]),
          el('div', { className: 'form-actions' }, [
            el('button', { className: 'btn btn-primary btn-sm', text: 'Apply Filters', attrs: { type: 'submit' } }),
            el('button', {
              className: 'btn btn-sm',
              text: 'Reset',
              attrs: { type: 'button' },
              on: {
                click: () => {
                  tripFilters = {
                    startDate: '',
                    endDate: '',
                    vehicleId: 'ALL',
                    companyQuery: '',
                    companyType: 'ALL',
                    paymentStatus: 'ALL',
                    paymentMethod: 'ALL'
                  };
                  render();
                }
              }
            })
          ])
        ]
      );

      let result;
      try {
        result = await tripReportService.searchTrips(tripFilters);
      } catch (err) {
        showToast(getUserFriendlyErrorMessage(err), 'error');
        result = { rows: [], summary: { tripCount: 0, totalChargesPaise: 0, totalPaidPaise: 0, totalPendingPaise: 0 } };
      }

      const summaryCards = el('div', { className: 'card-grid' }, [
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'Matching Trips' }),
          el('p', { className: 'card-value', text: String(result.summary.tripCount) })
        ]),
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'Total Charges' }),
          el('p', { className: 'card-value', text: formatINR(result.summary.totalChargesPaise) })
        ]),
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'Local Paid' }),
          el('p', { className: 'card-value', text: formatINR(result.summary.totalPaidPaise) })
        ]),
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'Local Pending' }),
          el('p', { className: 'card-value', text: formatINR(result.summary.totalPendingPaise) })
        ])
      ]);

      const tableWrap = el('div', { className: 'table-wrap' });
      if (result.rows.length === 0) {
        tableWrap.appendChild(el('div', { className: 'empty-state' }, [el('p', { text: 'No trips found.' })]));
      } else {
        tableWrap.appendChild(
          el('table', { className: 'data-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: 'Trip Date' }),
                el('th', { text: 'Vehicle' }),
                el('th', { text: 'Company' }),
                el('th', { text: 'Particulars' }),
                el('th', { text: 'Charges' }),
                el('th', { text: 'Status' }),
                el('th', { text: 'Created On' }),
                el('th', { text: 'Action' })
              ])
            ]),
            el(
              'tbody',
              {},
              result.rows.map((t) => {
                const st = formatPaymentStateLabel(t);
                return el('tr', {}, [
                  el('td', { text: formatDisplayDate(t.entry_date) }),
                  el('td', { text: t.vehicle_number_snapshot }),
                  el('td', { text: `${t.company_code_snapshot} — ${t.company_name_snapshot}` }),
                  el('td', { text: t.particulars || '—' }),
                  el('td', { text: formatINR(t.charges_paise) }),
                  el('td', {}, [el('span', { className: `status-pill ${st.pill}`, text: st.text })]),
                  el('td', { text: formatDisplayDate(t.created_at.slice(0, 10)) }),
                  el('td', {}, [
                    t.company_type_snapshot === 'LOCAL' && t.remaining_paise > 0
                      ? el('button', {
                          className: 'btn btn-primary btn-sm',
                          text: 'Pay',
                          attrs: { type: 'button' },
                          on: { click: () => openRecordPaymentDialog(t) }
                        })
                      : el('span', { className: 'form-help', text: '—' })
                  ])
                ]);
              })
            )
          ])
        );
      }

      root.append(filterForm, summaryCards, tableWrap);
      return;
    }

    if (reportSubTab === 'receipts') {
      const startIn = el('input', {
        className: 'input',
        attrs: { type: 'date', value: receiptFilters.startDate }
      });
      const endIn = el('input', {
        className: 'input',
        attrs: { type: 'date', value: receiptFilters.endDate }
      });
      const methodSel = el('select', { className: 'select' }, [
        el('option', { text: 'All Methods', attrs: { value: 'ALL', selected: receiptFilters.paymentMethod === 'ALL' } }),
        el('option', { text: 'CASH', attrs: { value: 'CASH', selected: receiptFilters.paymentMethod === 'CASH' } }),
        el('option', { text: 'UPI', attrs: { value: 'UPI', selected: receiptFilters.paymentMethod === 'UPI' } })
      ]);

      const form = el(
        'form',
        {
          className: 'card',
          attrs: { style: 'margin-bottom: 16px;' },
          on: {
            submit: (e) => {
              e.preventDefault();
              receiptFilters = {
                startDate: startIn.value,
                endDate: endIn.value,
                paymentMethod: methodSel.value
              };
              render();
            }
          }
        },
        [
          el('p', {
            className: 'form-help',
            text: 'Filters strictly by Payment Date (separate from Trip Entry Date and Creation Date).',
            attrs: { style: 'margin-top: 0;' }
          }),
          el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Payment Start Date' }),
              startIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Payment End Date' }),
              endIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Payment Method' }),
              methodSel
            ])
          ]),
          el('div', { className: 'form-actions' }, [
            el('button', { className: 'btn btn-primary btn-sm', text: 'Run Payment Report', attrs: { type: 'submit' } })
          ])
        ]
      );

      let report;
      try {
        report = await tripReportService.getPaymentReceiptsReport(receiptFilters);
      } catch (err) {
        showToast(getUserFriendlyErrorMessage(err), 'error');
        report = { rows: [], summary: { receiptCount: 0, totalReceivedPaise: 0, cashTotalPaise: 0, upiTotalPaise: 0 } };
      }

      const summaryCards = el('div', { className: 'card-grid' }, [
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'Receipts Count' }),
          el('p', { className: 'card-value', text: String(report.summary.receiptCount) })
        ]),
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'Total Received' }),
          el('p', { className: 'card-value', text: formatINR(report.summary.totalReceivedPaise) })
        ]),
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'Cash Received' }),
          el('p', { className: 'card-value', text: formatINR(report.summary.cashTotalPaise) })
        ]),
        el('div', { className: 'card' }, [
          el('h4', { className: 'card-title', text: 'UPI Received' }),
          el('p', { className: 'card-value', text: formatINR(report.summary.upiTotalPaise) })
        ])
      ]);

      const wrap = el('div', { className: 'table-wrap' });
      if (report.rows.length === 0) {
        wrap.appendChild(el('div', { className: 'empty-state' }, [el('p', { text: 'No payment receipts match this period.' })]));
      } else {
        wrap.appendChild(
          el('table', { className: 'data-table' }, [
            el('thead', {}, [
              el('tr', {}, [
                el('th', { text: 'Payment Date' }),
                el('th', { text: 'Trip Date' }),
                el('th', { text: 'Company' }),
                el('th', { text: 'Vehicle' }),
                el('th', { text: 'Method' }),
                el('th', { text: 'Amount Received' }),
                el('th', { text: 'Notes' })
              ])
            ]),
            el(
              'tbody',
              {},
              report.rows.map((r) =>
                el('tr', {}, [
                  el('td', {}, [el('strong', { text: formatDisplayDate(r.payment_date) })]),
                  el('td', { text: formatDisplayDate(r.trip_entry_date) }),
                  el('td', { text: `${r.company_code} — ${r.company_name}` }),
                  el('td', { text: r.vehicle_number }),
                  el('td', { text: r.payment_method }),
                  el('td', {}, [el('strong', { text: formatINR(r.amount_received_paise) })]),
                  el('td', { text: r.notes || '—' })
                ])
              )
            )
          ])
        );
      }

      root.append(form, summaryCards, wrap);
      return;
    }

    // Pending Balance As-Of Date
    const asOfIn = el('input', {
      className: 'input',
      attrs: { type: 'date', required: true, value: pendingAsOfDate, style: 'max-width: 220px;' }
    });
    const asOfForm = el(
      'form',
      {
        className: 'card',
        attrs: { style: 'margin-bottom: 16px;' },
        on: {
          submit: (e) => {
            e.preventDefault();
            pendingAsOfDate = asOfIn.value;
            render();
          }
        }
      },
      [
        el('p', {
          className: 'form-help',
          text: 'Shows LOCAL trip balances outstanding as of the chosen date (excludes trips after that date and payments received after that date).',
          attrs: { style: 'margin-top: 0;' }
        }),
        el('div', { className: 'toolbar' }, [
          el('div', { className: 'toolbar-group' }, [
            el('label', { className: 'form-label', text: 'As-Of Date:' }),
            asOfIn,
            el('button', { className: 'btn btn-primary btn-sm', text: 'Calculate Pending', attrs: { type: 'submit' } })
          ])
        ])
      ]
    );

    const pendingReport = await tripReportService.getPendingAsOfDateReport(pendingAsOfDate);
    const pendingCard = el('div', { className: 'card', attrs: { style: 'margin-bottom: 16px;' } }, [
      el('h4', { className: 'card-title', text: `Total Pending As Of ${formatDisplayDate(pendingReport.asOfDate)}` }),
      el('p', { className: 'card-value', text: formatINR(pendingReport.totalPendingPaise) }),
      el('p', { className: 'card-meta', text: `${pendingReport.rows.length} outstanding LOCAL trip(s)` })
    ]);

    const wrap = el('div', { className: 'table-wrap' });
    if (pendingReport.rows.length === 0) {
      wrap.appendChild(
        el('div', { className: 'empty-state' }, [el('p', { text: 'No pending LOCAL balances as of this date.' })])
      );
    } else {
      wrap.appendChild(
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Trip Date' }),
              el('th', { text: 'Company' }),
              el('th', { text: 'Vehicle' }),
              el('th', { text: 'Trip Charges' }),
              el('th', { text: 'Paid Up To Date' }),
              el('th', { text: 'Pending As Of Date' })
            ])
          ]),
          el(
            'tbody',
            {},
            pendingReport.rows.map((r) =>
              el('tr', {}, [
                el('td', { text: formatDisplayDate(r.entry_date) }),
                el('td', { text: `${r.company_code_snapshot} — ${r.company_name_snapshot}` }),
                el('td', { text: r.vehicle_number_snapshot }),
                el('td', { text: formatINR(r.charges_paise) }),
                el('td', { text: formatINR(r.paid_as_of_paise) }),
                el('td', {}, [el('strong', { text: formatINR(r.pending_as_of_paise) })])
              ])
            )
          )
        ])
      );
    }

    root.append(asOfForm, pendingCard, wrap);
  }

  async function render() {
    clearElement(container);

    const header = el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', text: 'Daily Trips & Payment Management' }),
        el('p', {
          className: 'section-subtitle',
          text: 'Organized by Year → Month → Daily Trip Files using official Entry Date.'
        })
      ])
    ]);

    const topTabs = el('div', { className: 'tab-bar' }, [
      el('button', {
        className: `tab-btn ${activeTab === 'browse' ? 'is-active' : ''}`.trim(),
        text: 'Daily Trip Folders',
        attrs: { type: 'button' },
        on: {
          click: () => {
            activeTab = 'browse';
            render();
          }
        }
      }),
      el('button', {
        className: `tab-btn ${activeTab === 'reports' ? 'is-active' : ''}`.trim(),
        text: 'Search & Payment Reports',
        attrs: { type: 'button' },
        on: {
          click: () => {
            activeTab = 'reports';
            render();
          }
        }
      })
    ]);

    const body = el('div');
    container.append(header, topTabs, body);

    if (activeTab === 'browse') {
      await renderBrowseView(body);
    } else {
      await renderReportsView(body);
    }
  }

  await render();
}
