import { formatDisplayDate, isValidDateString } from '../utils/dates.js';
import { formatPaiseNumber } from '../utils/money.js';
import { clearElement, el } from '../utils/sanitize.js';
import { paginateSupportingTrips } from '../services/billing/monthlyBillService.js';

function formatInvoiceDateDisplay(dateStr) {
    if (!dateStr) return '—';
    return isValidDateString(dateStr) ? formatDisplayDate(dateStr) : dateStr;
}

/**
 * Shared Nikhil Transports A4 black-and-white ruled invoice preview renderer.
 * Supports Local Bills (single A4 page) and Monthly Bills (Page 1 Main Invoice + Page 2+ Supporting Trip Pages).
 */
export function renderInvoicePreview(container, data) {
    clearElement(container);

    const {
        billType = 'LOCAL',
        profile = {},
        logoUrl = null,
        stampUrl = null,
        invoiceNumber = 'NT-0001',
        invoiceDate = '',
        receiverName = '',
        receiverCompanyCode = '',
        receiverAddress = '',
        receiverContact = '',
        receiverContactPerson = '',
        receiverGstin = '',
        periodStart = '',
        periodEnd = '',
        mainRowDate = '',
        mainRowParticulars = '',
        rows = [],
        supportingTrips = [],
        previousBalancePaise = 0,
        currentBillAmountPaise = 0,
        totalAmountPaise = 0,
        amountInWords = 'Rupees Zero Only',
        includeProprietorStamp = false,
        backgroundColor = '#FFFFFF'
    } = data;
    const {
        billType = 'LOCAL',
        profile = {},
        logoUrl = null,
        stampUrl = null,
        invoiceNumber = 'NT-0001',
        invoiceDate = '',
        receiverName = '',
        receiverCompanyCode = '',
        receiverAddress = '',
        receiverContact = '',
        receiverContactPerson = '',
        receiverGstin = '',
        periodStart = '',
        periodEnd = '',
        mainRowDate = '',
        mainRowParticulars = '',
        mainRowVehicleType = '',
        mainRowVehicleNumber = '',
        rows = [],
        supportingTrips = [],
        previousBalancePaise = 0,
        currentBillAmountPaise = 0,
        totalAmountPaise = 0,
        amountInWords = 'Rupees Zero Only',
        includeProprietorStamp = false,
        backgroundColor = '#FFFFFF'
    } = data;

    const isMonthly = billType === 'MONTHLY';
    const supportingPages = isMonthly ? paginateSupportingTrips(supportingTrips) : [];
    const totalPages = isMonthly ? 1 + supportingPages.length : 1;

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

    const page1Rows = isMonthly
        ? [
            {
                line_date: mainRowDate || periodEnd || invoiceDate,
                particulars:
                    mainRowParticulars ||
                    `Monthly Transportation Charges (${formatInvoiceDateDisplay(periodStart)} to ${formatInvoiceDateDisplay(periodEnd)} · ${supportingTrips.length} Trip${supportingTrips.length === 1 ? '' : 's'})`,
                vehicle_type: 'As per attached sheet',
                vehicle_number: `${supportingTrips.length} Trip(s)`,
                amount_paise: currentBillAmountPaise
            }
        ]
        : rows;
    const page1Rows = isMonthly
        ? [
            {
                line_date: mainRowDate || periodEnd || invoiceDate,
                particulars:
                    mainRowParticulars ||
                    `Monthly Transportation Charges (${formatInvoiceDateDisplay(periodStart)} to ${formatInvoiceDateDisplay(periodEnd)} · ${supportingTrips.length} Trip${supportingTrips.length === 1 ? '' : 's'})`,
                vehicle_type: mainRowVehicleType || 'As per attached sheet',
                vehicle_number: mainRowVehicleNumber || `${supportingTrips.length} Trip(s)`,
                amount_paise: currentBillAmountPaise
            }
        ]
        : rows;

    const periodText =
        isMonthly && periodStart && periodEnd
            ? `${formatInvoiceDateDisplay(periodStart)} – ${formatInvoiceDateDisplay(periodEnd)}`
            : '';

    const page1Sheet = el(
        'article',
        {
            className: 'invoice-a4-sheet',
            attrs: {
                style: `background-color: ${backgroundColor || '#FFFFFF'};`,
                'aria-label': `Invoice preview ${invoiceNumber} Page 1`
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
                    el('div', { className: 'inv-doc-label', text: isMonthly ? 'MONTHLY BILL' : 'BILL / INVOICE' }),
                    profile.gstin
                        ? el('div', { className: 'inv-gstin', text: `GSTIN: ${profile.gstin}` })
                        : null
                ])
            ]),

            // Upper Metadata Split: Receiver Details (Left) | Invoice Number, Date & Billing Period (Right)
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
                    ]),
                    periodText
                        ? el('div', { className: 'inv-kv-row' }, [
                            el('span', { className: 'inv-kv-key', text: 'Period :' }),
                            el('strong', { className: 'inv-kv-val', text: periodText })
                        ])
                        : null
                ])
            ]),

            // Center Transportation Table (One A4 page for Page 1)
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
                        page1Rows.length === 0
                            ? [
                                el('tr', {}, [
                                    el('td', {
                                        text: 'No transportation rows entered yet.',
                                        attrs: { colspan: '6', style: 'text-align:center; padding: 18px;' }
                                    })
                                ])
                            ]
                            : page1Rows.map((row, idx) =>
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
            ]),

            totalPages > 1
                ? el('div', { className: 'inv-page-footer' }, [
                    el('span', { text: `Invoice No.: ${invoiceNumber}` }),
                    el('span', { text: `Page 1 of ${totalPages}` })
                ])
                : null
        ].filter(Boolean)
    );

    container.appendChild(page1Sheet);

    // Page 2+ Supporting Trip-Detail Pages (for Monthly Bills)
    for (let pIdx = 0; pIdx < supportingPages.length; pIdx += 1) {
        const pageInfo = supportingPages[pIdx];
        const isLastSupportingPage = pIdx === supportingPages.length - 1;

        const supportingSheet = el(
            'article',
            {
                className: 'invoice-a4-sheet invoice-a4-supporting',
                attrs: {
                    style: `background-color: ${backgroundColor || '#FFFFFF'};`,
                    'aria-label': `Invoice ${invoiceNumber} Supporting Page ${pageInfo.pageNumber}`
                }
            },
            [
                el('header', { className: 'inv-supporting-header' }, [
                    el('div', {}, [
                        el('h3', {
                            className: 'inv-business-name',
                            text: `${businessName.toUpperCase()} — SUPPORTING TRIP DETAILS`,
                            attrs: { style: 'font-size: 14px;' }
                        }),
                        el('div', {
                            className: 'inv-subline',
                            text: `Customer: ${receiverCompanyCode ? `${receiverCompanyCode} | ` : ''}${receiverName || '—'}${periodText ? ` · Period: ${periodText}` : ''}`
                        })
                    ]),
                    el('div', { className: 'inv-header-right' }, [
                        el('div', { text: `Invoice No.: ${invoiceNumber}` }),
                        el('div', { text: `Page ${pageInfo.pageNumber} of ${pageInfo.totalPages}` })
                    ])
                ]),

                el('section', { className: 'inv-supporting-table-wrap' }, [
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
                            pageInfo.rows.map((row) =>
                                el('tr', {}, [
                                    el('td', {
                                        text: String(row.serial_number),
                                        attrs: { style: 'text-align: center;' }
                                    }),
                                    el('td', {
                                        text: formatInvoiceDateDisplay(
                                            row.trip_entry_date_snapshot || row.entry_date || row.trip_date || row.line_date
                                        )
                                    }),
                                    el('td', { text: row.particulars || row.particulars_snapshot || '—' }),
                                    el('td', {
                                        text: row.vehicle_type_snapshot || row.vehicle_type || ''
                                    }),
                                    el('td', {
                                        text: row.vehicle_number_snapshot || row.vehicle_number || ''
                                    }),
                                    el('td', {
                                        text: formatPaiseNumber(
                                            row.charges_paise ?? row.charges_paise_snapshot ?? row.amount_paise ?? 0
                                        ),
                                        attrs: { style: 'text-align: right;' }
                                    })
                                ])
                            )
                        )
                    ])
                ]),

                isLastSupportingPage
                    ? el('div', { className: 'inv-supporting-summary' }, [
                        el('span', {
                            text: `Total Supporting Trips: ${supportingTrips.length} (Details only — included on Page 1)`
                        }),
                        el('strong', {
                            text: `Total Charges: ₹ ${formatPaiseNumber(currentBillAmountPaise)}`
                        })
                    ])
                    : null,

                el('div', { className: 'inv-page-footer' }, [
                    el('span', { text: `Invoice No.: ${invoiceNumber}` }),
                    el('span', { text: `Page ${pageInfo.pageNumber} of ${pageInfo.totalPages}` })
                ])
            ].filter(Boolean)
        );

        container.appendChild(supportingSheet);
    }
}

