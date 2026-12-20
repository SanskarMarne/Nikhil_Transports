import { formatDisplayDate, isValidDateString } from '../../utils/dates.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { amountInWordsINR, formatPaiseNumber } from '../../utils/money.js';
import { computeSha256Hex } from '../assets/assetService.js';
import { loadPdfFonts } from './pdfFontLoader.js';
import {
  A4_PORTRAIT,
  autoTable,
  createA4PdfDocument,
  fillPageBackground,
  fitAspectBox,
  preparePdfImage
} from './pdfEngine.js';

function formatInvoiceDateDisplay(dateStr) {
  if (!dateStr) return '—';
  return isValidDateString(dateStr) ? formatDisplayDate(dateStr) : String(dateStr);
}

/**
 * Build canonical PDF filename from bill type and actual invoice number.
 * Examples:
 * - Nikhil_Transports_Local_Invoice_NT-0001.pdf
 * - Nikhil_Transports_Monthly_Invoice_NT-0002.pdf
 */
export function buildPdfFilename(billType, invoiceNumber) {
  const safeInvoice = String(invoiceNumber || 'DRAFT')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_');
  const kindLabel = billType === 'MONTHLY' ? 'Monthly' : 'Local';
  return `Nikhil_Transports_${kindLabel}_Invoice_${safeInvoice}.pdf`;
}

/**
 * Extract pure immutable display model from a saved bill + details without consulting
 * live trips, payment ledger, or current master data.
 */
