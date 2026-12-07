import { nowIsoString } from '../../utils/dates.js';

/**
 * Capture an immutable snapshot of business profile, assets, receiver/company,
 * invoice design settings, amounts, and transportation items so Master Data or Trip edits
 * never silently alter previously issued bills.
 */
export async function buildBillSnapshot({
  repos,
  profile,
  billType,
  invoiceNumber,
  invoiceDate,
  receiver,
  company = null,
  design = {},
  totals,
  items = [],
  billingPeriod = null,
  mainRow = null,
  tx = null
}) {
  const [logoMeta, stampMeta] = await Promise.all([
    profile?.logo_asset_id ? repos.assets.getById(profile.logo_asset_id, { tx }) : null,
    profile?.proprietor_stamp_signature_asset_id
      ? repos.assets.getById(profile.proprietor_stamp_signature_asset_id, { tx })
      : null
  ]);

  return {
    snapshot_version: 1,
    captured_at: nowIsoString(),
    bill_type: billType,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    business_profile: {
      business_name: profile?.business_name || '',
      mobile_number: profile?.mobile_number || '',
      contact_details: profile?.contact_details || '',
      address: profile?.address || '',
      gstin: profile?.gstin || '',
      bank_name: profile?.bank_name || '',
      account_holder_name: profile?.account_holder_name || '',
      account_number: profile?.account_number || '',
      ifsc_code: profile?.ifsc_code || '',
      gpay_upi_number: profile?.gpay_upi_number || '',
      other_payment_details: profile?.other_payment_details || '',
      bank_details: profile?.bank_details || '',
      payment_details: profile?.payment_details || '',
      logo_asset_id: profile?.logo_asset_id || null,
      logo_checksum_sha256: logoMeta?.checksum_sha256 || null,
      proprietor_stamp_signature_asset_id: profile?.proprietor_stamp_signature_asset_id || null,
      proprietor_stamp_checksum_sha256: stampMeta?.checksum_sha256 || null
    },
    receiver: {
      name: receiver?.name || company?.name || '',
      address: receiver?.address ?? company?.address ?? '',
      contact: receiver?.contact ?? company?.mobile ?? '',
      contact_person: receiver?.contact_person ?? company?.contact_person ?? '',
      gstin: receiver?.gstin ?? company?.gstin ?? '',
      company_id: company?.id || null,
      company_code: company?.company_code || null,
      company_type: company?.company_type || null
    },
    design: {
      background_color: design.backgroundColor || '#FFFFFF',
      include_proprietor_stamp: Boolean(design.includeProprietorStamp)
    },
    totals: {
      previous_balance_paise: totals.previous_balance_paise,
      current_bill_amount_paise: totals.current_bill_amount_paise,
      total_amount_paise: totals.total_amount_paise,
      amount_in_words_snapshot: totals.amount_in_words_snapshot
    },
    billing_period: billingPeriod ? structuredClone(billingPeriod) : null,
    main_row: mainRow ? structuredClone(mainRow) : null,
    items: structuredClone(items)
  };
}
