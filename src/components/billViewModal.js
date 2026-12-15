import { clearElement, el } from '../utils/sanitize.js';
import { confirmAction, openModal } from './modal.js';
import { showToast } from './toast.js';
import { getUserFriendlyErrorMessage } from '../utils/errors.js';
import { renderInvoicePreview } from './invoicePreview.js';

/**
 * Shared read-only bill preview modal supporting Original Issued Snapshot vs Latest Revision
 * and snapshot-based offline PDF download across Bill Management, My Folders, and All Bills.
 */
export async function openBillViewModal(billId, { services, activeObjectUrls = [] }) {
  const details = await services.billFoundationService.getBillWithDetails(billId);
  const fullBill = details.bill;
  const isMonthly = fullBill.bill_type === 'MONTHLY';
  const originalSnapshot = fullBill.issued_snapshot_json;
  const latestSnapshot = fullBill.active_snapshot_json || fullBill.issued_snapshot_json;
  const hasRevisions = (fullBill.revision_number || 0) > 0;
  let showingOriginal = false;

  const previewContainer = el('div', { className: 'invoice-preview-shell' });
  const statusBar = el('div', {
    className: 'section-header',
    attrs: { style: 'margin-bottom: 10px;' }
  });

  async function renderSnapshotIntoModal() {
    const snap = showingOriginal ? originalSnapshot : latestSnapshot;
    const profileSnap = snap?.business_profile || {};
    const receiverSnap = snap?.receiver || {};
    const designSnap = snap?.design || {};
    const totalsSnap = snap?.totals || {};
    const itemsSnap = showingOriginal
      ? snap?.items || []
      : isMonthly
        ? details.tripLinks.length > 0
          ? details.tripLinks
          : snap?.items || []
        : details.lineItems.length > 0
          ? details.lineItems
          : snap?.items || [];

    const [logoUrl, stampUrl] = await Promise.all([
      services.assetService.getAssetDataUrl(profileSnap.logo_asset_id),
      services.assetService.getAssetDataUrl(profileSnap.proprietor_stamp_signature_asset_id)
    ]);
    if (logoUrl) activeObjectUrls.push(logoUrl);
    if (stampUrl) activeObjectUrls.push(stampUrl);

    clearElement(statusBar);
    statusBar.appendChild(
      el('span', {
        className: 'status-pill status-pill--info',
        text: showingOriginal
          ? 'Viewing Original Issued Snapshot (Preserved)'
          : hasRevisions
            ? `Viewing Revision #${fullBill.revision_number}`
            : `${fullBill.bill_status} Snapshot`
      })
    );

    if (hasRevisions) {
      statusBar.appendChild(
        el('button', {
          className: 'btn btn-sm',
          text: showingOriginal
            ? `Switch to Latest Revision #${fullBill.revision_number}`
            : 'View Original Issued Snapshot',
          attrs: { type: 'button' },
          on: {
            click: () => {
              showingOriginal = !showingOriginal;
              renderSnapshotIntoModal();
            }
          }
        })
      );
    }

    statusBar.appendChild(
      el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Download PDF',
        attrs: { type: 'button' },
        on: {
          click: async () => {
            try {
              const res = await services.billPdfService.downloadBillPdf(fullBill.id, {
                snapshotVersion: showingOriginal ? 'original' : 'latest'
              });
              showToast(
                `Downloaded ${res.filename} (${res.pageCount} page${res.pageCount === 1 ? '' : 's'}).`,
                'success'
              );
            } catch (err) {
              showToast(getUserFriendlyErrorMessage(err), 'error');
            }
          }
        }
      })
    );

    renderInvoicePreview(previewContainer, {
      billType: fullBill.bill_type,
      profile: profileSnap,
      logoUrl,
      stampUrl,
      invoiceNumber: fullBill.invoice_number,
      invoiceDate: snap?.invoice_date || fullBill.invoice_date,
      receiverName: receiverSnap.name || fullBill.receiver_name,
      receiverCompanyCode: receiverSnap.company_code || fullBill.company_code_snapshot || '',
      receiverAddress: receiverSnap.address ?? fullBill.receiver_address,
      receiverContact: receiverSnap.contact ?? fullBill.receiver_contact,
      receiverContactPerson: receiverSnap.contact_person || '',
      receiverGstin: receiverSnap.gstin || '',
      periodStart: snap?.billing_period?.start_date || fullBill.period_start || '',
      periodEnd: snap?.billing_period?.end_date || fullBill.period_end || '',
      mainRowDate: snap?.main_row?.date || fullBill.main_row_date || '',
      mainRowParticulars: snap?.main_row?.particulars || fullBill.main_row_particulars || '',
      mainRowVehicleType: snap?.main_row?.vehicle_type || fullBill.main_row_vehicle_type || '',
      mainRowVehicleNumber:
        snap?.main_row?.vehicle_number || fullBill.main_row_vehicle_number || '',
      rows: isMonthly ? [] : itemsSnap,
      supportingTrips: isMonthly ? itemsSnap : [],
      previousBalancePaise:
        totalsSnap.previous_balance_paise ?? fullBill.previous_balance_paise,
      currentBillAmountPaise:
        totalsSnap.current_bill_amount_paise ?? fullBill.current_bill_amount_paise,
      totalAmountPaise: totalsSnap.total_amount_paise ?? fullBill.total_amount_paise,
      amountInWords: totalsSnap.amount_in_words_snapshot || fullBill.amount_in_words_snapshot,
      includeProprietorStamp:
        designSnap.include_proprietor_stamp ?? fullBill.include_proprietor_stamp,
      backgroundColor: designSnap.background_color || fullBill.background_color || '#FFFFFF'
    });
  }

  const wrapper = el('div', {}, [statusBar, previewContainer]);
  await renderSnapshotIntoModal();
  openModal({
    title: `${isMonthly ? 'Monthly' : 'Local'} Bill Preview — ${fullBill.invoice_number}`,
    content: wrapper,
    maxWidth: '860px'
  });
}