export function buildPdfViewModelFromSavedBill(bill, details = {}, options = {}) {
  if (!bill) {
    throw new NotFoundError('Saved bill record not found.');
  }

  const { snapshotVersion = 'latest' } = options;
  const isMonthly = bill.bill_type === 'MONTHLY';

  const originalSnapshot = bill.issued_snapshot_json || null;
  const latestSnapshot = bill.active_snapshot_json || bill.issued_snapshot_json || null;
  const snap = snapshotVersion === 'original' ? originalSnapshot : latestSnapshot;

  const profileSnap = snap?.business_profile || {};
  const receiverSnap = snap?.receiver || {};
  const designSnap = snap?.design || {};
  const totalsSnap = snap?.totals || {};

  const lineItems = Array.isArray(details.lineItems) ? details.lineItems : [];
  const tripLinks = Array.isArray(details.tripLinks) ? details.tripLinks : [];

  const itemsSnap =
    snapshotVersion === 'original'
      ? Array.isArray(snap?.items)
        ? snap.items
        : []
      : isMonthly
        ? tripLinks.length > 0
          ? tripLinks
          : Array.isArray(snap?.items)
            ? snap.items
            : []
        : lineItems.length > 0
          ? lineItems
          : Array.isArray(snap?.items)
            ? snap.items
            : [];

  // Strictly manual Previous Balance preserved inside snapshot/bill (0 if empty/unset).
  const previousBalancePaise = Number.isSafeInteger(totalsSnap.previous_balance_paise)
    ? totalsSnap.previous_balance_paise
    : Number.isSafeInteger(bill.previous_balance_paise)
      ? bill.previous_balance_paise
      : 0;

  const currentBillAmountPaise = Number.isSafeInteger(totalsSnap.current_bill_amount_paise)
    ? totalsSnap.current_bill_amount_paise
    : Number.isSafeInteger(bill.current_bill_amount_paise)
      ? bill.current_bill_amount_paise
      : 0;

  const totalAmountPaise = Number.isSafeInteger(totalsSnap.total_amount_paise)
    ? totalsSnap.total_amount_paise
    : Number.isSafeInteger(bill.total_amount_paise)
      ? bill.total_amount_paise
      : previousBalancePaise + currentBillAmountPaise;

  const amountInWords =
    totalsSnap.amount_in_words_snapshot ||
    bill.amount_in_words_snapshot ||
    amountInWordsINR(totalAmountPaise);

  const invoiceNumber = bill.invoice_number || snap?.invoice_number || 'DRAFT';
  const invoiceDate = snap?.invoice_date || bill.invoice_date || '';

  // Note: Monthly Bill PDF deliberately excludes billing Start Date and End Date everywhere.
  const mainRowDate = snap?.main_row?.date || bill.main_row_date || invoiceDate;
  const mainRowParticulars = snap?.main_row?.particulars || bill.main_row_particulars || '';
  const mainRowVehicleType = snap?.main_row?.vehicle_type || bill.main_row_vehicle_type || '';
  const mainRowVehicleNumber = snap?.main_row?.vehicle_number || bill.main_row_vehicle_number || '';

  return {
    billId: bill.id,
    billType: isMonthly ? 'MONTHLY' : 'LOCAL',
    snapshotVersion: snapshotVersion === 'original' ? 'original' : 'latest',
    invoiceNumber,
    invoiceDate,
    businessProfile: {
      business_name: profileSnap.business_name || 'NIKHIL TRANSPORTS',
      mobile_number: profileSnap.mobile_number || '',
      contact_details: profileSnap.contact_details || '',
      address: profileSnap.address || '',
      gstin: profileSnap.gstin || '',
      bank_name: profileSnap.bank_name || '',
      account_holder_name: profileSnap.account_holder_name || '',
      account_number: profileSnap.account_number || '',
      ifsc_code: profileSnap.ifsc_code || '',
      gpay_upi_number: profileSnap.gpay_upi_number || '',
      other_payment_details: profileSnap.other_payment_details || '',
      bank_details: profileSnap.bank_details || '',
      logo_asset_id: profileSnap.logo_asset_id || null,
      proprietor_stamp_signature_asset_id:
        profileSnap.proprietor_stamp_signature_asset_id || null
    },
    receiver: {
      name: receiverSnap.name || bill.company_name_snapshot || bill.receiver_name || '',
      company_code: receiverSnap.company_code || bill.company_code_snapshot || '',
      address: receiverSnap.address ?? bill.receiver_address ?? '',
      contact: receiverSnap.contact ?? bill.receiver_contact ?? '',
      contact_person: receiverSnap.contact_person ?? bill.company_contact_person_snapshot ?? '',
      gstin: receiverSnap.gstin ?? bill.company_gstin_snapshot ?? ''
    },
    includeProprietorStamp: Boolean(
      designSnap.include_proprietor_stamp ?? bill.include_proprietor_stamp
    ),
    backgroundColor: designSnap.background_color || bill.background_color || '#FFFFFF',
    previousBalancePaise,
    currentBillAmountPaise,
    totalAmountPaise,
    amountInWords,
    mainRowDate,
    mainRowParticulars,
    mainRowVehicleType,
    mainRowVehicleNumber,
    localRows: isMonthly ? [] : itemsSnap,
    supportingTrips: isMonthly
      ? itemsSnap.map((row, idx) => ({
          ...row,
          serial_number: row.serial_number ?? idx + 1
        }))
      : []
  };
}

function buildBankLines(profile) {
  const lines = [
    profile.bank_name ? `Bank Name: ${profile.bank_name}` : null,
    profile.account_holder_name ? `A/C Holder: ${profile.account_holder_name}` : null,
    profile.account_number ? `A/C No.: ${profile.account_number}` : null,
    profile.ifsc_code ? `IFSC Code: ${profile.ifsc_code}` : null,
    profile.gpay_upi_number ? `GPay / UPI: ${profile.gpay_upi_number}` : null,
    profile.other_payment_details || null
  ].filter(Boolean);

  if (lines.length === 0 && profile.bank_details) {
    lines.push(profile.bank_details);
  }
  return lines;
}

