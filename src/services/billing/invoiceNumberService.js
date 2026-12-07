import { STORES } from '../../database/schema.js';
import { getDatabase } from '../../database/db.js';
import { DEFAULT_SEQUENCE_ID } from '../../repositories/invoiceSequenceRepo.js';
import { ValidationError } from '../../utils/errors.js';
import { nowIsoString } from '../../utils/dates.js';
import { normalizeText } from '../../utils/sanitize.js';
import { validateMaxLength } from '../../utils/validators.js';

export function formatInvoiceNumber(prefix, sequenceNumber, padLength = 4) {
  const cleanPrefix = String(prefix ?? '');
  const numStr = String(sequenceNumber).padStart(padLength, '0');
  return `${cleanPrefix}${numStr}`;
}

export function createInvoiceNumberService({ repos, getDb = () => getDatabase() }) {
  async function getSequenceConfig({ tx = null } = {}) {
    const seq = await repos.invoiceSequences.getDefaultSequence({ tx });
    if (seq) return seq;

    const legacy = await repos.settings.getSetting(
      'invoice_sequence',
      { prefix: 'NT-', nextNumber: 1, padLength: 4 },
      { tx }
    );
    const deviceId = await repos.settings.getSetting('device_id', '', { tx });
    return {
      id: DEFAULT_SEQUENCE_ID,
      device_id: deviceId || '',
      prefix: legacy.prefix ?? 'NT-',
      next_number: legacy.nextNumber ?? 1,
      pad_length: legacy.padLength ?? 4,
      reset_policy: 'NEVER',
      last_issued_invoice_number: null,
      last_issued_at: null
    };
  }

  /**
   * Preview the next available unique invoice number without incrementing the sequence.
   */
  async function previewNextInvoiceNumber({ tx = null } = {}) {
    const config = await getSequenceConfig({ tx });
    let candidate = config.next_number;

    // Skip over any already-used invoice numbers (including soft-deleted bills) to guarantee uniqueness.
    while (true) {
      const formatted = formatInvoiceNumber(config.prefix, candidate, config.pad_length);
      const existing = await repos.bills.findByInvoiceNumber(formatted, {
        includeDeleted: true,
        tx
      });
      if (!existing) {
        return formatted;
      }
      candidate += 1;
    }
  }

  /**
   * Atomically allocate and persist the next unique continuous invoice number.
   * Never resets across calendar years; prevents duplicates even if sequence was manually lowered.
   */
  async function allocateNextInvoiceNumber({ tx: externalTx = null } = {}) {
    const run = async (tx) => {
      let config = await repos.invoiceSequences.getDefaultSequence({ tx });
      if (!config) {
        const legacy = await repos.settings.getSetting(
          'invoice_sequence',
          { prefix: 'NT-', nextNumber: 1, padLength: 4 },
          { tx }
        );
        const deviceId = await repos.settings.getSetting('device_id', '', { tx });
        config = await repos.invoiceSequences.create(
          {
            id: DEFAULT_SEQUENCE_ID,
            device_id: deviceId || '',
            prefix: legacy.prefix ?? 'NT-',
            next_number: legacy.nextNumber ?? 1,
            pad_length: legacy.padLength ?? 4,
            reset_policy: 'NEVER',
            last_issued_invoice_number: null,
            last_issued_at: null
          },
          { tx }
        );
      }

      let candidateNum = config.next_number;
      let invoiceNumber = '';
      while (true) {
        invoiceNumber = formatInvoiceNumber(config.prefix, candidateNum, config.pad_length);
        const collision = await repos.bills.findByInvoiceNumber(invoiceNumber, {
          includeDeleted: true,
          tx
        });
        if (!collision) break;
        candidateNum += 1;
      }

      const nextNumAfter = candidateNum + 1;
      const issuedAt = nowIsoString();

      const updatedSeq = await repos.invoiceSequences.update(
        DEFAULT_SEQUENCE_ID,
        {
          next_number: nextNumAfter,
          last_issued_invoice_number: invoiceNumber,
          last_issued_at: issuedAt
        },
        { tx }
      );

      await repos.settings.setSetting(
        'invoice_sequence',
        {
          prefix: updatedSeq.prefix,
          nextNumber: updatedSeq.next_number,
          padLength: updatedSeq.pad_length
        },
        { tx }
      );

      return {
        invoiceNumber,
        sequenceNumber: candidateNum,
        sequenceState: updatedSeq
      };
    };

    if (externalTx) {
      return run(externalTx);
    }

    const db = await getDb();
    const tx = db.transaction(
      [STORES.INVOICE_SEQUENCES, STORES.APP_SETTINGS, STORES.BILLS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      const result = await run(tx);
      await donePromise;
      return result;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  async function updateSequenceConfig({ prefix, nextNumber, padLength }, { tx: externalTx = null } = {}) {
    const cleanPrefix = validateMaxLength(normalizeText(prefix), 24, 'Invoice Prefix');
    const parsedNext = Number(nextNumber);
    const parsedPad = Number(padLength);

    if (!Number.isInteger(parsedNext) || parsedNext < 1) {
      throw new ValidationError('Next invoice number must be a positive whole number.');
    }
    if (!Number.isInteger(parsedPad) || parsedPad < 1 || parsedPad > 8) {
      throw new ValidationError('Number padding length must be between 1 and 8 digits.');
    }

    const run = async (tx) => {
      const existing = await repos.invoiceSequences.getDefaultSequence({ tx });
      const deviceId =
        existing?.device_id || (await repos.settings.getSetting('device_id', '', { tx }));

      if (existing) {
        await repos.invoiceSequences.update(
          DEFAULT_SEQUENCE_ID,
          {
            prefix: cleanPrefix,
            next_number: parsedNext,
            pad_length: parsedPad,
            reset_policy: 'NEVER'
          },
          { tx }
        );
      } else {
        await repos.invoiceSequences.create(
          {
            id: DEFAULT_SEQUENCE_ID,
            device_id: deviceId || '',
            prefix: cleanPrefix,
            next_number: parsedNext,
            pad_length: parsedPad,
            reset_policy: 'NEVER',
            last_issued_invoice_number: null,
            last_issued_at: null
          },
          { tx }
        );
      }

      await repos.settings.setSetting(
        'invoice_sequence',
        { prefix: cleanPrefix, nextNumber: parsedNext, padLength: parsedPad },
        { tx }
      );
    };

    if (externalTx) {
      return run(externalTx);
    }

    const db = await getDb();
    const tx = db.transaction(
      [STORES.INVOICE_SEQUENCES, STORES.APP_SETTINGS, STORES.CHANGE_JOURNAL],
      'readwrite'
    );
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      await run(tx);
      await donePromise;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }
  }

  return {
    getSequenceConfig,
    previewNextInvoiceNumber,
    allocateNextInvoiceNumber,
    updateSequenceConfig
  };
}
