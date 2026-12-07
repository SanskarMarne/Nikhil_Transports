import { formatDisplayDate, isValidDateString } from '../utils/dates.js';
import { formatPaiseNumber } from '../utils/money.js';
import { clearElement, el } from '../utils/sanitize.js';

function formatInvoiceDateDisplay(dateStr) {
  if (!dateStr) return '—';
  return isValidDateString(dateStr) ? formatDisplayDate(dateStr) : dateStr;
}

/**
 * Shared Nikhil Transports A4 black-and-white ruled invoice preview renderer.
 * Supports customizable background colour (default #FFFFFF), optional logo and combined
 * transparent Proprietor Stamp & Signature PNG, and Local/Monthly Page 1 layout.
 */
export function renderInvoicePreview(container, data) {
  clearElement(container);

  const {
    profile = {},
    logoUrl = null,
    stampUrl = null,
    invoiceNumber = 'NT-0001',
    invoiceDate = '',
    receiverName = '',
    receiverAddress = '',
    receiverContact = '',
    receiverContactPerson = '',
    receiverGstin = '',
    rows = [],
    previousBalancePaise = 0,
    currentBillAmountPaise = 0,
    totalAmountPaise = 0,
    amountInWords = 'Rupees Zero Only',
    includeProprietorStamp = false,
    backgroundColor = '#FFFFFF'
  } = data;

  const businessName = profile.business_name || 'NIKHIL TRANSPORTS';
  const contactLine = [
    profile.mobile_number ? `Mob: ${profile.mobile_number}` : null,
    profile.contact_details || null
  ]
    .filter(Boolean)
    .join(' | ');

  const bankLines = [
    profile.bank_name ? `Bank Name: ${profile.bank_name}` : null,
    profile.account_holder_name ? `A/C Holder: ${profile.account_holder_name}` : null,
    profile.account_number ? `A/C No.: ${profile.account_number}` : null,
    profile.ifsc_code ? `IFSC Code: ${profile.ifsc_code}` : null,
    profile.gpay_upi_number ? `GPay / UPI: ${profile.gpay_upi_number}` : null,
    profile.other_payment_details || null
  ].filter(Boolean);

  if (bankLines.length === 0 && profile.bank_details) {
    bankLines.push(profile.bank_details);
  }

  const sheet = el(
    'article',
    {
      className: 'invoice-a4-sheet',
      attrs: {
        style: `background-color: ${backgroundColor || '#FFFFFF'};`,
        'aria-label': `Invoice preview ${invoiceNumber}`
      }
    },
    [
      // Top Header: Logo + Business Name + Address + Contact + GSTIN
      el('header', { className: 'inv-header' }, [
        el('div', { className: 'inv-header-left' }, [
          logoUrl
            ? el('img', {
                className: 'inv-logo',
                attrs: { src: logoUrl, alt: `${businessName} logo` }
              })
            : el('div', { className: 'inv-logo-placeholder', text: 'LOGO' })
        ]),
        el('div', { className: 'inv-header-center' }, [
          el('h2', { className: 'inv-business-name', text: businessName.toUpperCase() }),
          profile.address ? el('p', { className: 'inv-subline', text: profile.address }) : null,
          contactLine ? el('p', { className: 'inv-subline', text: contactLine }) : null
        ]),
        el('div', { className: 'inv-header-right' }, [
          el('div', { className: 'inv-doc-label', text: 'BILL / INVOICE' }),
          profile.gstin
            ? el('div', { className: 'inv-gstin', text: `GSTIN: ${profile.gstin}` })
            : null
        ])
      ]),

      // Upper Metadata Split: Receiver Details (Left) | Invoice Number & Date (Right)
      el('section', { className: 'inv-meta-grid' }, [
        el('div', { className: 'inv-meta-box inv-meta-receiver' }, [
          el('div', { className: 'inv-box-label', text: 'To,' }),
          el('div', {
            className: 'inv-receiver-name',
            text: receiverName || '[Select Customer Company]'
          }),
          receiverAddress
            ? el('div', { className: 'inv-receiver-line', text: receiverAddress })
            : null,
          receiverContactPerson
            ? el('div', { className: 'inv-receiver-line', text: `Attn: ${receiverContactPerson}` })
            : null,
          receiverContact
            ? el('div', { className: 'inv-receiver-line', text: `Contact: ${receiverContact}` })
            : null,
          receiverGstin
            ? el('div', { className: 'inv-receiver-line', text: `GSTIN: ${receiverGstin}` })
            : null
        ]),
        el('div', { className: 'inv-meta-box inv-meta-invoice' }, [
          el('div', { className: 'inv-kv-row' }, [
            el('span', { className: 'inv-kv-key', text: 'Invoice No. :' }),
            el('strong', { className: 'inv-kv-val', text: invoiceNumber })
          ]),
          el('div', { className: 'inv-kv-row' }, [
            el('span', { className: 'inv-kv-key', text: 'Date :' }),
            el('strong', { className: 'inv-kv-val', text: formatInvoiceDateDisplay(invoiceDate) })
          ])
        ])
      ]),

      // Center Transportation Table
      el('section', { className: 'inv-table-section' }, [
        el('table', { className: 'inv-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Sr. No.', attrs: { style: 'width: 7%;' } }),
              el('th', { text: 'Date', attrs: { style: 'width: 14%;' } }),
              el('th', { text: 'Particulars', attrs: { style: 'width: 35%;' } }),
              el('th', { text: 'Vehicle Type', attrs: { style: 'width: 14%;' } }),
              el('th', { text: 'Vehicle No.', attrs: { style: 'width: 15%;' } }),
              el('th', {
                text: 'Amount (₹)',
                attrs: { style: 'width: 15%; text-align: right;' }
              })
            ])
          ]),
          el(
            'tbody',
            {},
            rows.length === 0
              ? [
                  el('tr', {}, [
                    el('td', {
                      text: 'No transportation rows entered yet.',
                      attrs: { colspan: '6', style: 'text-align:center; padding: 18px;' }
                    })
                  ])
                ]
              : rows.map((row, idx) =>
                  el('tr', {}, [
                    el('td', { text: String(idx + 1), attrs: { style: 'text-align: center;' } }),
                    el('td', { text: formatInvoiceDateDisplay(row.line_date) }),
                    el('td', { text: row.particulars || '' }),
                    el('td', { text: row.vehicle_type || '' }),
                    el('td', { text: row.vehicle_number || '' }),
                    el('td', {
                      text: formatPaiseNumber(row.amount_paise || 0),
                      attrs: { style: 'text-align: right;' }
                    })
                  ])
                )
          )
        ])
      ]),

      // Lower Split: Amount in Words (Left) | Totals (Right)
      el('section', { className: 'inv-summary-grid' }, [
        el('div', { className: 'inv-words-box' }, [
          el('div', { className: 'inv-box-label', text: 'Amount in Words:' }),
          el('div', { className: 'inv-words-text', text: amountInWords })
        ]),
        el('div', { className: 'inv-totals-box' }, [
          el('div', { className: 'inv-total-row' }, [
            el('span', { text: 'Previous Balance' }),
            el('span', { text: `₹ ${formatPaiseNumber(previousBalancePaise)}` })
          ]),
          el('div', { className: 'inv-total-row' }, [
            el('span', { text: 'Current Bill Amount' }),
            el('span', { text: `₹ ${formatPaiseNumber(currentBillAmountPaise)}` })
          ]),
          el('div', { className: 'inv-total-row inv-total-row--grand' }, [
            el('strong', { text: 'Total Amount' }),
            el('strong', { text: `₹ ${formatPaiseNumber(totalAmountPaise)}` })
          ])
        ])
      ]),

      // Bottom Split: Bank Details (Left) | From Nikhil Transports & Proprietor Signature (Right)
      el('footer', { className: 'inv-footer-grid' }, [
        el('div', { className: 'inv-bank-box' }, [
          el('div', { className: 'inv-box-label', text: 'Bank Details:' }),
          ...(bankLines.length > 0
            ? bankLines.map((line) => el('div', { className: 'inv-bank-line', text: line }))
            : [el('div', { className: 'inv-bank-line', text: '[Configure Bank Details in Settings]' })])
        ]),
        el('div', { className: 'inv-sign-box' }, [
          el('div', { className: 'inv-from-title', text: `From ${businessName}` }),
          el('div', { className: 'inv-stamp-slot' }, [
            includeProprietorStamp && stampUrl
              ? el('img', {
                  className: 'inv-stamp-img',
                  attrs: { src: stampUrl, alt: 'Proprietor Stamp and Signature' }
                })
              : null
          ]),
          el('div', { className: 'inv-proprietor-label', text: 'Proprietor' })
        ])
      ])
    ]
  );

  container.appendChild(sheet);
}