function drawPage1Header(doc, model, logoImage) {
  const { marginMm, contentWidthMm } = A4_PORTRAIT;
  const startY = marginMm;
  const profile = model.businessProfile;
  const businessName = (profile.business_name || 'NIKHIL TRANSPORTS').toUpperCase();
  const contactLine = [
    profile.mobile_number ? `Mob: ${profile.mobile_number}` : null,
    profile.contact_details || null
  ]
    .filter(Boolean)
    .join(' | ');

  // Center block spans x=42..142 keeping 4mm+ clearance from Logo & Right doc label
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(14.5);
  const nameLines = doc.splitTextToSize(businessName, 98);

  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.5);
  const addrLines = profile.address ? doc.splitTextToSize(profile.address, 98) : [];
  const contactLines = contactLine ? doc.splitTextToSize(contactLine, 98) : [];

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(8.2);
  const gstLines = profile.gstin ? doc.splitTextToSize(`GSTIN: ${profile.gstin}`, 46) : [];

  const centerHeight =
    6.5 + nameLines.length * 6 + addrLines.length * 4.2 + contactLines.length * 4.2 + 4.5;
  const rightHeight = 14 + gstLines.length * 4 + 4;
  const headerHeight = Math.max(31, centerHeight, rightHeight);

  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.35);
  doc.rect(marginMm, startY, contentWidthMm, headerHeight);

  const logoBoxX = marginMm + 3;
  const logoBoxY = startY + (headerHeight - 23) / 2;
  const logoBoxW = 24;
  const logoBoxH = 23;

  if (logoImage) {
    const fitted = fitAspectBox(logoImage.width, logoImage.height, logoBoxW, logoBoxH);
    doc.addImage(
      logoImage.dataUrl,
      logoImage.format,
      logoBoxX + fitted.offsetX,
      logoBoxY + fitted.offsetY,
      fitted.w,
      fitted.h
    );
  } else {
    doc.setDrawColor(130, 130, 130);
    doc.setLineWidth(0.2);
    doc.rect(logoBoxX, logoBoxY, logoBoxW, logoBoxH);
    doc.setFont('NotoSans', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(90, 90, 90);
    doc.text('LOGO', logoBoxX + logoBoxW / 2, logoBoxY + logoBoxH / 2 + 1, { align: 'center' });
    doc.setDrawColor(25, 25, 25);
  }

  const centerX = marginMm + 82;
  let cy = startY + 8.5;
  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(14.5);
  for (const line of nameLines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 6;
  }

  doc.setTextColor(55, 55, 55);
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.5);
  for (const line of addrLines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 4.2;
  }
  for (const line of contactLines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 4.2;
  }

  const rightX = marginMm + contentWidthMm - 3;
  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(11);
  doc.text(model.billType === 'MONTHLY' ? 'MONTHLY BILL' : 'BILL / INVOICE', rightX, startY + 9, {
    align: 'right'
  });

  if (gstLines.length > 0) {
    doc.setFont('NotoSans', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(40, 40, 40);
    let gy = startY + 15.5;
    for (const line of gstLines) {
      doc.text(line, rightX, gy, { align: 'right' });
      gy += 4;
    }
  }

  doc.setTextColor(17, 17, 17);
  return startY + headerHeight;
}