/**
 * Shared modal to move one bill to any existing folder or Unfiled without modifying snapshots.
 */
export function openMoveBillToFolderModal(bill, { folders = [], services, onMoved }) {
  const folderSelect = el('select', { className: 'select' }, [
    el('option', {
      text: 'Unfiled',
      attrs: { value: '', selected: !bill.folder_id }
    }),
    ...folders.map((f) =>
      el('option', {
        text: `${f.name} (${f.bill_count} bill${f.bill_count === 1 ? '' : 's'})`,
        attrs: { value: f.id, selected: bill.folder_id === f.id }
      })
    )
  ]);

  let modalCtrl = null;
  const form = el(
    'form',
    {
      on: {
        submit: async (e) => {
          e.preventDefault();
          try {
            const targetId = folderSelect.value || null;
            await services.folderService.moveBillToFolder(bill.id, targetId);
            const targetLabel =
              folders.find((f) => f.id === targetId)?.name || 'Unfiled';
            showToast(`Moved ${bill.invoice_number} to "${targetLabel}".`, 'success');
            modalCtrl?.close();
            if (typeof onMoved === 'function') {
              await onMoved(targetId);
            }
          } catch (err) {
            showToast(getUserFriendlyErrorMessage(err), 'error');
          }
        }
      }
    },
    [
      el('p', {
        className: 'form-help',
        text: `Moving ${bill.invoice_number} only changes its folder organisation. Its Invoice Number, totals, and immutable snapshot stay untouched.`,
        attrs: { style: 'margin-bottom: 12px;' }
      }),
      el('div', { className: 'form-field', attrs: { style: 'margin-bottom: 14px;' } }, [
        el('label', { className: 'form-label', text: 'Destination Folder' }),
        folderSelect
      ]),
      el('div', { className: 'form-actions' }, [
        el('button', { className: 'btn btn-primary', text: 'Move Bill', attrs: { type: 'submit' } }),
        el('button', {
          className: 'btn',
          text: 'Cancel',
          attrs: { type: 'button' },
          on: { click: () => modalCtrl?.close() }
        })
      ])
    ]
  );

  modalCtrl = openModal({
    title: `Move ${bill.invoice_number} to Folder`,
    content: form,
    maxWidth: '420px'
  });
}

/**
 * Shared confirmation-guarded bill deletion preserving companies, trips, payments, and issued invoice numbers.
 */
export async function confirmAndDeleteBill(bill, { services, onDeleted }) {
  const isMonthly = bill.bill_type === 'MONTHLY';
  const ok = await confirmAction({
    title: `Delete ${bill.invoice_number}?`,
    message: isMonthly
      ? 'Deleting this Monthly Bill removes only the bill and its trip links. Daily Trips, Payment Ledger entries, and Customer Companies are preserved, and this Invoice Number will never be reused.'
      : 'Deleting this Local Bill removes the bill record only. Customer Companies and Daily Trips are preserved, and this Invoice Number will never be reused.',
    confirmLabel: 'Delete Bill',
    danger: true
  });
  if (!ok) return false;

  try {
    if (isMonthly) {
      await services.monthlyBillService.deleteMonthlyBill(bill.id);
    } else {
      await services.localBillService.deleteLocalBill(bill.id);
    }
    showToast(`Deleted ${isMonthly ? 'Monthly' : 'Local'} Bill ${bill.invoice_number}.`, 'info');
    if (typeof onDeleted === 'function') {
      await onDeleted();
    }
    return true;
  } catch (err) {
    showToast(getUserFriendlyErrorMessage(err), 'error');
    return false;
  }
}
