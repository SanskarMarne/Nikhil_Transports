import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { DEFAULT_PROFILE_ID } from '../../repositories/businessProfileRepo.js';
import { ValidationError } from '../../utils/errors.js';
import { normalizeText } from '../../utils/sanitize.js';
import { requireNonEmptyString, validateMaxLength } from '../../utils/validators.js';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function composeLegacyBankSummary({ bank_name, account_holder_name, account_number, ifsc_code }) {
  const parts = [];
  if (bank_name) parts.push(`Bank: ${bank_name}`);
  if (account_holder_name) parts.push(`A/C Holder: ${account_holder_name}`);
  if (account_number) parts.push(`A/C No: ${account_number}`);
  if (ifsc_code) parts.push(`IFSC: ${ifsc_code}`);
  return parts.join(' | ');
}

function composeLegacyPaymentSummary({ gpay_upi_number, other_payment_details }) {
  const parts = [];
  if (gpay_upi_number) parts.push(`GPay/UPI: ${gpay_upi_number}`);
  if (other_payment_details) parts.push(other_payment_details);
  return parts.join(' | ');
}

export function createBusinessProfileService({ repos, assetService, getDb = () => getDatabase() }) {
  async function getProfile() {
    const existing = await repos.businessProfile.getProfile();
    if (existing) {
      return {
        id: DEFAULT_PROFILE_ID,
        business_name: existing.business_name || '',
        mobile_number: existing.mobile_number || '',
        contact_details: existing.contact_details || '',
        address: existing.address || '',
        gstin: existing.gstin || '',
        bank_name: existing.bank_name || '',
        account_holder_name: existing.account_holder_name || '',
        account_number: existing.account_number || '',
        ifsc_code: existing.ifsc_code || '',
        gpay_upi_number: existing.gpay_upi_number || '',
        other_payment_details: existing.other_payment_details || '',
        bank_details: existing.bank_details || '',
        payment_details: existing.payment_details || '',
        logo_asset_id: existing.logo_asset_id ?? null,
        proprietor_stamp_signature_asset_id: existing.proprietor_stamp_signature_asset_id ?? null,
        updated_at: existing.updated_at || null
      };
    }

    return {
      id: DEFAULT_PROFILE_ID,
      business_name: '',
      mobile_number: '',
      contact_details: '',
      address: '',
      gstin: '',
      bank_name: '',
      account_holder_name: '',
      account_number: '',
      ifsc_code: '',
      gpay_upi_number: '',
      other_payment_details: '',
      bank_details: '',
      payment_details: '',
      logo_asset_id: null,
      proprietor_stamp_signature_asset_id: null,
      updated_at: null
    };
  }

  function getProfileCompletionStatus(profile) {
    const checks = [
      { key: 'business_name', label: 'Business Name', done: Boolean(normalizeText(profile?.business_name)) },
      {
        key: 'contact',
        label: 'Mobile / Address',
        done: Boolean(normalizeText(profile?.mobile_number) && normalizeText(profile?.address))
      },
      {
        key: 'bank',
        label: 'Bank Details',
        done: Boolean(
          normalizeText(profile?.bank_name) &&
            normalizeText(profile?.account_number) &&
            normalizeText(profile?.ifsc_code)
        )
      },
      { key: 'logo', label: 'Company Logo', done: Boolean(profile?.logo_asset_id) },
      {
        key: 'stamp',
        label: 'Stamp & Signature',
        done: Boolean(profile?.proprietor_stamp_signature_asset_id)
      }
    ];
    const completedCount = checks.filter((c) => c.done).length;
    return {
      completedCount,
      totalCount: checks.length,
      isComplete: completedCount === checks.length,
      checks
    };
  }

  async function saveProfile(input) {
    const current = await getProfile();
    const businessName = validateMaxLength(
      requireNonEmptyString(input.business_name, 'Business Name'),
      120,
      'Business Name'
    );

    const mobileNumber = validateMaxLength(
      normalizeText(input.mobile_number),
      30,
      'Mobile Number'
    );
    if (mobileNumber && !/^[0-9+\-\s()]{7,20}$/.test(mobileNumber)) {
      throw new ValidationError('Mobile Number must be 7–20 valid phone characters.');
    }

    const contactDetails = validateMaxLength(
      normalizeText(input.contact_details),
      200,
      'Contact Details'
    );
    const address = validateMaxLength(normalizeText(input.address), 500, 'Business Address');

    const gstin = normalizeText(input.gstin).toUpperCase();
    if (gstin && !GSTIN_REGEX.test(gstin)) {
      throw new ValidationError(
        'GSTIN must follow the valid 15-character format (e.g. 27AAAAA0000A1Z5).'
      );
    }

    const bankName = validateMaxLength(normalizeText(input.bank_name), 120, 'Bank Name');
    const accountHolderName = validateMaxLength(
      normalizeText(input.account_holder_name),
      120,
      'Account Holder Name'
    );
    const accountNumber = validateMaxLength(
      normalizeText(input.account_number),
      40,
      'Account Number'
    );
    if (accountNumber && !/^[A-Za-z0-9\-\s]{4,34}$/.test(accountNumber)) {
      throw new ValidationError('Account Number must be 4–34 alphanumeric characters.');
    }

    const ifscCode = normalizeText(input.ifsc_code).toUpperCase();
    if (ifscCode && !IFSC_REGEX.test(ifscCode)) {
      throw new ValidationError('IFSC Code must be 11 characters (4 letters, 0, then 6 alphanumeric).');
    }

    const gpayUpiNumber = validateMaxLength(
      normalizeText(input.gpay_upi_number),
      100,
      'GPay / UPI Number'
    );
    const otherPaymentDetails = validateMaxLength(
      normalizeText(input.other_payment_details),
      250,
      'Other Payment Details'
    );

    const bankDetails = composeLegacyBankSummary({
      bank_name: bankName,
      account_holder_name: accountHolderName,
      account_number: accountNumber,
      ifsc_code: ifscCode
    });
    const paymentDetails = composeLegacyPaymentSummary({
      gpay_upi_number: gpayUpiNumber,
      other_payment_details: otherPaymentDetails
    });

    return repos.businessProfile.saveProfile({
      business_name: businessName,
      mobile_number: mobileNumber,
      contact_details: contactDetails,
      address,
      gstin,
      bank_name: bankName,
      account_holder_name: accountHolderName,
      account_number: accountNumber,
      ifsc_code: ifscCode,
      gpay_upi_number: gpayUpiNumber,
      other_payment_details: otherPaymentDetails,
      bank_details: bankDetails,
      payment_details: paymentDetails,
      logo_asset_id: current.logo_asset_id ?? null,
      proprietor_stamp_signature_asset_id: current.proprietor_stamp_signature_asset_id ?? null
    });
  }

  async function uploadLogo({ fileName, mimeType, bytes }) {
    const current = await getProfile();
    const savedAsset = await assetService.saveImageAsset({
      assetType: 'LOGO',
      fileName,
      mimeType,
      bytes,
      previousAssetId: current.logo_asset_id || null
    });

    await repos.businessProfile.saveProfile({
      ...current,
      logo_asset_id: savedAsset.id
    });

    return savedAsset;
  }

  async function removeLogo() {
    const current = await getProfile();
    if (!current.logo_asset_id) return null;
    const prevId = current.logo_asset_id;

    await repos.businessProfile.saveProfile({
      ...current,
      logo_asset_id: null
    });
    await assetService.removeImageAsset(prevId);
    return true;
  }

  async function uploadStampSignature({ fileName, mimeType, bytes }) {
    if (mimeType !== 'image/png') {
      throw new ValidationError(
        'Proprietor Stamp & Signature must be a single combined transparent PNG file.'
      );
    }
    const current = await getProfile();
    const savedAsset = await assetService.saveImageAsset({
      assetType: 'STAMP_SIGNATURE',
      fileName,
      mimeType,
      bytes,
      previousAssetId: current.proprietor_stamp_signature_asset_id || null
    });

    await repos.businessProfile.saveProfile({
      ...current,
      proprietor_stamp_signature_asset_id: savedAsset.id
    });

    return savedAsset;
  }

  async function removeStampSignature() {
    const current = await getProfile();
    if (!current.proprietor_stamp_signature_asset_id) return null;
    const prevId = current.proprietor_stamp_signature_asset_id;

    await repos.businessProfile.saveProfile({
      ...current,
      proprietor_stamp_signature_asset_id: null
    });
    await assetService.removeImageAsset(prevId);
    return true;
  }

  async function getOperationalSettings() {
    const db = await getDb();
    const hasInvoiceSeqStore = db.objectStoreNames.contains(STORES.INVOICE_SEQUENCES);
    const [invoiceSequence, printSettings, designSettings, deviceId, seqRecord] =
      await Promise.all([
        repos.settings.getSetting('invoice_sequence', {
          prefix: 'NT-',
          nextNumber: 1,
          padLength: 4
        }),
        repos.settings.getSetting('print_settings', {
          paperSize: 'A4',
          includeStampByDefault: true
        }),
        repos.settings.getSetting('bill_design_settings', {
          backgroundColor: '#FFFFFF'
        }),
        repos.settings.getSetting('device_id', ''),
        hasInvoiceSeqStore && repos.invoiceSequences
          ? repos.invoiceSequences.getDefaultSequence()
          : Promise.resolve(null)
      ]);

    const resolvedSeq = seqRecord
      ? {
          prefix: seqRecord.prefix,
          nextNumber: seqRecord.next_number,
          padLength: seqRecord.pad_length
        }
      : invoiceSequence;

    return {
      invoiceSequence: resolvedSeq,
      printSettings,
      designSettings,
      deviceId
    };
  }

  async function saveOperationalSettings({
    prefix,
    nextNumber,
    padLength,
    includeStampByDefault,
    backgroundColor
  }) {
    const cleanPrefix = validateMaxLength(normalizeText(prefix), 24, 'Invoice Prefix');
    const parsedNext = Number(nextNumber);
    const parsedPad = Number(padLength);

    if (!Number.isInteger(parsedNext) || parsedNext < 1) {
      throw new ValidationError('Next invoice number must be a positive whole number.');
    }
    if (!Number.isInteger(parsedPad) || parsedPad < 1 || parsedPad > 8) {
      throw new ValidationError('Number padding length must be between 1 and 8 digits.');
    }

    const cleanBg = /^#[0-9A-Fa-f]{6}$/.test(String(backgroundColor || '').trim())
      ? String(backgroundColor).trim().toUpperCase()
      : '#FFFFFF';

    const db = await getDb();
    const hasInvoiceSeqStore = db.objectStoreNames.contains(STORES.INVOICE_SEQUENCES);
    const txStores = hasInvoiceSeqStore
      ? [STORES.APP_SETTINGS, STORES.INVOICE_SEQUENCES, STORES.CHANGE_JOURNAL]
      : [STORES.APP_SETTINGS, STORES.CHANGE_JOURNAL];
    const tx = db.transaction(txStores, 'readwrite');
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      await repos.settings.setSetting(
        'invoice_sequence',
        { prefix: cleanPrefix, nextNumber: parsedNext, padLength: parsedPad },
        { tx }
      );
      await repos.settings.setSetting(
        'print_settings',
        { paperSize: 'A4', includeStampByDefault: Boolean(includeStampByDefault) },
        { tx }
      );
      if (backgroundColor !== undefined) {
        await repos.settings.setSetting(
          'bill_design_settings',
          { backgroundColor: cleanBg },
          { tx }
        );
      }

      if (hasInvoiceSeqStore && repos.invoiceSequences) {
        const existingSeq = await repos.invoiceSequences.getDefaultSequence({ tx });
        const deviceId =
          existingSeq?.device_id || (await repos.settings.getSetting('device_id', '', { tx }));
        await repos.invoiceSequences.upsert(
          {
            id: 'default',
            device_id: deviceId || '',
            prefix: cleanPrefix,
            next_number: parsedNext,
            pad_length: parsedPad,
            reset_policy: 'NEVER',
            last_issued_invoice_number: existingSeq?.last_issued_invoice_number ?? null,
            last_issued_at: existingSeq?.last_issued_at ?? null
          },
          { tx }
        );
      }

      await donePromise;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort.
      }
      throw err;
    }
  }

  return {
    getProfile,
    getProfileCompletionStatus,
    saveProfile,
    uploadLogo,
    removeLogo,
    uploadStampSignature,
    removeStampSignature,
    getOperationalSettings,
    saveOperationalSettings
  };
}