function drawPage1Metadata(doc, model, topY) {
  const { marginMm, contentWidthMm } = A4_PORTRAIT;
  const leftWidth = 114;
  const rightX = marginMm + leftWidth;
  const rightWidth = contentWidthMm - leftWidth;

  const rec = model.receiver;
  const leftTextWidth = leftWidth - 7;

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(10.5);
  const recNameLines = doc.splitTextToSize(rec.name || '—', leftTextWidth);

  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.5);
  const recDetailLines = [];
  if (rec.address) {
    recDetailLines.push(...doc.splitTextToSize(rec.address, leftTextWidth));
  }
  if (rec.contact_person) {
    recDetailLines.push(...doc.splitTextToSize(`Attn: ${rec.contact_person}`, leftTextWidth));
  }
  if (rec.contact) {
    recDetailLines.push(...doc.splitTextToSize(`Contact: ${rec.contact}`, leftTextWidth));
  }
  if (rec.gstin) {
    recDetailLines.push(...doc.splitTextToSize(`GSTIN: ${rec.gstin}`, leftTextWidth));
  }

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(9.5);
  const invoiceNumLines = doc.splitTextToSize(model.invoiceNumber, rightWidth - 30);

  const leftHeight = 10 + recNameLines.length * 4.8 + recDetailLines.length * 4.1 + 3.5;
  const rightHeight = 14 + invoiceNumLines.length * 4.6 + 6;
  const boxHeight = Math.max(25, leftHeight, rightHeight);

  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.3);
  doc.rect(marginMm, topY, leftWidth, boxHeight);
  doc.rect(rightX, topY, rightWidth, boxHeight);

  let ly = topY + 5.5;
  doc.setTextColor(75, 85, 99);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(8);
  doc.text('To,', marginMm + 3.5, ly);
  ly += 4.8;

  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(10.5);
  for (const line of recNameLines) {
    doc.text(line, marginMm + 3.5, ly);
    ly += 4.8;
  }

  doc.setTextColor(35, 35, 35);
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.5);
  for (const line of recDetailLines) {
    doc.text(line, marginMm + 3.5, ly);
    ly += 4.1;
  }

  const labelX = rightX + 3.5;
  const valueX = rightX + rightWidth - 3.5;

  let ry = topY + 7.5;
  doc.setTextColor(75, 85, 99);
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.8);
  doc.text('Invoice No. :', labelX, ry);

  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(9.5);
  for (const line of invoiceNumLines) {
    doc.text(line, valueX, ry, { align: 'right' });
    ry += 4.6;
  }

  ry += 2.2;
  doc.setTextColor(75, 85, 99);
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.8);
  doc.text('Date :', labelX, ry);

  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(9.5);
  doc.text(formatInvoiceDateDisplay(model.invoiceDate), valueX, ry, { align: 'right' });

  return topY + boxHeight;
}

function drawExtendedTableGrid(doc, startY, endY) {
  if (endY <= startY + 0.5) return;
  const colEdges = [10, 22, 47, 116, 143, 171, 200];
  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.25);
  for (const x of colEdges) {
    doc.line(x, startY, x, endY);
  }
  doc.line(10, endY, 200, endY);
}

function measureBottomSection(doc, model) {
  const leftWidth = 106;
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(8.8);
  const wordsLines = doc.splitTextToSize(model.amountInWords || '', leftWidth - 7);
  const summaryHeight = Math.max(27, 10 + wordsLines.length * 4.5 + 3);

  const bankLines = buildBankLines(model.businessProfile);
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.2);
  const wrappedBankLines = [];
  for (const bLine of bankLines) {
    wrappedBankLines.push(...doc.splitTextToSize(bLine, leftWidth - 7));
  }
  if (wrappedBankLines.length === 0) {
    wrappedBankLines.push('[Configure Bank Details in Settings]');
  }
  const footerHeight = Math.max(46, 10 + wrappedBankLines.length * 4.1 + 4);

  return {
    wordsLines,
    summaryHeight,
    wrappedBankLines,
    footerHeight,
    totalHeight: summaryHeight + footerHeight
  };
}

