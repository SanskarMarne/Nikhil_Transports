import { clearElement, el } from '../utils/sanitize.js';
import { showToast } from '../components/toast.js';
import { confirmAction, openModal } from '../components/modal.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';
import { getTodayLocalDateString } from '../utils/dates.js';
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

function createEmptyRow(defaultDate) {
  return {
    line_date: defaultDate,
    particulars: '',
    vehicle_type: '',
    vehicle_number: '',
    amount_rupees: ''
  };
}

export async function renderLocalBillPage(container, context) {
  const { services, navigate, route } = context;
  const {
    localBillService,
    billFoundationService,
    businessProfileService,
    invoiceNumberService,
    companyService,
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
    initialLocalCompanies,
    activeVehicles,
    existingDetails
  ] = await Promise.all([
    businessProfileService.getProfile(),
    businessProfileService.getOperationalSettings(),
    folderService.listFoldersWithCounts(),
    invoiceNumberService.previewNextInvoiceNumber(),
    billFoundationService.getActiveLocalCompanyOptions(),
    vehicleService.listVehicles({ status: 'ACTIVE' }),
    editBillId ? billFoundationService.getBillWithDetails(editBillId).catch(() => null) : null
  ]);

  if (editBillId && (!existingDetails || existingDetails.bill.bill_type !== 'LOCAL')) {
    showToast('Requested Local Bill was not found.', 'error');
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

  let localCompanies = initialLocalCompanies;
  let foldersList = foldersData.folders;

  const selectedInitialCompany = isEditing
    ? localCompanies.find((c) => c.id === existingBill.company_id) || {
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

  const today = getTodayLocalDateString();
  const state = {
    invoiceNumberDisplay: isEditing ? existingBill.invoice_number : nextInvoicePreview,
    invoiceDate: isEditing ? existingBill.invoice_date : today,
    billName: isEditing ? existingBill.bill_name || '' : '',
    folderId: isEditing ? existingBill.folder_id || '' : '',
    selectedCompany: selectedInitialCompany,
    previousBalanceRupees: isEditing
      ? (existingBill.previous_balance_paise / 100).toFixed(2)
      : '0.00',
    // Unchecked by default for new Local Bills per Stage 2 requirement §8
    includeProprietorStamp: isEditing
      ? Boolean(existingBill.include_proprietor_stamp) && hasStampConfigured
      : false,
    backgroundColor: isEditing
      ? existingBill.background_color || '#FFFFFF'
      : ops.designSettings?.backgroundColor || '#FFFFFF',
    correctionReason: '',
    rows: isEditing
      ? existingDetails.lineItems.map((item) => ({
          line_date: item.line_date || '',
          particulars: item.particulars || '',
          vehicle_type: item.vehicle_type || '',
          vehicle_number: item.vehicle_number || '',
          amount_rupees: (item.amount_paise / 100).toFixed(2)
        }))
      : [createEmptyRow(today)]
  };

  clearElement(container);

  const header = el('div', { className: 'section-header' }, [
    el('div', {}, [
      el('h2', {
        className: 'section-title',
        text: isEditing ? `Edit Local Bill (${existingBill.invoice_number})` : 'Create Local Bill'
      }),
      el('p', {
        className: 'section-subtitle',
        text: isEditingIssued
          ? `Issued Bill (${existingBill.invoice_number}) · Revisions preserve original snapshot.`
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
                  showToast(`Downloaded ${res.filename}.`, 'success');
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
            text: '+ New Blank Bill',
            attrs: { type: 'button' },
            on: { click: () => navigate('local-bill') }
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
        text: 'Live Bill Preview',
        attrs: { style: 'font-size: 1.05rem;' }
      }),
      el('span', { className: 'status-pill status-pill--info', text: 'A4 Ruled Format' })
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

  function safeRowPaise(row) {
    try {
      const raw = String(row.amount_rupees || '').trim();
      if (!raw) return 0;
      return parseRupeesToPaise(raw, { allowZero: true });
    } catch {
      return 0;
    }
  }

  function computeLiveTotals() {
    const prevPaise = safeParsePreviousBalancePaise();
    const rowAmounts = state.rows.map(safeRowPaise);
    return calculateBillTotals({ previousBalancePaise: prevPaise, itemAmountsPaise: rowAmounts });
  }

  const currentAmtEl = el('strong');
  const totalAmtEl = el('strong');
  const wordsEl = el('span', { className: 'form-help' });

  function refreshLivePreviewAndTotals() {
    const totals = computeLiveTotals();
    currentAmtEl.textContent = formatINR(totals.current_bill_amount_paise);
    totalAmtEl.textContent = formatINR(totals.total_amount_paise);
    wordsEl.textContent = totals.amount_in_words_snapshot;

    renderInvoicePreview(previewShell, {
      profile: effectiveProfile,
      logoUrl,
      stampUrl,
      invoiceNumber: state.invoiceNumberDisplay,
      invoiceDate: state.invoiceDate,
      receiverName: state.selectedCompany?.name || '',
      receiverAddress: state.selectedCompany?.address || '',
      receiverContact: state.selectedCompany?.mobile || '',
      receiverContactPerson: state.selectedCompany?.contact_person || '',
      receiverGstin: state.selectedCompany?.gstin || '',
      rows: state.rows.map((r) => ({
        line_date: r.line_date,
        particulars: r.particulars,
        vehicle_type: r.vehicle_type,
        vehicle_number: r.vehicle_number,
        amount_paise: safeRowPaise(r)
      })),
      previousBalancePaise: totals.previous_balance_paise,
      currentBillAmountPaise: totals.current_bill_amount_paise,
      totalAmountPaise: totals.total_amount_paise,
      amountInWords: totals.amount_in_words_snapshot,
      includeProprietorStamp: state.includeProprietorStamp && hasStampConfigured,
      backgroundColor: state.backgroundColor
    });
  }

  // Section A: Searchable Customer Company Selector + Populated Read-Only Details
  const companySearchInput = el('input', {
    className: 'input',
    attrs: {
      id: 'lb-company-search',
      type: 'text',
      autocomplete: 'off',
      placeholder: 'Search LOCAL company by ID (COM-001) or Name…',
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
    attrs: { id: 'lb-co-id', type: 'text', readonly: true, value: state.selectedCompany?.company_code || '' }
  });
  const coNameDisplay = el('input', {
    className: 'input',
    attrs: { id: 'lb-co-name', type: 'text', readonly: true, value: state.selectedCompany?.name || '' }
  });
  const coContactPersonDisplay = el('input', {
    className: 'input',
    attrs: {
      id: 'lb-co-contact-person',
      type: 'text',
      readonly: true,
      value: state.selectedCompany?.contact_person || ''
    }
  });
  const coPhoneDisplay = el('input', {
    className: 'input',
    attrs: { id: 'lb-co-phone', type: 'text', readonly: true, value: state.selectedCompany?.mobile || '' }
  });
  const coGstinDisplay = el('input', {
    className: 'input',
    attrs: { id: 'lb-co-gstin', type: 'text', readonly: true, value: state.selectedCompany?.gstin || '' }
  });
  const coAddressDisplay = el('textarea', {
    className: 'textarea',
    attrs: { id: 'lb-co-address', readonly: true, style: 'min-height: 60px;' }
  });
  coAddressDisplay.value = state.selectedCompany?.address || '';

  function selectCompany(companyOption) {
    state.selectedCompany = companyOption;
    companySearchInput.value = companyOption ? companyOption.label : '';
    coIdDisplay.value = companyOption?.company_code || '';
    coNameDisplay.value = companyOption?.name || '';
    coContactPersonDisplay.value = companyOption?.contact_person || '';
    coPhoneDisplay.value = companyOption?.mobile || '';
    coGstinDisplay.value = companyOption?.gstin || '';
    coAddressDisplay.value = companyOption?.address || '';
    companyDropdownList.hidden = true;
    refreshLivePreviewAndTotals();
  }

  function renderCompanyDropdownOptions(filterText = '') {
    clearElement(companyDropdownList);
    const q = String(filterText || '').trim().toLowerCase();
    const filtered = localCompanies.filter(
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
          text: 'No matching active LOCAL companies found. Use "+ Add New Company".',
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
      refreshLivePreviewAndTotals();
    }
    renderCompanyDropdownOptions(companySearchInput.value);
    companyDropdownList.hidden = false;
  });

  companySearchInput.addEventListener('blur', () => {
    setTimeout(() => {
      companyDropdownList.hidden = true;
    }, 150);
  });

  async function openAddLocalCompanyModal() {
    const nextCode = await companyService.generateNextCompanyCode();
    const codeIn = el('input', {
      className: 'input',
      attrs: { id: 'modal-co-code', type: 'text', required: true, value: nextCode }
    });
    const nameIn = el('input', {
      className: 'input',
      attrs: { id: 'modal-co-name', type: 'text', required: true, placeholder: 'Company Name' }
    });
    const contactPersonIn = el('input', {
      className: 'input',
      attrs: { id: 'modal-co-contact', type: 'text', placeholder: 'Optional' }
    });
    const mobileIn = el('input', {
      className: 'input',
      attrs: { id: 'modal-co-mobile', type: 'text', placeholder: 'Contact Number' }
    });
    const gstinIn = el('input', {
      className: 'input',
      attrs: { id: 'modal-co-gstin', type: 'text', maxlength: '15', placeholder: 'Optional 15-char GSTIN' }
    });
    const addrIn = el('textarea', {
      className: 'textarea',
      attrs: { id: 'modal-co-address', placeholder: 'Billing Address' }
    });

    let modalCtrl = null;
    const form = el(
      'form',
      {
        on: {
          submit: async (e) => {
            e.preventDefault();
            try {
              const created = await companyService.createCompany({
                company_code: codeIn.value,
                name: nameIn.value,
                company_type: 'LOCAL',
                contact_person: contactPersonIn.value,
                mobile: mobileIn.value,
                gstin: gstinIn.value,
                address: addrIn.value
              });
              localCompanies = await billFoundationService.getActiveLocalCompanyOptions();
              const matchedOption = localCompanies.find((c) => c.id === created.id) || {
                id: created.id,
                company_code: created.company_code,
                name: created.name,
                address: created.address || '',
                mobile: created.mobile || '',
                contact_person: created.contact_person || '',
                gstin: created.gstin || '',
                label: `${created.company_code} | ${created.name}`
              };
              selectCompany(matchedOption);
              modalCtrl?.close();
              showToast(`Added and selected ${matchedOption.label}.`, 'success');
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      },
      [
        el('div', { className: 'alert-box alert-box--info' }, [
          el('span', { text: 'Company Type is automatically set to LOCAL and saved in Customer Companies.' })
        ]),
        el('div', { className: 'form-grid' }, [
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Company ID *', attrs: { for: 'modal-co-code' } }),
            codeIn
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Company Name *', attrs: { for: 'modal-co-name' } }),
            nameIn
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Contact Person', attrs: { for: 'modal-co-contact' } }),
            contactPersonIn
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'Contact Number', attrs: { for: 'modal-co-mobile' } }),
            mobileIn
          ]),
          el('div', { className: 'form-field' }, [
            el('label', { className: 'form-label', text: 'GSTIN', attrs: { for: 'modal-co-gstin' } }),
            gstinIn
          ]),
          el('div', { className: 'form-field form-field--full' }, [
            el('label', { className: 'form-label', text: 'Address', attrs: { for: 'modal-co-address' } }),
            addrIn
          ])
        ]),
        el('div', { className: 'form-actions' }, [
          el('button', { className: 'btn btn-primary', text: 'Save & Select Company', attrs: { type: 'submit' } })
        ])
      ]
    );

    modalCtrl = openModal({ title: 'Add New LOCAL Company', content: form, maxWidth: '560px' });
    nameIn.focus();
  }

  // Section B: Invoice Information
  const invoiceDateInput = el('input', {
    className: 'input',
    attrs: { id: 'lb-inv-date', type: 'date', required: true, value: state.invoiceDate },
    on: {
      input: () => {
        state.invoiceDate = invoiceDateInput.value;
        refreshLivePreviewAndTotals();
      }
    }
  });

  const billNameInput = el('input', {
    className: 'input',
    attrs: {
      id: 'lb-bill-name',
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

  const folderSelect = el('select', { className: 'select', attrs: { id: 'lb-folder' } });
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

  // Transportation Rows Editor
  const vehicleDatalist = el(
    'datalist',
    { attrs: { id: 'registered-vehicles-list' } },
    activeVehicles.map((v) =>
      el('option', { attrs: { value: v.vehicle_number, label: v.vehicle_type } })
    )
  );

  const rowsContainer = el('div', { className: 'line-items-editor' });
  function renderRowsEditor() {
    clearElement(rowsContainer);
    state.rows.forEach((row, index) => {
      const dateIn = el('input', {
        className: 'input',
        attrs: { type: 'date', value: row.line_date },
        on: {
          input: () => {
            row.line_date = dateIn.value;
            refreshLivePreviewAndTotals();
          }
        }
      });
      const partIn = el('input', {
        className: 'input',
        attrs: {
          type: 'text',
          required: true,
          placeholder: 'Material / Route / Description',
          value: row.particulars
        },
        on: {
          input: () => {
            row.particulars = partIn.value;
            refreshLivePreviewAndTotals();
          }
        }
      });
      const vTypeIn = el('input', {
        className: 'input',
        attrs: { type: 'text', placeholder: 'Auto-filled or custom type', value: row.vehicle_type },
        on: {
          input: () => {
            row.vehicle_type = vTypeIn.value;
            vehicleDropdown.syncFromValues(row.vehicle_type, row.vehicle_number);
            refreshLivePreviewAndTotals();
          }
        }
      });
      const vNumIn = el('input', {
        className: 'input',
        attrs: {
          type: 'text',
          list: 'registered-vehicles-list',
          placeholder: 'e.g. MH12AB1234',
          value: row.vehicle_number
        },
        on: {
          input: () => {
            row.vehicle_number = vNumIn.value.toUpperCase();
            const matchedVeh = activeVehicles.find(
              (v) => v.vehicle_number.toUpperCase() === row.vehicle_number
            );
            if (matchedVeh) {
              row.vehicle_type = matchedVeh.vehicle_type;
              row.vehicle_number = matchedVeh.vehicle_number;
              vTypeIn.value = matchedVeh.vehicle_type;
            }
            vehicleDropdown.syncFromValues(row.vehicle_type, row.vehicle_number);
            refreshLivePreviewAndTotals();
          }
        }
      });
      const initialMatchedVehicle = activeVehicles.find(
        (v) => v.vehicle_number.toUpperCase() === String(row.vehicle_number || '').trim().toUpperCase()
      );
      const vehicleDropdown = createVehicleMasterDropdown({
        vehicles: activeVehicles,
        inputId: `lb-row-vehicle-search-${index}`,
        initialVehicle: initialMatchedVehicle || null,
        onSelectVehicle: (selected) => {
          row.vehicle_type = selected.vehicle_type;
          row.vehicle_number = selected.vehicle_number;
          vTypeIn.value = selected.vehicle_type;
          vNumIn.value = selected.vehicle_number;
          refreshLivePreviewAndTotals();
        }
      });
      const amtIn = el('input', {
        className: 'input',
        attrs: {
          type: 'number',
          step: '0.01',
          min: '0',
          required: true,
          placeholder: '0.00',
          value: row.amount_rupees
        },
        on: {
          input: () => {
            row.amount_rupees = amtIn.value;
            refreshLivePreviewAndTotals();
          }
        }
      });

      const removeBtn = el('button', {
        className: 'btn btn-danger btn-sm',
        text: 'Remove',
        attrs: { type: 'button', disabled: state.rows.length <= 1 },
        on: {
          click: () => {
            if (state.rows.length <= 1) return;
            state.rows.splice(index, 1);
            renderRowsEditor();
            refreshLivePreviewAndTotals();
          }
        }
      });

      rowsContainer.appendChild(
        el('div', { className: 'line-item-card' }, [
          el('div', { className: 'line-item-header' }, [
            el('strong', { text: `Sr. No. ${index + 1}` }),
            removeBtn
          ]),
          el('div', { className: 'form-grid' }, [
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Date' }),
              dateIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Amount (₹) *' }),
              amtIn
            ]),
            el('div', { className: 'form-field form-field--full' }, [
              el('label', { className: 'form-label', text: 'Particulars *' }),
              partIn
            ]),
            el('div', { className: 'form-field form-field--full' }, [
              el('label', {
                className: 'form-label',
                text: 'Vehicle Master Suggestion (Auto-fills Type & Number)',
                attrs: { for: `lb-row-vehicle-search-${index}` }
              }),
              vehicleDropdown.element
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Vehicle Type' }),
              vTypeIn
            ]),
            el('div', { className: 'form-field' }, [
              el('label', { className: 'form-label', text: 'Vehicle Number' }),
              vNumIn
            ])
          ])
        ])
      );
    });
  }
  renderRowsEditor();

  // Totals, Stamp & Design Controls
  const prevBalanceInput = el('input', {
    className: 'input',
    attrs: {
      id: 'lb-prev-balance',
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
      id: 'lb-stamp-check',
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

  const colorPickerInput = el('input', {
    attrs: {
      id: 'lb-bg-color',
      type: 'color',
      value: state.backgroundColor,
      'aria-label': 'Custom bill background colour'
    },
    on: {
      input: async () => {
        state.backgroundColor = colorPickerInput.value.toUpperCase();
        renderColorSwatches();
        refreshLivePreviewAndTotals();
        await reposSetDesignBg(state.backgroundColor);
      }
    }
  });

  async function reposSetDesignBg(hex) {
    try {
      await context.repos.settings.setSetting('bill_design_settings', { backgroundColor: hex });
    } catch {
      // Non-fatal if background preview setting sync fails.
    }
  }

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
              await reposSetDesignBg(preset.hex);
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
          id: 'lb-correction-reason',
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
        showToast('Please select a Customer Company before saving.', 'error');
        companySearchInput.focus();
        return;
      }

      const payload = {
        companyId: state.selectedCompany.id,
        invoiceDate: state.invoiceDate,
        billName: state.billName,
        folderId: state.folderId || null,
        previousBalanceRupees: state.previousBalanceRupees,
        lineItems: state.rows,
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
              'The original issued snapshot will remain preserved. Your changes will be saved as a new revision under the same Invoice Number.',
            confirmLabel: 'Save Revision'
          });
          if (!ok) return;
        }
        const updated = await localBillService.updateLocalBill(existingBill.id, payload);
        showToast(
          isEditingIssued
            ? `Saved Revision #${updated.revision_number} for ${updated.invoice_number}.`
            : `Updated draft ${updated.invoice_number}.`,
          'success'
        );
        navigate('local-bill', { id: updated.id });
      } else {
        const created = await localBillService.createLocalBill(payload);
        showToast(
          `${billStatus === 'DRAFT' ? 'Saved draft' : 'Issued'} Local Bill ${created.invoice_number}.`,
          'success'
        );
        navigate('local-bill', { id: created.id });
      }
    } catch (err) {
      showToast(getUserFriendlyErrorMessage(err), 'error');
    }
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
      vehicleDatalist,

      // Section A: Company Information
      el('div', { className: 'section-header', attrs: { style: 'margin-bottom: 10px;' } }, [
        el('h3', { className: 'section-title', text: 'Section A: Company Information', attrs: { style: 'font-size: 1rem;' } }),
        !isEditingIssued
          ? el('button', {
              className: 'btn btn-sm',
              text: '+ Add New Company',
              attrs: { type: 'button' },
              on: { click: openAddLocalCompanyModal }
            })
          : null
      ].filter(Boolean)),
      el('div', { className: 'form-grid', attrs: { style: 'margin-bottom: 16px;' } }, [
        el('div', { className: 'form-field form-field--full' }, [
          el('label', { className: 'form-label', text: 'Select LOCAL Company *', attrs: { for: 'lb-company-search' } }),
          el('div', { className: 'searchable-select-wrap' }, [
            companySearchInput,
            companyDropdownList
          ]),
          el('span', {
            className: 'form-help',
            text: isEditingIssued
              ? 'Company is locked on an issued bill to preserve its historical record.'
              : 'Search by Company ID or Name (active LOCAL companies only).'
          })
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Company ID', attrs: { for: 'lb-co-id' } }),
          coIdDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Company Name', attrs: { for: 'lb-co-name' } }),
          coNameDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Contact Person', attrs: { for: 'lb-co-contact-person' } }),
          coContactPersonDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Contact Number', attrs: { for: 'lb-co-phone' } }),
          coPhoneDisplay
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'GSTIN', attrs: { for: 'lb-co-gstin' } }),
          coGstinDisplay
        ]),
        el('div', { className: 'form-field form-field--full' }, [
          el('label', { className: 'form-label', text: 'Address', attrs: { for: 'lb-co-address' } }),
          coAddressDisplay
        ])
      ]),

      // Section B: Invoice Information
      el('h3', { className: 'section-title', text: 'Section B: Invoice Information', attrs: { style: 'font-size: 1rem; margin: 8px 0 10px;' } }),
      el('div', { className: 'form-grid', attrs: { style: 'margin-bottom: 16px;' } }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Invoice Number' }),
          el('input', {
            className: 'input',
            attrs: { type: 'text', readonly: true, value: state.invoiceNumberDisplay }
          })
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Invoice Date *', attrs: { for: 'lb-inv-date' } }),
          invoiceDateInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Bill Name (Optional)', attrs: { for: 'lb-bill-name' } }),
          billNameInput
        ]),
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Folder', attrs: { for: 'lb-folder' } }),
          el('div', { attrs: { style: 'display: flex; gap: 8px;' } }, [folderSelect, addFolderBtn])
        ])
      ]),

      // Transportation Details
      el('div', { className: 'section-header', attrs: { style: 'margin-bottom: 10px;' } }, [
        el('h3', { className: 'section-title', text: 'Transportation Details (Manual Entry)', attrs: { style: 'font-size: 1rem;' } }),
        el('button', {
          className: 'btn btn-sm',
          text: '+ Add Row',
          attrs: { type: 'button' },
          on: {
            click: () => {
              state.rows.push(createEmptyRow(state.invoiceDate || today));
              renderRowsEditor();
              refreshLivePreviewAndTotals();
            }
          }
        })
      ]),
      rowsContainer,

      // Totals, Stamp & Design
      el('div', { className: 'form-grid', attrs: { style: 'margin-top: 16px;' } }, [
        el('div', { className: 'form-field' }, [
          el('label', { className: 'form-label', text: 'Previous Balance (₹)', attrs: { for: 'lb-prev-balance' } }),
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
          el('label', { className: 'checkbox-row', attrs: { for: 'lb-stamp-check' } }, [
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
          el('label', { className: 'form-label', text: 'Bill Background Colour (White Default)', attrs: { for: 'lb-bg-color' } }),
          swatchesWrap
        ]),
        correctionReasonInput
          ? el('div', { className: 'form-field form-field--full' }, [
              el('label', { className: 'form-label', text: 'Revision / Correction Note', attrs: { for: 'lb-correction-reason' } }),
              correctionReasonInput
            ])
          : null
      ].filter(Boolean)),

      el('div', { className: 'form-actions' }, [
        el('button', {
          className: 'btn btn-primary',
          text: isEditingIssued
            ? 'Save Revision (Keep Original Snapshot)'
            : isEditing
              ? 'Save & Issue Local Bill'
              : 'Save & Issue Local Bill',
          attrs: { type: 'submit' }
        }),
        !isEditingIssued
          ? el('button', {
              className: 'btn',
              text: 'Save as Draft',
              attrs: { type: 'button' },
              on: { click: () => submitBill('DRAFT') }
            })
          : null,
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
                      'Are you sure you want to delete this Local Bill? Customer Companies and Daily Trips remain unaffected, and this Invoice Number will not be reused.',
                    confirmLabel: 'Delete Bill',
                    danger: true
                  });
                  if (!ok) return;
                  try {
                    await localBillService.deleteLocalBill(existingBill.id);
                    showToast(`Deleted Local Bill ${existingBill.invoice_number}.`, 'info');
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

  refreshLivePreviewAndTotals();
  return cleanupUrls;
}
