import { clearElement, el } from '../utils/sanitize.js';
import { showToast } from '../components/toast.js';
import { confirmAction, openModal } from '../components/modal.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';
import {
  formatDateParts,
  formatDisplayDate,
  getLastDateOfMonthString,
  getTodayLocalDateString,
  parseDateString
} from '../utils/dates.js';
import { formatINR, parseRupeesToPaise } from '../utils/money.js';
import { calculateBillTotals } from '../services/billing/billCalculator.js';
import { renderInvoicePreview } from '../components/invoicePreview.js';
import { createVehicleMasterDropdown } from '../components/vehicleSelector.js';

const COLOR_PRESETS = [
  { label: 'White (Default)', hex: '#FFFFFF' },
  { label: 'Soft Cream', hex: '#FFFDF5' },
  { label: 'Light Blue', hex: '#F0F7FF' },
  { label: 'Soft Mint', hex: '#F3FAF5' },
  { label: 'Warm Gray', hex: '#F8FAFC' }
];

export async function renderMonthlyBillPage(container, context) {
  const { services, navigate, route, repos } = context;
  const {
    monthlyBillService,
    billFoundationService,
    businessProfileService,
    invoiceNumberService,
    folderService,
    assetService,
    vehicleService
  } = services;

  const editBillId = route?.params?.id || null;
  const activeObjectUrls = [];

  const cleanupUrls = () => {
    while (activeObjectUrls.length > 0) {
      URL.revokeObjectURL(activeObjectUrls.pop());
    }
  };

  const [
    profile,
    ops,
    foldersData,
    nextInvoicePreview,
    monthlyCompanies,
    activeVehicles,
    existingDetails
  ] = await Promise.all([
    businessProfileService.getProfile(),
    businessProfileService.getOperationalSettings(),
    folderService.listFoldersWithCounts(),
    invoiceNumberService.previewNextInvoiceNumber(),
    billFoundationService.getActiveMonthlyCompanyOptions(),
    vehicleService.listVehicles({ status: 'ACTIVE' }),
    editBillId ? billFoundationService.getBillWithDetails(editBillId).catch(() => null) : null
  ]);

  if (editBillId && (!existingDetails || existingDetails.bill.bill_type !== 'MONTHLY')) {
    showToast('Requested Monthly Bill was not found.', 'error');
    navigate('bills');
    return cleanupUrls;
  }

  const existingBill = existingDetails?.bill || null;
  const isEditing = Boolean(existingBill);
  const isEditingIssued = isEditing && existingBill.bill_status === 'ISSUED';

  const activeSnapshot = isEditing
    ? existingBill.active_snapshot_json || existingBill.issued_snapshot_json
    : null;
  const effectiveProfile = isEditingIssued
    ? existingBill.issued_snapshot_json?.business_profile || profile
    : profile;

  const [logoUrl, stampUrl] = await Promise.all([
    assetService.getAssetDataUrl(effectiveProfile?.logo_asset_id),
    assetService.getAssetDataUrl(effectiveProfile?.proprietor_stamp_signature_asset_id)
  ]);
  if (logoUrl) activeObjectUrls.push(logoUrl);
  if (stampUrl) activeObjectUrls.push(stampUrl);

  const hasStampConfigured = Boolean(
    effectiveProfile?.proprietor_stamp_signature_asset_id && stampUrl
  );

  let foldersList = foldersData.folders;
  const today = getTodayLocalDateString();
  const todayParts = parseDateString(today);
  const defaultMonthStart = formatDateParts(todayParts.year, todayParts.month, 1);
  const defaultMonthEnd = getLastDateOfMonthString(todayParts.year, todayParts.month);

  const selectedInitialCompany = isEditing
    ? monthlyCompanies.find((c) => c.id === existingBill.company_id) || {
        id: existingBill.company_id,
        company_code: existingBill.company_code_snapshot || '',
        name: existingBill.company_name_snapshot || existingBill.receiver_name || '',
        address: existingBill.receiver_address || '',
        mobile: existingBill.receiver_contact || '',
        contact_person:
          existingBill.company_contact_person_snapshot ||
          activeSnapshot?.receiver?.contact_person ||
          '',
        gstin: existingBill.company_gstin_snapshot || activeSnapshot?.receiver?.gstin || '',
        label: existingBill.company_code_snapshot
          ? `${existingBill.company_code_snapshot} | ${existingBill.company_name_snapshot || existingBill.receiver_name}`
          : existingBill.receiver_name || ''
      }
    : null;

  const state = {
    invoiceNumberDisplay: isEditing ? existingBill.invoice_number : nextInvoicePreview,
    invoiceDate: isEditing ? existingBill.invoice_date : today,
    startDate: isEditing ? existingBill.period_start || defaultMonthStart : defaultMonthStart,
    endDate: isEditing ? existingBill.period_end || defaultMonthEnd : defaultMonthEnd,
    billName: isEditing ? existingBill.bill_name || '' : '',
    folderId: isEditing ? existingBill.folder_id || '' : '',
    selectedCompany: selectedInitialCompany,
    mainRowDate: isEditing ? existingBill.main_row_date || existingBill.period_end || today : defaultMonthEnd,
    mainRowParticulars: isEditing ? existingBill.main_row_particulars || '' : '',
    mainRowVehicleType: isEditing
      ? existingBill.main_row_vehicle_type || activeSnapshot?.main_row?.vehicle_type || ''
      : '',
    mainRowVehicleNumber: isEditing
      ? existingBill.main_row_vehicle_number || activeSnapshot?.main_row?.vehicle_number || ''
      : '',
    previousBalanceRupees: isEditing
      ? (existingBill.previous_balance_paise / 100).toFixed(2)
      : '0.00',
    includeProprietorStamp: isEditing
      ? Boolean(existingBill.include_proprietor_stamp) && hasStampConfigured
      : false,
    backgroundColor: isEditing
      ? existingBill.background_color || '#FFFFFF'
      : ops.designSettings?.backgroundColor || '#FFFFFF',
    correctionReason: '',
    retrieval: {
      trips: [],
      tripCount: 0,
      totalChargesPaise: 0,
      previouslyBilledCount: 0,
      error: null
    }
  };

  clearElement(container);

  const header = el('div', { className: 'section-header' }, [
    el('div', {}, [
      el('h2', {
        className: 'section-title',
        text: isEditing
          ? `Edit Monthly Bill (${existingBill.invoice_number})`
          : 'Create Monthly Bill'
      }),
      el('p', {
        className: 'section-subtitle',
        text: isEditingIssued
          ? `Issued Bill (${existingBill.invoice_number}) · Revisions preserve original invoice and trip snapshots.`
          : `Auto-assigned Invoice No.: ${state.invoiceNumberDisplay} (continuous sequence)`
      })
    ]),
    el('div', { className: 'table-actions' }, [
      isEditing
        ? el('button', {
            className: 'btn btn-primary btn-sm',
            text: 'Download PDF',
            attrs: { type: 'button' },
            on: {
              click: async () => {
                try {
                  const res = await services.billPdfService.downloadBillPdf(existingBill.id);
                  showToast(`Downloaded ${res.filename} (${res.pageCount} page${res.pageCount === 1 ? '' : 's'}).`, 'success');
                } catch (err) {
                  showToast(getUserFriendlyErrorMessage(err), 'error');
                }
              }
            }
          })
        : null,
      isEditing
        ? el('button', {
            className: 'btn btn-sm',
            text: '+ New Monthly Bill',
            attrs: { type: 'button' },
            on: { click: () => navigate('monthly-bill') }
          })
        : null,
      el('button', {
        className: 'btn btn-sm',
        text: 'Back to Bill Management',
        attrs: { type: 'button' },
        on: { click: () => navigate('bills') }
      })
    ].filter(Boolean))
  ]);

  const workspace = el('div', { className: 'bill-workspace' });
  const formColumn = el('div');
  const previewColumn = el('div', {}, [
    el('div', { className: 'section-header', attrs: { style: 'margin-bottom: 10px;' } }, [
      el('h3', {
        className: 'section-title',
        text: 'Live Invoice & Supporting Pages Preview',
        attrs: { style: 'font-size: 1.05rem;' }
      }),
      el('span', { className: 'status-pill status-pill--info', text: 'Page 1 + Supporting' })
    ]),
    el('div', { className: 'invoice-preview-shell' })
  ]);
  const previewShell = previewColumn.querySelector('.invoice-preview-shell');

  function safeParsePreviousBalancePaise() {
    try {
      const raw = String(state.previousBalanceRupees || '').trim();
      if (!raw) return 0;
      return parseRupeesToPaise(raw, { allowZero: true });
    } catch {
      return 0;
    }
  }

  function computeLiveTotals() {
    const prevPaise = safeParsePreviousBalancePaise();
    const tripAmounts = state.retrieval.trips.map((t) => t.charges_paise);
    return calculateBillTotals({ previousBalancePaise: prevPaise, itemAmountsPaise: tripAmounts });
  }

  const currentAmtEl = el('strong');
  const totalAmtEl = el('strong');
  const wordsEl = el('span', { className: 'form-help' });
  const tripsReviewContainer = el('div', { attrs: { style: 'margin-top: 12px;' } });
  const submitPrimaryBtn = el('button', {
    className: 'btn btn-primary',
    text: isEditingIssued ? 'Save Revision (Keep Original Snapshot)' : 'Save & Issue Monthly Bill',
    attrs: { type: 'submit' }
  });
  const submitDraftBtn = !isEditingIssued
    ? el('button', {
        className: 'btn',
        text: 'Save as Draft',
        attrs: { type: 'button' }
      })
    : null;

  function updateSubmitAvailability() {
    const disabled = !state.selectedCompany?.id || state.retrieval.tripCount === 0 || Boolean(state.retrieval.error);
    submitPrimaryBtn.disabled = disabled;
    if (submitDraftBtn) submitDraftBtn.disabled = disabled;
  }

  function renderTripsReviewSection() {
    clearElement(tripsReviewContainer);

    if (!state.selectedCompany?.id) {
      tripsReviewContainer.appendChild(
        el('div', { className: 'empty-state', attrs: { style: 'padding: 16px;' } }, [
          el('p', { text: 'Select an active MONTHLY company above to retrieve Daily Trips.' })
        ])
      );
      updateSubmitAvailability();
      return;
    }

    if (state.retrieval.error) {
      tripsReviewContainer.appendChild(
        el('div', { className: 'alert-box alert-box--danger' }, [
          el('strong', { text: 'Billing Period Error: ' }),
          el('span', { text: state.retrieval.error })
        ])
      );
      updateSubmitAvailability();
      return;
    }

    const summaryBar = el('div', { className: 'alert-box alert-box--info' }, [
      el('div', {}, [
        el('strong', { text: `Company: ${state.selectedCompany.label}` }),
        el('span', {
          text: ` · Billing Period: ${formatDisplayDate(state.startDate)} – ${formatDisplayDate(state.endDate)}`
        })
      ]),
      el('div', { attrs: { style: 'margin-top: 4px;' } }, [
        el('strong', { text: `Matching Trips: ${state.retrieval.tripCount}` }),
        el('span', {
          text: ` · Total Transportation Charges: ${formatINR(state.retrieval.totalChargesPaise)}`
        })
      ])
    ]);
    tripsReviewContainer.appendChild(summaryBar);

    if (state.retrieval.previouslyBilledCount > 0) {
      tripsReviewContainer.appendChild(
        el('div', { className: 'alert-box alert-box--warning' }, [
          el('strong', { text: 'Previously Billed Trips Included: ' }),
          el('span', {
            text: `${state.retrieval.previouslyBilledCount} trip(s) in this billing period have already appeared in previous bills. You can still include them.`
          })
        ])
      );
    }

    if (state.retrieval.tripCount === 0) {
      tripsReviewContainer.appendChild(
        el('div', { className: 'alert-box alert-box--warning' }, [
          el('strong', { text: 'No Matching Trips Found: ' }),
          el('span', {
            text: 'No Daily Trips exist for this company within the selected Start Date and End Date. Monthly Bill generation requires at least one matching trip.'
          })
        ])
      );
      updateSubmitAvailability();
      return;
    }

    tripsReviewContainer.appendChild(
      el('div', { className: 'table-wrap', attrs: { style: 'max-height: 280px; overflow-y: auto;' } }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Sr. No.' }),
              el('th', { text: 'Date' }),
              el('th', { text: 'Particulars' }),
              el('th', { text: 'Vehicle Type' }),
              el('th', { text: 'Vehicle No.' }),
              el('th', { text: 'Amount' }),
              el('th', { text: 'Billing Status' })
            ])
          ]),
          el(
            'tbody',
            {},
            state.retrieval.trips.map((t) =>
              el('tr', {}, [
                el('td', { text: String(t.serial_number) }),
                el('td', { text: formatDisplayDate(t.entry_date) }),
                el('td', { text: t.particulars || '—' }),
                el('td', { text: t.vehicle_type_snapshot || '—' }),
                el('td', { text: t.vehicle_number_snapshot || '—' }),
                el('td', {}, [el('strong', { text: formatINR(t.charges_paise) })]),
                el('td', {}, [
                  el('span', {
                    className: `status-pill ${t.previously_billed ? 'status-pill--warning' : 'status-pill--success'}`,
                    text: t.previously_billed
                      ? `Previously Billed – ${t.previous_invoice_numbers.join(', ')}`
                      : 'Not Previously Billed'
                  })
                ])
              ])
            )
          )
        ])
      ])
    );

    updateSubmitAvailability();
  }

  function refreshLivePreviewAndTotals() {
    const totals = computeLiveTotals();
    currentAmtEl.textContent = formatINR(totals.current_bill_amount_paise);
    totalAmtEl.textContent = formatINR(totals.total_amount_paise);
    wordsEl.textContent = totals.amount_in_words_snapshot;

    renderInvoicePreview(previewShell, {
      billType: 'MONTHLY',
      profile: effectiveProfile,
      logoUrl,
      stampUrl,
      invoiceNumber: state.invoiceNumberDisplay,
      invoiceDate: state.invoiceDate,
      receiverName: state.selectedCompany?.name || '',
      receiverCompanyCode: state.selectedCompany?.company_code || '',
      receiverAddress: state.selectedCompany?.address || '',
      receiverContact: state.selectedCompany?.mobile || '',
      receiverContactPerson: state.selectedCompany?.contact_person || '',
      receiverGstin: state.selectedCompany?.gstin || '',
      periodStart: state.startDate,
      periodEnd: state.endDate,
      mainRowDate: state.mainRowDate,
      mainRowParticulars: state.mainRowParticulars,
      mainRowVehicleType: state.mainRowVehicleType,
      mainRowVehicleNumber: state.mainRowVehicleNumber,
      supportingTrips: state.retrieval.trips,
      previousBalancePaise: totals.previous_balance_paise,
      currentBillAmountPaise: totals.current_bill_amount_paise,
      totalAmountPaise: totals.total_amount_paise,
      amountInWords: totals.amount_in_words_snapshot,
      includeProprietorStamp: state.includeProprietorStamp && hasStampConfigured,
      backgroundColor: state.backgroundColor
    });
  }

  async function refreshMatchingTrips() {
    if (!state.selectedCompany?.id) {
      state.retrieval = {
        trips: [],
        tripCount: 0,
        totalChargesPaise: 0,
        previouslyBilledCount: 0,
        error: null
      };
      renderTripsReviewSection();
      refreshLivePreviewAndTotals();
      return;
    }

    try {
      const res = await monthlyBillService.retrieveMatchingTrips({
        companyId: state.selectedCompany.id,
        startDate: state.startDate,
        endDate: state.endDate,
        excludeBillId: editBillId,
        allowInactiveCompany: isEditingIssued
      });
      state.retrieval = {
        trips: res.trips,
        tripCount: res.tripCount,
        totalChargesPaise: res.totalChargesPaise,
        previouslyBilledCount: res.previouslyBilledCount,
        error: null
      };
    } catch (err) {
      state.retrieval = {
        trips: [],
        tripCount: 0,
        totalChargesPaise: 0,
        previouslyBilledCount: 0,
        error: getUserFriendlyErrorMessage(err)
      };
    }

    renderTripsReviewSection();
    refreshLivePreviewAndTotals();
  }

  // Section A: Searchable Monthly Company Dropdown + Read-Only Populated Fields
  const companySearchInput = el('input', {
    className: 'input',
    attrs: {
      id: 'mb-company-search',
      type: 'text',
      autocomplete: 'off',
      placeholder: 'Search MONTHLY company by ID (COM-001) or Name…',
      disabled: isEditingIssued,
      value: state.selectedCompany ? state.selectedCompany.label : ''
    }
  });
  const companyDropdownList = el('div', {
    className: 'searchable-select-dropdown',
    attrs: { hidden: true, role: 'listbox' }
  });

  const coIdDisplay = el('input', {
    className: 'input',
    attrs: { id: 'mb-co-id', type: 'text', readonly: true, value: state.selectedCompany?.company_code || '' }
  });
  const coNameDisplay = el('input', {
    className: 'input',
    attrs: { id: 'mb-co-name', type: 'text', readonly: true, value: state.selectedCompany?.name || '' }
  });
  const coContactPersonDisplay = el('input', {
    className: 'input',
    attrs: {
      id: 'mb-co-contact-person',
      type: 'text',
      readonly: true,
      value: state.selectedCompany?.contact_person || ''
    }
  });
  const coPhoneDisplay = el('input', {
    className: 'input',
    attrs: { id: 'mb-co-phone', type: 'text', readonly: true, value: state.selectedCompany?.mobile || '' }
  });
  const coGstinDisplay = el('input', {
    className: 'input',
    attrs: { id: 'mb-co-gstin', type: 'text', readonly: true, value: state.selectedCompany?.gstin || '' }
  });
  const coAddressDisplay = el('textarea', {
    className: 'textarea',
    attrs: { id: 'mb-co-address', readonly: true, style: 'min-height: 60px;' }
  });
  coAddressDisplay.value = state.selectedCompany?.address || '';

  async function selectCompany(companyOption) {
    state.selectedCompany = companyOption;
    companySearchInput.value = companyOption ? companyOption.label : '';
    coIdDisplay.value = companyOption?.company_code || '';
    coNameDisplay.value = companyOption?.name || '';
    coContactPersonDisplay.value = companyOption?.contact_person || '';
    coPhoneDisplay.value = companyOption?.mobile || '';
    coGstinDisplay.value = companyOption?.gstin || '';
    coAddressDisplay.value = companyOption?.address || '';
    companyDropdownList.hidden = true;
    await refreshMatchingTrips();
  }

  function renderCompanyDropdownOptions(filterText = '') {
    clearElement(companyDropdownList);
    const q = String(filterText || '').trim().toLowerCase();
    const filtered = monthlyCompanies.filter(
      (c) =>
        !q ||
        c.company_code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.label.toLowerCase().includes(q)
    );

    if (filtered.length === 0) {
      companyDropdownList.appendChild(
        el('div', {
          className: 'form-help',
          text: 'No active MONTHLY companies match. Add a MONTHLY company under Company Management.',
          attrs: { style: 'padding: 10px 12px;' }
        })
      );
      return;
    }

    for (const opt of filtered) {
      const isSelected = state.selectedCompany?.id === opt.id;
      companyDropdownList.appendChild(
        el('button', {
          className: `searchable-select-option ${isSelected ? 'is-selected' : ''}`.trim(),
          text: opt.label,
          attrs: { type: 'button', role: 'option', 'aria-selected': String(isSelected) },
          on: {
            mousedown: (e) => {
              e.preventDefault();
              selectCompany(opt);
            }
          }
        })
      );
    }
  }

  companySearchInput.addEventListener('focus', () => {
    if (isEditingIssued) return;
    const queryForOpen =
      state.selectedCompany && companySearchInput.value === state.selectedCompany.label
        ? ''
        : companySearchInput.value;
    renderCompanyDropdownOptions(queryForOpen);
    companyDropdownList.hidden = false;
  });

  companySearchInput.addEventListener('input', () => {
    if (isEditingIssued) return;
    if (state.selectedCompany && companySearchInput.value !== state.selectedCompany.label) {
      state.selectedCompany = null;
      coIdDisplay.value = '';
      coNameDisplay.value = '';
      coContactPersonDisplay.value = '';
      coPhoneDisplay.value = '';
      coGstinDisplay.value = '';
      coAddressDisplay.value = '';
      refreshMatchingTrips();
    }
    renderCompanyDropdownOptions(companySearchInput.value);
    companyDropdownList.hidden = false;
  });

  companySearchInput.addEventListener('blur', () => {
    setTimeout(() => {
      companyDropdownList.hidden = true;
    }, 150);
  });

  // Section B: Invoice & Billing Period Inputs
  const invoiceDateInput = el('input', {
    className: 'input',
    attrs: { id: 'mb-inv-date', type: 'date', required: true, value: state.invoiceDate },
    on: {
      input: () => {
        state.invoiceDate = invoiceDateInput.value;
        refreshLivePreviewAndTotals();
      }
    }
  });

  const startDateInput = el('input', {
    className: 'input',
    attrs: { id: 'mb-start-date', type: 'date', required: true, value: state.startDate },
    on: {
      change: async () => {
        state.startDate = startDateInput.value;
        await refreshMatchingTrips();
      }
    }
  });

  const endDateInput = el('input', {
    className: 'input',
    attrs: { id: 'mb-end-date', type: 'date', required: true, value: state.endDate },
    on: {
      change: async () => {
        state.endDate = endDateInput.value;
        await refreshMatchingTrips();
      }
    }
  });

  const billNameInput = el('input', {
    className: 'input',
    attrs: {
      id: 'mb-bill-name',
      type: 'text',
      placeholder: 'Optional searchable bill label',
      value: state.billName
    },
    on: {
      input: () => {
        state.billName = billNameInput.value;
      }
    }
  });

  const folderSelect = el('select', { className: 'select', attrs: { id: 'mb-folder' } });
  function populateFolderOptions() {
    clearElement(folderSelect);
    folderSelect.appendChild(
      el('option', { text: 'Unfiled', attrs: { value: '', selected: !state.folderId } })
    );
    for (const f of foldersList) {
      folderSelect.appendChild(
        el('option', {
          text: f.name,
          attrs: { value: f.id, selected: state.folderId === f.id }
        })
      );
    }
  }
  populateFolderOptions();
  folderSelect.addEventListener('change', () => {
    state.folderId = folderSelect.value;
  });

  const addFolderBtn = el('button', {
    className: 'btn btn-sm',
    text: '+ Folder',
    attrs: { type: 'button' },
    on: {
      click: () => {
        const nameIn = el('input', {
          className: 'input',
          attrs: { type: 'text', required: true, placeholder: 'e.g. December 2026' }
        });
        let modalCtrl = null;
        const form = el(
          'form',
          {
            on: {
              submit: async (e) => {
                e.preventDefault();
                try {
                  const created = await folderService.createFolder(nameIn.value);
                  foldersList = (await folderService.listFoldersWithCounts()).folders;
                  state.folderId = created.id;
                  populateFolderOptions();
                  modalCtrl?.close();
                  showToast(`Created folder "${created.name}".`, 'success');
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
            el('button', { className: 'btn btn-primary', text: 'Create Folder', attrs: { type: 'submit' } })
          ]
        );
        modalCtrl = openModal({ title: 'Create Bill Folder', content: form, maxWidth: '380px' });
      }
    }
  });

  // Page 1 Service Row Particulars & Date (informational only; never alters trip sum)
  const mainRowDateInput = el('input', {
    className: 'input',
    attrs: { id: 'mb-main-date', type: 'date', value: state.mainRowDate },
    on: {
      input: () => {
        state.mainRowDate = mainRowDateInput.value;
        refreshLivePreviewAndTotals();
      }
    }
  });

  const mainRowParticularsInput = el('input', {
    className: 'input',
    attrs: {
      id: 'mb-main-particulars',
      type: 'text',
      placeholder: 'e.g. Monthly Transportation Services for December 2026',
      value: state.mainRowParticulars
    },
    on: {
      input: () => {
        state.mainRowParticulars = mainRowParticularsInput.value;
        refreshLivePreviewAndTotals();
      }
    }
  });

  const vehicleDatalist = el(
    'datalist',
    { attrs: { id: 'mb-registered-vehicles-list' } },
    activeVehicles.map((v) =>
      el('option', { attrs: { value: v.vehicle_number, label: v.vehicle_type } })
    )
  );

  const mainRowVehicleTypeInput = el('input', {
    className: 'input',
    attrs: {
      id: 'mb-main-vehicle-type',
      type: 'text',
      placeholder: 'Optional (defaults to "As per attached sheet")',
      value: state.mainRowVehicleType
    },
    on: {
      input: () => {
        state.mainRowVehicleType = mainRowVehicleTypeInput.value;
        mainVehicleDropdown.syncFromValues(state.mainRowVehicleType, state.mainRowVehicleNumber);
        refreshLivePreviewAndTotals();
      }
    }
  });

  const mainRowVehicleNumberInput = el('input', {
    className: 'input',
    attrs: {
      id: 'mb-main-vehicle-number',
      type: 'text',
      list: 'mb-registered-vehicles-list',
      placeholder: 'Optional (defaults to Trip count)',
      value: state.mainRowVehicleNumber
    },
    on: {
      input: () => {
        state.mainRowVehicleNumber = mainRowVehicleNumberInput.value.toUpperCase();
        const matchedVeh = activeVehicles.find(
          (v) => v.vehicle_number.toUpperCase() === state.mainRowVehicleNumber
        );
        if (matchedVeh) {
          state.mainRowVehicleType = matchedVeh.vehicle_type;
          state.mainRowVehicleNumber = matchedVeh.vehicle_number;
          mainRowVehicleTypeInput.value = matchedVeh.vehicle_type;
        }
        mainVehicleDropdown.syncFromValues(state.mainRowVehicleType, state.mainRowVehicleNumber);
        refreshLivePreviewAndTotals();
      }
    }
  });

  const initialMatchedMonthlyVehicle = activeVehicles.find(
    (v) =>
      v.vehicle_number.toUpperCase() === String(state.mainRowVehicleNumber || '').trim().toUpperCase()
  );
  const mainVehicleDropdown = createVehicleMasterDropdown({
    vehicles: activeVehicles,
    inputId: 'mb-vehicle-search',
    placeholder: 'Search saved Vehicle Master (Optional Type | Number)…',
    initialVehicle: initialMatchedMonthlyVehicle || null,
    onSelectVehicle: (selected) => {
      state.mainRowVehicleType = selected.vehicle_type;
      state.mainRowVehicleNumber = selected.vehicle_number;
      mainRowVehicleTypeInput.value = selected.vehicle_type;
      mainRowVehicleNumberInput.value = selected.vehicle_number;
      refreshLivePreviewAndTotals();
    }
  });

  const prevBalanceInput = el('input', {
    className: 'input',
    attrs: {
      id: 'mb-prev-balance',
      type: 'number',
      step: '0.01',
      min: '0',
      value: state.previousBalanceRupees
    },
    on: {
      input: () => {
        state.previousBalanceRupees = prevBalanceInput.value;
        refreshLivePreviewAndTotals();
      }
    }
  });

  const stampCheckbox = el('input', {
    attrs: {
      id: 'mb-stamp-check',
      type: 'checkbox',
      checked: state.includeProprietorStamp,
      disabled: !hasStampConfigured
    },
    on: {
      change: () => {
        state.includeProprietorStamp = stampCheckbox.checked;
        refreshLivePreviewAndTotals();
      }
    }
  });

  async function saveDesignBg(hex) {
    try {
      await repos.settings.setSetting('bill_design_settings', { backgroundColor: hex });
    } catch {
      // Non-fatal.
    }
  }

  const colorPickerInput = el('input', {
    attrs: {
      id: 'mb-bg-color',
      type: 'color',
      value: state.backgroundColor,
      'aria-label': 'Custom bill background colour'
    },
    on: {
      input: async () => {
        state.backgroundColor = colorPickerInput.value.toUpperCase();
        renderColorSwatches();
        refreshLivePreviewAndTotals();
        await saveDesignBg(state.backgroundColor);
      }
    }
  });

  const swatchesWrap = el('div', { className: 'color-swatches' });
  function renderColorSwatches() {
    clearElement(swatchesWrap);
    for (const preset of COLOR_PRESETS) {
      swatchesWrap.appendChild(
        el('button', {
          className: `color-swatch-btn ${state.backgroundColor === preset.hex ? 'is-active' : ''}`.trim(),
          attrs: {
            type: 'button',
            title: preset.label,
            'aria-label': preset.label,
            style: `background-color: ${preset.hex};`
          },
          on: {
            click: async () => {
              state.backgroundColor = preset.hex;
              colorPickerInput.value = preset.hex;
              renderColorSwatches();
              refreshLivePreviewAndTotals();
              await saveDesignBg(preset.hex);
            }
          }
        })
      );
    }
    swatchesWrap.appendChild(colorPickerInput);
  }
  renderColorSwatches();

  const correctionReasonInput = isEditingIssued
    ? el('input', {
        className: 'input',
        attrs: {
          id: 'mb-correction-reason',
          type: 'text',
          placeholder: 'Optional note for Revision History (original issued snapshot stays preserved)'
        },
        on: {
          input: () => {
            state.correctionReason = correctionReasonInput.value;
          }
        }
      })
    : null;

  async function submitBill(billStatus) {
    try {
      if (!state.selectedCompany?.id) {
        showToast('Please select a MONTHLY Customer Company first.', 'error');
        companySearchInput.focus();
        return;
      }

      const payload = {
        companyId: state.selectedCompany.id,
        invoiceDate: state.invoiceDate,
        startDate: state.startDate,
        endDate: state.endDate,
        billName: state.billName,
        folderId: state.folderId || null,
        mainRowDate: state.mainRowDate,
        mainRowParticulars: state.mainRowParticulars,
        mainRowVehicleType: state.mainRowVehicleType,
        mainRowVehicleNumber: state.mainRowVehicleNumber,
        previousBalanceRupees: state.previousBalanceRupees,
        includeProprietorStamp: state.includeProprietorStamp && hasStampConfigured,
        backgroundColor: state.backgroundColor,
        correctionReason: state.correctionReason,
        billStatus
      };

      if (isEditing) {
        if (isEditingIssued) {
          const ok = await confirmAction({
            title: `Save Revision for ${existingBill.invoice_number}?`,
            message:
              'The original issued snapshot and trip snapshot will remain preserved. Your changes will be saved as a new revision under the same Invoice Number.',
            confirmLabel: 'Save Revision'
          });
          if (!ok) return;
        }
        const updated = await monthlyBillService.updateMonthlyBill(existingBill.id, payload);
        showToast(
          isEditingIssued
            ? `Saved Revision #${updated.revision_number} for ${updated.invoice_number}.`
            : `Updated draft ${updated.invoice_number}.`,
          'success'
        );
        navigate('monthly-bill', { id: updated.id });
      } else {
        const created = await monthlyBillService.createMonthlyBill(payload);
        showToast(
          `${billStatus === 'DRAFT' ? 'Saved draft' : 'Issued'} Monthly Bill ${created.invoice_number}.`,
          'success'
        );
        navigate('monthly-bill', { id: created.id });
      }
    } catch (err) {
      showToast(getUserFriendlyErrorMessage(err), 'error');
    }
  }

  if (submitDraftBtn) {
    submitDraftBtn.addEventListener('click', () => submitBill('DRAFT'));
  }

  const formEl = el(
    'form',
    {
      className: 'card',
      on: {
        submit: async (e) => {
          e.preventDefault();
          await submitBill('ISSUED');
        }
      }
    },
    [
      el('h3', { className: 'section-title', text: 'Section A: Monthly Company Information', attrs: { style: 'font-size: 1rem; margin-bottom: 10px;' } }),
      el('div', { className: 'form-grid', attrs: { style: 'margin-bottom: 16px;' } }, [
        el('div', { className: 'form-field form-field--full' }, [
          el('label', { className: 'form-label', text: 'Select MONTHLY Company *', attrs: { for: 'mb-company-search' } }),
          el('div', { className: 'searchable-select-wrap' }, [
            companySearchInput,
            companyDropdownList
          ]),
          el('span', {
            className: 'form-help',
            text: isEditingIssued
              ? 'Company is locked on an issued bill to preserve its historical record.'
              : 'Search by Company ID or Name (active MONTHLY companies only).'
          })
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Company ID', attrs: { for: 'mb-co-id' } }),
          coIdDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Company Name', attrs: { for: 'mb-co-name' } }),
          coNameDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Contact Person', attrs: { for: 'mb-co-contact-person' } }),
          coContactPersonDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Contact Number', attrs: { for: 'mb-co-phone' } }),
          coPhoneDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'GSTIN', attrs: { for: 'mb-co-gstin' } }),
          coGstinDisplay
        ]),
        el('div', { className: 'form-field form-field--full' }, [
          el('label', { className: 'form-label', text: 'Address', attrs: { for: 'mb-co-address' } }),
          coAddressDisplay
        ])
      ]),

      el('h3', { className: 'section-title', text: 'Section B: Invoice & Billing Period', attrs: { style: 'font-size: 1rem; margin: 8px 0 10px;' } }),
      el('div', { className: 'form-grid', attrs: { style: 'margin-bottom: 16px;' } }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Invoice Number' }),
          el('input', {
            className: 'input',
            attrs: { type: 'text', readonly: true, value: state.invoiceNumberDisplay }
          })
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Invoice Date *', attrs: { for: 'mb-inv-date' } }),
          invoiceDateInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Billing Start Date (Inclusive) *', attrs: { for: 'mb-start-date' } }),
          startDateInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Billing End Date (Inclusive) *', attrs: { for: 'mb-end-date' } }),
          endDateInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Bill Name (Optional)', attrs: { for: 'mb-bill-name' } }),
          billNameInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Folder', attrs: { for: 'mb-folder' } }),
          el('div', { attrs: { style: 'display: flex; gap: 8px;' } }, [folderSelect, addFolderBtn])
        ])
      ]),

      el('h3', { className: 'section-title', text: 'Retrieved Daily Trips (Supporting Pages)', attrs: { style: 'font-size: 1rem; margin: 8px 0 6px;' } }),
      tripsReviewContainer,

      el('h3', { className: 'section-title', text: 'Page 1 Main Invoice Details & Totals', attrs: { style: 'font-size: 1rem; margin: 18px 0 10px;' } }),
      vehicleDatalist,
      el('div', { className: 'form-grid' }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Page 1 Service Date', attrs: { for: 'mb-main-date' } }),
          mainRowDateInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Page 1 Particulars (Informational)', attrs: { for: 'mb-main-particulars' } }),
          mainRowParticularsInput
        ]),
        el('div', { className: 'form-field form-field--full' }, [
          el('label', {
            className: 'form-label',
            text: 'Vehicle Master Suggestion (Optional Page 1 Auto-Fill)',
            attrs: { for: 'mb-vehicle-search' }
          }),
          mainVehicleDropdown.element
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Page 1 Vehicle Type', attrs: { for: 'mb-main-vehicle-type' } }),
          mainRowVehicleTypeInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Page 1 Vehicle Number', attrs: { for: 'mb-main-vehicle-number' } }),
          mainRowVehicleNumberInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Previous Balance (₹)', attrs: { for: 'mb-prev-balance' } }),
          prevBalanceInput
        ]),
        el('div', { className: 'form-field' }, [
          el('span', { className: 'form-label', text: 'Calculated Bill Amounts' }),
          el('div', { className: 'card', attrs: { style: 'padding: 10px 12px;' } }, [
            el('div', {}, [el('span', { text: 'Current Bill Amount: ' }), currentAmtEl]),
            el('div', {}, [el('span', { text: 'Total Amount: ' }), totalAmtEl]),
            wordsEl
          ])
        ]),
        el('div', { className: 'form-field' }, [
          el('span', { className: 'form-label', text: 'Proprietor Stamp & Signature' }),
          el('label', { className: 'checkbox-row', attrs: { for: 'mb-stamp-check' } }, [
            stampCheckbox,
            el('span', { text: 'Add Proprietor Stamp & Signature' })
          ]),
          !hasStampConfigured
            ? el('span', {
                className: 'form-help',
                text: 'No combined transparent PNG stamp & signature uploaded in Settings.'
              })
            : null
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Bill Background Colour (White Default)', attrs: { for: 'mb-bg-color' } }),
          swatchesWrap
        ]),
        correctionReasonInput
          ? el('div', { className: 'form-field form-field--full' }, [
              el('label', { className: 'form-label', text: 'Revision / Correction Note', attrs: { for: 'mb-correction-reason' } }),
              correctionReasonInput
            ])
          : null
      ].filter(Boolean)),

      el('div', { className: 'form-actions' }, [
        submitPrimaryBtn,
        submitDraftBtn,
        isEditing
          ? el('button', {
              className: 'btn btn-danger',
              text: 'Delete Bill',
              attrs: { type: 'button' },
              on: {
                click: async () => {
                  const ok = await confirmAction({
                    title: `Delete ${existingBill.invoice_number}?`,
                    message:
                      'Deleting this Monthly Bill removes only the bill and its trip links. Daily Trips, Payment Ledger entries, and Customer Companies remain untouched, and this Invoice Number will not be reused.',
                    confirmLabel: 'Delete Bill',
                    danger: true
                  });
                  if (!ok) return;
                  try {
                    await monthlyBillService.deleteMonthlyBill(existingBill.id);
                    showToast(`Deleted Monthly Bill ${existingBill.invoice_number}.`, 'info');
                    navigate('bills');
                  } catch (err) {
                    showToast(getUserFriendlyErrorMessage(err), 'error');
                  }
                }
              }
            })
          : null
      ].filter(Boolean))
    ]
  );

  formColumn.appendChild(formEl);
  workspace.append(formColumn, previewColumn);
  container.append(header, workspace);

  await refreshMatchingTrips();
  return cleanupUrls;
}