function drawSummaryAndFooter(doc, model, stampImage, startY, preMeasured = null) {
  const { marginMm, contentWidthMm } = A4_PORTRAIT;
  const leftWidth = 106;
  const rightX = marginMm + leftWidth;
  const rightWidth = contentWidthMm - leftWidth;

  const metrics = preMeasured || measureBottomSection(doc, model);
  const { wordsLines, summaryHeight, wrappedBankLines, footerHeight } = metrics;

  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.3);
  doc.rect(marginMm, startY, leftWidth, summaryHeight);
  doc.rect(rightX, startY, rightWidth, summaryHeight);

  doc.setTextColor(75, 85, 99);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(8);
  doc.text('Amount in Words:', marginMm + 3.5, startY + 5.5);

  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(8.8);
  let wy = startY + 11;
  for (const line of wordsLines) {
    doc.text(line, marginMm + 3.5, wy);
    wy += 4.5;
  }

  const rowH = summaryHeight / 3;
  doc.setFillColor(243, 244, 246);
  doc.rect(rightX + 0.15, startY + rowH * 2 + 0.15, rightWidth - 0.3, rowH - 0.3, 'F');
  doc.setDrawColor(25, 25, 25);
  doc.line(rightX, startY + rowH, rightX + rightWidth, startY + rowH);
  doc.line(rightX, startY + rowH * 2, rightX + rightWidth, startY + rowH * 2);

  doc.setTextColor(35, 35, 35);
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.6);
  const row1Y = startY + rowH * 0.5 + 1.2;
  doc.text('Previous Balance', rightX + 3.5, row1Y);
  doc.text(`₹ ${formatPaiseNumber(model.previousBalancePaise)}`, rightX + rightWidth - 3.5, row1Y, {
    align: 'right'
  });

  const row2Y = startY + rowH * 1.5 + 1.2;
  doc.text('Current Bill Amount', rightX + 3.5, row2Y);
  doc.text(
    `₹ ${formatPaiseNumber(model.currentBillAmountPaise)}`,
    rightX + rightWidth - 3.5,
    row2Y,
    { align: 'right' }
  );

  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(9.5);
  const row3Y = startY + rowH * 2.5 + 1.4;
  doc.text('Total Amount', rightX + 3.5, row3Y);
  doc.text(
    `₹ ${formatPaiseNumber(model.totalAmountPaise)}`,
    rightX + rightWidth - 3.5,
    row3Y,
    { align: 'right' }
  );

  const footerY = startY + summaryHeight;
  doc.setLineWidth(0.3);
  doc.rect(marginMm, footerY, leftWidth, footerHeight);
  doc.rect(rightX, footerY, rightWidth, footerHeight);

  doc.setTextColor(75, 85, 99);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(8);
  doc.text('Bank Details:', marginMm + 3.5, footerY + 5.5);

  doc.setTextColor(25, 25, 25);
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.2);
  let by = footerY + 10.5;
  for (const line of wrappedBankLines) {
    doc.text(line, marginMm + 3.5, by);
    by += 4.1;
  }

  const signCenterX = rightX + rightWidth / 2;
  const businessTitle = `From ${model.businessProfile.business_name || 'Nikhil Transports'}`;
  doc.setTextColor(17, 17, 17);
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(9.2);
  const fromLines = doc.splitTextToSize(businessTitle, rightWidth - 7).slice(0, 2);
  let sy = footerY + 6.5;
  for (const line of fromLines) {
    doc.text(line, signCenterX, sy, { align: 'center' });
    sy += 4.3;
  }

  const propY = footerY + footerHeight - 4.5;
  if (model.includeProprietorStamp && stampImage) {
    const stampTopY = sy + 1;
    const stampBottomLimit = propY - 4.5;
    const maxStampW = 46;
    const maxStampH = Math.max(12, stampBottomLimit - stampTopY);
    const stampBoxX = signCenterX - maxStampW / 2;
    const fitted = fitAspectBox(stampImage.width, stampImage.height, maxStampW, maxStampH);
    doc.addImage(
      stampImage.dataUrl,
      stampImage.format,
      stampBoxX + fitted.offsetX,
      stampTopY + fitted.offsetY,
      fitted.w,
      fitted.h
    );
  }

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(9);
  doc.text('Proprietor', signCenterX, propY, { align: 'center' });

  return footerY + footerHeight;
}

function drawSupportingPageHeader(doc, model) {
  const { marginMm, contentWidthMm } = A4_PORTRAIT;
  const y = marginMm;
  const h = 18;
  const businessName = (model.businessProfile.business_name || 'NIKHIL TRANSPORTS').toUpperCase();
  const customerLabel = `${model.receiver.company_code ? `${model.receiver.company_code} | ` : ''}${model.receiver.name || '—'}`;

  doc.setDrawColor(25, 25, 25);
  doc.setLineWidth(0.3);
  doc.rect(marginMm, y, contentWidthMm, h);

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(17, 17, 17);
  const titleLines = doc.splitTextToSize(`${businessName} — SUPPORTING TRIP DETAILS`, 128);
  doc.text(titleLines[0], marginMm + 3.5, y + 6.8);

  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(45, 45, 45);
  const custLines = doc.splitTextToSize(`Customer: ${customerLabel}`, 128);
  doc.text(custLines[0], marginMm + 3.5, y + 13);

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(17, 17, 17);
  doc.text(`Invoice No.: ${model.invoiceNumber}`, marginMm + contentWidthMm - 3.5, y + 6.8, {
    align: 'right'
  });

  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(85, 85, 85);
  doc.text('Monthly Trip Annex (Informational Details)', marginMm + contentWidthMm - 3.5, y + 13, {
    align: 'right'
  });
}

function drawAllPageFooters(doc, model) {
  const totalPages = doc.getNumberOfPages();
  if (totalPages <= 1) return;

  const { marginMm, contentWidthMm } = A4_PORTRAIT;
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(100, 100, 100);
    doc.setLineWidth(0.2);
    doc.line(marginMm, 283, marginMm + contentWidthMm, 283);
    doc.setFont('NotoSans', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(40, 40, 40);
    doc.text(`Invoice No.: ${model.invoiceNumber}`, marginMm, 288);
    doc.text(`Page ${p} of ${totalPages}`, marginMm + contentWidthMm, 288, { align: 'right' });
  }
}

/**
 * Pure PDF rendering function from an already-resolved bill view model + font & image assets.
 * @returns {import('jspdf').jsPDF}
 */
export function renderBillPdfDocument(model, { fonts, logoImage = null, stampImage = null, compress = true }) {
  const doc = createA4PdfDocument({
    fonts,
    backgroundColor: model.backgroundColor,
    compress
  });

  const headerBottomY = drawPage1Header(doc, model, logoImage);
  const metaBottomY = drawPage1Metadata(doc, model, headerBottomY);

  const isMonthly = model.billType === 'MONTHLY';
  const page1TableRows = isMonthly
    ? [
        [
          '1',
          formatInvoiceDateDisplay(model.mainRowDate || model.invoiceDate),
          model.mainRowParticulars ||
            `Monthly Transportation Charges (${model.supportingTrips.length} Trip${
              model.supportingTrips.length === 1 ? '' : 's'
            })`,
          model.mainRowVehicleType || 'As per attached sheet',
          model.mainRowVehicleNumber || `${model.supportingTrips.length} Trip(s)`,
          formatPaiseNumber(model.currentBillAmountPaise)
        ]
      ]
    : model.localRows.map((row, idx) => [
        String(idx + 1),
        formatInvoiceDateDisplay(row.line_date),
        row.particulars || '',
        row.vehicle_type || '',
        row.vehicle_number || '',
        formatPaiseNumber(row.amount_paise || 0)
      ]);

  const sharedColumnStyles = {
    0: { cellWidth: 12, halign: 'center' },
    1: { cellWidth: 25, halign: 'left' },
    2: { cellWidth: 69, halign: 'left' },
    3: { cellWidth: 27, halign: 'left' },
    4: { cellWidth: 28, halign: 'left' },
    5: { cellWidth: 29, halign: 'right' }
  };

  let page1RenderedPageCount = 1;

  autoTable(doc, {
    startY: metaBottomY,
    margin: { top: 10, left: 10, right: 10, bottom: 20 },
    tableWidth: 190,
    theme: 'grid',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    head: [['Sr. No.', 'Date', 'Particulars', 'Vehicle Type', 'Vehicle No.', 'Amount (₹)']],
    body: page1TableRows.length > 0 ? page1TableRows : [['—', '—', 'No transportation rows.', '—', '—', '0.00']],
    styles: {
      font: 'NotoSans',
      fontSize: 8.5,
      textColor: [17, 17, 17],
      lineColor: [30, 30, 30],
      lineWidth: 0.25,
      fillColor: false,
      cellPadding: { top: 2.5, right: 2.3, bottom: 2.5, left: 2.3 },
      valign: 'middle',
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [17, 17, 17],
      font: 'NotoSans',
      fontStyle: 'bold',
      fontSize: 8.5,
      lineColor: [25, 25, 25],
      lineWidth: 0.28,
      cellPadding: { top: 2.6, right: 2.3, bottom: 2.6, left: 2.3 }
    },
    columnStyles: sharedColumnStyles,
    willDrawPage: (hookData) => {
      if (hookData.pageNumber > page1RenderedPageCount) {
        page1RenderedPageCount = hookData.pageNumber;
        fillPageBackground(doc, model.backgroundColor);
      }
      doc.setFont('NotoSans', 'normal');
      doc.setTextColor(17, 17, 17);
      doc.setDrawColor(17, 17, 17);
    }
  });

  const bottomMetrics = measureBottomSection(doc, model);
  const footerAnchorY = Math.min(209, A4_PORTRAIT.heightMm - 17 - bottomMetrics.totalHeight);
  const lastTableY = doc.lastAutoTable?.finalY ?? metaBottomY;

  if (lastTableY <= footerAnchorY) {
    drawExtendedTableGrid(doc, lastTableY, footerAnchorY);
    drawSummaryAndFooter(doc, model, stampImage, footerAnchorY, bottomMetrics);
  } else {
    // Large Local Bill spilled below Page 1 footer anchor: finish totals cleanly on next page
    doc.addPage('a4', 'portrait');
    fillPageBackground(doc, model.backgroundColor);
    drawSummaryAndFooter(doc, model, stampImage, 14, bottomMetrics);
  }

  // Monthly Bill Page 2+ Supporting Trip-Detail Pages
  if (isMonthly && model.supportingTrips.length > 0) {
    doc.addPage('a4', 'portrait');
    const supportingRows = model.supportingTrips.map((row, idx) => [
      String(row.serial_number ?? idx + 1),
      formatInvoiceDateDisplay(row.entry_date || row.trip_date || row.line_date),
      row.particulars || row.particulars_snapshot || '—',
      row.vehicle_type_snapshot || row.vehicle_type || '',
      row.vehicle_number_snapshot || row.vehicle_number || '',
      formatPaiseNumber(row.charges_paise ?? row.charges_paise_snapshot ?? row.amount_paise ?? 0)
    ]);

    autoTable(doc, {
      startY: 30,
      margin: { top: 30, left: 10, right: 10, bottom: 20 },
      tableWidth: 190,
      theme: 'grid',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      head: [['Sr. No.', 'Date', 'Particulars', 'Vehicle Type', 'Vehicle No.', 'Amount (₹)']],
      body: supportingRows,
      styles: {
        font: 'NotoSans',
        fontSize: 8.2,
        textColor: [17, 17, 17],
        lineColor: [30, 30, 30],
        lineWidth: 0.25,
        fillColor: false,
        cellPadding: { top: 2.1, right: 2.2, bottom: 2.1, left: 2.2 },
        valign: 'middle',
        overflow: 'linebreak'
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [17, 17, 17],
        font: 'NotoSans',
        fontStyle: 'bold',
        fontSize: 8.2,
        lineColor: [25, 25, 25],
        lineWidth: 0.28,
        cellPadding: { top: 2.3, right: 2.2, bottom: 2.3, left: 2.2 }
      },
      columnStyles: sharedColumnStyles,
      willDrawPage: () => {
        fillPageBackground(doc, model.backgroundColor);
        drawSupportingPageHeader(doc, model);
        doc.setFont('NotoSans', 'normal');
        doc.setTextColor(17, 17, 17);
        doc.setDrawColor(17, 17, 17);
      }
    });

    let summaryY = (doc.lastAutoTable?.finalY ?? 30) + 3.5;
    if (summaryY + 13 > 279) {
      doc.addPage('a4', 'portrait');
      fillPageBackground(doc, model.backgroundColor);
      drawSupportingPageHeader(doc, model);
      summaryY = 31;
    }

    doc.setDrawColor(25, 25, 25);
    doc.setLineWidth(0.3);
    doc.rect(A4_PORTRAIT.marginMm, summaryY, A4_PORTRAIT.contentWidthMm, 11);
    doc.setFont('NotoSans', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      `Total Supporting Trips: ${model.supportingTrips.length} (Details only — included on Page 1)`,
      A4_PORTRAIT.marginMm + 3.5,
      summaryY + 6.9
    );
    doc.setFont('NotoSans', 'bold');
    doc.setFontSize(9);
    doc.text(
      `Total Charges: ₹ ${formatPaiseNumber(model.currentBillAmountPaise)}`,
      A4_PORTRAIT.marginMm + A4_PORTRAIT.contentWidthMm - 3.5,
      summaryY + 6.9,
      { align: 'right' }
    );
  }

  drawAllPageFooters(doc, model);
  return doc;
}

export function createBillPdfService({ repos, billFoundationService, customFonts = null }) {
  async function loadAssetForPdf(assetId) {
    if (!assetId) return null;
    try {
      const [meta, blobRecord] = await Promise.all([
        repos.assets.getById(assetId, { includeDeleted: true }),
        repos.assets.getAssetBlob(assetId)
      ]);
      if (!blobRecord?.data) return null;

      const bytes =
        blobRecord.data instanceof Uint8Array
          ? blobRecord.data
          : blobRecord.data instanceof ArrayBuffer
            ? new Uint8Array(blobRecord.data)
            : typeof Blob !== 'undefined' &&
                blobRecord.data instanceof Blob &&
                typeof blobRecord.data.arrayBuffer === 'function'
              ? new Uint8Array(await blobRecord.data.arrayBuffer())
              : null;
      if (!bytes) return null;

      if (meta?.checksum_sha256 && globalThis.crypto?.subtle?.digest) {
        const actualHash = await computeSha256Hex(bytes);
        if (actualHash !== meta.checksum_sha256) {
          return null;
        }
      }

      return await preparePdfImage(bytes, meta?.mime_type || 'image/png');
    } catch {
      return null;
    }
  }

  /**
   * Generate an A4 portrait PDF strictly from a saved bill's immutable snapshot.
   * Never mutates trips, payment ledger, bill records, or invoice sequences.
   */
  async function generateBillPdf(billId, options = {}) {
    if (!billId) {
      throw new ValidationError('Save the bill first before generating a PDF.');
    }

    const { snapshotVersion = 'latest', compress = true } = options;
    const details = await billFoundationService.getBillWithDetails(billId);
    const model = buildPdfViewModelFromSavedBill(details.bill, details, { snapshotVersion });

    const [fonts, logoImage, stampImage] = await Promise.all([
      loadPdfFonts(customFonts),
      loadAssetForPdf(model.businessProfile.logo_asset_id),
      model.includeProprietorStamp
        ? loadAssetForPdf(model.businessProfile.proprietor_stamp_signature_asset_id)
        : Promise.resolve(null)
    ]);

    const doc = renderBillPdfDocument(model, {
      fonts,
      logoImage,
      stampImage,
      compress
    });

    const arrayBuffer = doc.output('arraybuffer');
    const bytes = new Uint8Array(arrayBuffer);
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const filename = buildPdfFilename(model.billType, model.invoiceNumber);

    return {
      billId: model.billId,
      billType: model.billType,
      invoiceNumber: model.invoiceNumber,
      snapshotVersion: model.snapshotVersion,
      filename,
      pageCount: doc.getNumberOfPages(),
      bytes,
      blob,
      model
    };
  }

  /**
   * Trigger a client-side offline browser file download for a saved bill's PDF.
   */
  async function downloadBillPdf(billId, options = {}) {
    const result = await generateBillPdf(billId, options);
    if (typeof document !== 'undefined' && typeof URL?.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(result.blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = result.filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // Ignore URL cleanup error.
        }
      }, 1000);
    }
    return result;
  }

  return {
    generateBillPdf,
    downloadBillPdf,
    buildPdfFilename
  };
}
