import { getDatabase } from '../../database/db.js';
import { DB_VERSION, STORES } from '../../database/schema.js';
import {
  compareDateStrings,
  getLocalEndOfDayMs,
  getTodayLocalDateString,
  nowIsoString
} from '../../utils/dates.js';
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { generateUUID } from '../../utils/uuid.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../pdf/pdfFontLoader.js';
import {
  BACKUP_PASSWORD_SETTING_KEY,
  computeTextSha256Hex,
  createPasswordVerifier,
  verifyPasswordAgainstVerifier
} from './backupPasswordService.js';
import {
  BACKUP_TYPES,
  buildBackupFilename,
  computeDueBackupRuns,
  getNextScheduledBackupInfo
} from './backupScheduleService.js';

export const BACKUP_FORMAT_ID = 'nikhil-transports-backup';
export const BACKUP_FORMAT_VERSION = 1;
const BACKUP_ANCHOR_DATE_KEY = 'backup_anchor_date';

const MASTER_STORES = [
  STORES.BUSINESS_PROFILE,
  STORES.COMPANIES,
  STORES.VEHICLES,
  STORES.BILL_FOLDERS,
  STORES.INVOICE_SEQUENCES
];

const BUSINESS_DATA_STORES = [
  STORES.BUSINESS_PROFILE,
  STORES.COMPANIES,
  STORES.VEHICLES,
  STORES.DAILY_TRIP_FILES,
  STORES.TRIPS,
  STORES.TRIP_PAYMENTS,
  STORES.BILL_FOLDERS,
  STORES.BILLS,
  STORES.BILL_LINE_ITEMS,
  STORES.BILL_TRIP_LINKS,
  STORES.MONTHLY_BILL_TRIP_SNAPSHOTS,
  STORES.INVOICE_SEQUENCES,
  STORES.ASSETS,
  STORES.ASSET_BLOBS,
  STORES.APP_SETTINGS,
  STORES.CHANGE_JOURNAL
];

async function serializeStoreRecordAsync(storeName, record) {
  if (storeName === STORES.ASSET_BLOBS && record?.data) {
    let bytes = null;
    if (record.data instanceof Uint8Array) {
      bytes = record.data;
    } else if (ArrayBuffer.isView(record.data)) {
      bytes = new Uint8Array(record.data.buffer, record.data.byteOffset, record.data.byteLength);
    } else if (record.data instanceof ArrayBuffer) {
      bytes = new Uint8Array(record.data);
    } else if (
      typeof Blob !== 'undefined' &&
      record.data instanceof Blob &&
      typeof record.data.arrayBuffer === 'function'
    ) {
      bytes = new Uint8Array(await record.data.arrayBuffer());
    }
    if (bytes) {
      return {
        ...record,
        data: {
          __binary_b64: uint8ArrayToBase64(bytes)
        }
      };
    }
  }
  return structuredClone(record);
}

function serializeStoreRecord(storeName, record) {
  if (storeName === STORES.ASSET_BLOBS && record?.data) {
    let bytes = null;
    if (record.data instanceof Uint8Array) {
      bytes = record.data;
    } else if (ArrayBuffer.isView(record.data)) {
      bytes = new Uint8Array(record.data.buffer, record.data.byteOffset, record.data.byteLength);
    } else if (record.data instanceof ArrayBuffer) {
      bytes = new Uint8Array(record.data);
    }
    if (bytes) {
      return {
        ...record,
        data: {
          __binary_b64: uint8ArrayToBase64(bytes)
        }
      };
    }
  }
  return structuredClone(record);
}

function deserializeStoreRecord(storeName, record) {
  if (storeName === STORES.ASSET_BLOBS && record?.data && typeof record.data.__binary_b64 === 'string') {
    return {
      ...record,
      data: base64ToUint8Array(record.data.__binary_b64)
    };
  }
  return structuredClone(record);
}

function isDateInScope(dateStr, scopeStart, scopeEnd) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  try {
    if (scopeStart && compareDateStrings(dateStr, scopeStart) < 0) return false;
    if (scopeEnd && compareDateStrings(dateStr, scopeEnd) > 0) return false;
    return true;
  } catch {
    return false;
  }
}

function buildCanonicalChecksumTarget(pkg) {
  return JSON.stringify({
    format: pkg.format,
    backup_format_version: pkg.backup_format_version,
    backup_id: pkg.backup_id,
    backup_type: pkg.backup_type,
    trigger: pkg.trigger,
    schema_version: pkg.schema_version,
    device_id: pkg.device_id,
    scheduled_backup_date: pkg.scheduled_backup_date,
    generated_at: pkg.generated_at,
    scope_start: pkg.scope_start,
    scope_end: pkg.scope_end,
    parent_backup_ids: pkg.parent_backup_ids,
    sequence_from: pkg.sequence_from,
    sequence_to: pkg.sequence_to,
    password_protected: pkg.password_protected,
    password_verifier: pkg.password_verifier,
    stores: pkg.stores
  });
}

export function createBackupService({ repos, getDb = () => getDatabase() }) {
  let activeScheduleCheck = null;

  async function getPasswordConfig() {
    return repos.settings.getSetting(BACKUP_PASSWORD_SETTING_KEY, null);
  }

  async function getPasswordStatus() {
    const cfg = await getPasswordConfig();
    return {
      enabled: Boolean(cfg?.hash_b64 && cfg?.salt_b64),
      algorithm: cfg?.algorithm || null,
      updatedAt: cfg?.updated_at || null
    };
  }

  async function setBackupPassword(newPassword, currentPassword = '') {
    const existing = await getPasswordConfig();
    if (existing?.hash_b64) {
      const valid = await verifyPasswordAgainstVerifier(currentPassword, existing);
      if (!valid) {
        throw new ValidationError('Current backup password is incorrect.');
      }
    }
    const verifier = await createPasswordVerifier(newPassword);
    await repos.settings.setSetting(BACKUP_PASSWORD_SETTING_KEY, verifier);
    return { enabled: true, updatedAt: verifier.updated_at };
  }

  async function removeBackupPassword(currentPassword) {
    const existing = await getPasswordConfig();
    if (!existing?.hash_b64) {
      return { enabled: false };
    }
    const valid = await verifyPasswordAgainstVerifier(currentPassword, existing);
    if (!valid) {
      throw new ValidationError('Current backup password is incorrect.');
    }
    await repos.settings.setSetting(BACKUP_PASSWORD_SETTING_KEY, null);
    return { enabled: false };
  }

  async function ensureAnchorDate(todayDate) {
    const existing = await repos.settings.getSetting(BACKUP_ANCHOR_DATE_KEY, null);
    if (existing) return existing;

    // Derive earliest anchor from existing records if upgrading an older database, else today.
    const [bills, tripFiles, history] = await Promise.all([
      repos.bills.getAll({ includeDeleted: true }),
      repos.dailyTripFiles.getAll({ includeDeleted: true }),
      repos.backupHistory.listChronological()
    ]);
    const candidates = [];
    for (const b of bills) {
      if (b.invoice_date) candidates.push(b.invoice_date);
    }
    for (const f of tripFiles) {
      if (f.entry_date) candidates.push(f.entry_date);
    }
    for (const h of history) {
      if (h.scheduled_backup_date && h.trigger !== 'MANUAL') {
        candidates.push(h.scheduled_backup_date);
      }
    }
    candidates.sort();
    const earliest =
      candidates.length > 0 && compareDateStrings(candidates[0], todayDate) < 0
        ? candidates[0]
        : todayDate;
    await repos.settings.setSetting(BACKUP_ANCHOR_DATE_KEY, earliest);
    return earliest;
  }

  async function readStoreRecordsForFullScope(db, { scopeStart = null, scopeEnd = null, isFullUnfiltered = false }) {
    const stores = {};
    const tx = db.transaction(BUSINESS_DATA_STORES, 'readonly');

    const rawByStore = {};
    for (const storeName of BUSINESS_DATA_STORES) {
      rawByStore[storeName] = await tx.objectStore(storeName).getAll();
    }
    await tx.done;

    if (isFullUnfiltered) {
      for (const storeName of BUSINESS_DATA_STORES) {
        let rows = rawByStore[storeName];
        if (storeName === STORES.APP_SETTINGS) {
          rows = rows.filter((r) => r.key !== BACKUP_PASSWORD_SETTING_KEY);
        }
        stores[storeName] =
          storeName === STORES.ASSET_BLOBS
            ? await Promise.all(rows.map((r) => serializeStoreRecordAsync(storeName, r)))
            : rows.map((r) => serializeStoreRecord(storeName, r));
      }
      const maxSeq = rawByStore[STORES.CHANGE_JOURNAL].reduce(
        (max, j) => Math.max(max, j.sequence || 0),
        0
      );
      return { stores, sequenceFrom: 0, sequenceTo: maxSeq };
    }

    // Scoped full backup (January previous year + Jan, or Mar/Jun/Sep YTD)
    for (const storeName of MASTER_STORES) {
      stores[storeName] = rawByStore[storeName].map((r) => serializeStoreRecord(storeName, r));
    }

    stores[STORES.APP_SETTINGS] = rawByStore[STORES.APP_SETTINGS]
      .filter((r) => r.key !== BACKUP_PASSWORD_SETTING_KEY)
      .map((r) => serializeStoreRecord(STORES.APP_SETTINGS, r));

    const includedFiles = rawByStore[STORES.DAILY_TRIP_FILES].filter((f) =>
      isDateInScope(f.entry_date, scopeStart, scopeEnd)
    );
    const includedTrips = rawByStore[STORES.TRIPS].filter((t) =>
      isDateInScope(t.entry_date, scopeStart, scopeEnd)
    );
    const tripIds = new Set(includedTrips.map((t) => t.id));
    const includedPayments = rawByStore[STORES.TRIP_PAYMENTS].filter(
      (p) => tripIds.has(p.trip_id) || isDateInScope(p.payment_date, scopeStart, scopeEnd)
    );

    const includedBills = rawByStore[STORES.BILLS].filter((b) =>
      isDateInScope(b.invoice_date, scopeStart, scopeEnd)
    );
    const billIds = new Set(includedBills.map((b) => b.id));
    const includedLineItems = rawByStore[STORES.BILL_LINE_ITEMS].filter((li) =>
      billIds.has(li.bill_id)
    );
    const includedTripLinks = rawByStore[STORES.BILL_TRIP_LINKS].filter((tl) =>
      billIds.has(tl.bill_id)
    );
    const includedMonthlySnap = rawByStore[STORES.MONTHLY_BILL_TRIP_SNAPSHOTS].filter((ms) =>
      billIds.has(ms.bill_id)
    );

    const referencedAssetIds = new Set();
    for (const prof of rawByStore[STORES.BUSINESS_PROFILE]) {
      if (prof.logo_asset_id) referencedAssetIds.add(prof.logo_asset_id);
      if (prof.proprietor_stamp_signature_asset_id) {
        referencedAssetIds.add(prof.proprietor_stamp_signature_asset_id);
      }
    }
    for (const bill of includedBills) {
      const snaps = [bill.issued_snapshot_json, bill.active_snapshot_json];
      for (const s of snaps) {
        if (s?.business_profile?.logo_asset_id) referencedAssetIds.add(s.business_profile.logo_asset_id);
        if (s?.business_profile?.proprietor_stamp_signature_asset_id) {
          referencedAssetIds.add(s.business_profile.proprietor_stamp_signature_asset_id);
        }
      }
    }

    const includedAssets = rawByStore[STORES.ASSETS].filter((a) => referencedAssetIds.has(a.id));
    const includedBlobs = rawByStore[STORES.ASSET_BLOBS].filter((b) =>
      referencedAssetIds.has(b.asset_id)
    );

    const cutoffEndMs = scopeEnd ? getLocalEndOfDayMs(scopeEnd) : null;
    const journalInScope = rawByStore[STORES.CHANGE_JOURNAL].filter((j) => {
      if (!cutoffEndMs) return true;
      const changedMs = Number.isFinite(j.changed_at_ms)
        ? j.changed_at_ms
        : Date.parse(j.changed_at || '');
      return Number.isFinite(changedMs) ? changedMs <= cutoffEndMs : true;
    });
    const maxSeq = journalInScope.reduce((max, j) => Math.max(max, j.sequence || 0), 0);

    stores[STORES.DAILY_TRIP_FILES] = includedFiles.map((r) =>
      serializeStoreRecord(STORES.DAILY_TRIP_FILES, r)
    );
    stores[STORES.TRIPS] = includedTrips.map((r) => serializeStoreRecord(STORES.TRIPS, r));
    stores[STORES.TRIP_PAYMENTS] = includedPayments.map((r) =>
      serializeStoreRecord(STORES.TRIP_PAYMENTS, r)
    );
    stores[STORES.BILLS] = includedBills.map((r) => serializeStoreRecord(STORES.BILLS, r));
    stores[STORES.BILL_LINE_ITEMS] = includedLineItems.map((r) =>
      serializeStoreRecord(STORES.BILL_LINE_ITEMS, r)
    );
    stores[STORES.BILL_TRIP_LINKS] = includedTripLinks.map((r) =>
      serializeStoreRecord(STORES.BILL_TRIP_LINKS, r)
    );
    stores[STORES.MONTHLY_BILL_TRIP_SNAPSHOTS] = includedMonthlySnap.map((r) =>
      serializeStoreRecord(STORES.MONTHLY_BILL_TRIP_SNAPSHOTS, r)
    );
    stores[STORES.ASSETS] = includedAssets.map((r) => serializeStoreRecord(STORES.ASSETS, r));
    stores[STORES.ASSET_BLOBS] = await Promise.all(
      includedBlobs.map((r) => serializeStoreRecordAsync(STORES.ASSET_BLOBS, r))
    );
    stores[STORES.CHANGE_JOURNAL] = journalInScope.map((r) =>
      serializeStoreRecord(STORES.CHANGE_JOURNAL, r)
    );

    if (isFullUnfiltered) {
      // Nothing else to adjust
    }

    return { stores, sequenceFrom: 0, sequenceTo: maxSeq };
  }

  async function readStoreRecordsForIncremental(db, lastSequence) {
    const stores = {};
    for (const storeName of BUSINESS_DATA_STORES) {
      stores[storeName] = [];
    }

    const latestSeq = await repos.changeJournal.getLatestSequence();
    const fromSeq = lastSequence + 1;
    const entries =
      latestSeq >= fromSeq
        ? await repos.changeJournal.getEntriesInSequenceRange(fromSeq, latestSeq)
        : [];

    const idsByStore = new Map();
    for (const entry of entries) {
      if (!BUSINESS_DATA_STORES.includes(entry.entity_type)) continue;
      if (!idsByStore.has(entry.entity_type)) {
        idsByStore.set(entry.entity_type, new Set());
      }
      idsByStore.get(entry.entity_type).add(entry.entity_id);
    }

    const pendingBlobs = [];
    const tx = db.transaction(BUSINESS_DATA_STORES, 'readonly');
    for (const [storeName, idSet] of idsByStore.entries()) {
      const store = tx.objectStore(storeName);
      for (const id of idSet) {
        if (storeName === STORES.APP_SETTINGS && id === BACKUP_PASSWORD_SETTING_KEY) {
          continue;
        }
        const rec = await store.get(id);
        if (rec) {
          stores[storeName].push(serializeStoreRecord(storeName, rec));
          if (storeName === STORES.ASSETS) {
            const blobRec = await tx.objectStore(STORES.ASSET_BLOBS).get(id);
            if (blobRec) {
              pendingBlobs.push(blobRec);
            }
          }
        }
      }
    }
    await tx.done;

    if (pendingBlobs.length > 0) {
      stores[STORES.ASSET_BLOBS] = await Promise.all(
        pendingBlobs.map((b) => serializeStoreRecordAsync(STORES.ASSET_BLOBS, b))
      );
    }

    stores[STORES.CHANGE_JOURNAL] = entries.map((r) =>
      serializeStoreRecord(STORES.CHANGE_JOURNAL, r)
    );

    return {
      stores,
      sequenceFrom: entries.length > 0 ? entries[0].sequence : latestSeq,
      sequenceTo: entries.length > 0 ? entries[entries.length - 1].sequence : latestSeq
    };
  }

  async function buildAndPersistBackup({
    backupType,
    trigger,
    scheduledDate,
    scopeStart = null,
    scopeEnd = null
  }) {
    const db = await getDb();
    const [deviceId, passwordConfig, existingHistory] = await Promise.all([
      repos.settings.getSetting('device_id', generateUUID()),
      getPasswordConfig(),
      repos.backupHistory.listChronological()
    ]);

    const completedAutoHistory = existingHistory.filter(
      (h) =>
        h.status === 'COMPLETED' &&
        (h.trigger === 'AUTO_SCHEDULED' || h.trigger === 'AUTO_MISSED')
    );
    const lastAutoCompleted = completedAutoHistory[completedAutoHistory.length - 1] || null;
    const isIncremental = backupType === BACKUP_TYPES.INCREMENTAL;
    const isFullUnfiltered =
      backupType === BACKUP_TYPES.MANUAL_FULL || backupType === BACKUP_TYPES.PRE_RESTORE_SAFETY;

    // Incremental delta chains exclusively off previous scheduled/missed backups so manual backups never break the automatic chain.
    const extracted = isIncremental
      ? await readStoreRecordsForIncremental(db, lastAutoCompleted?.sequence_to || 0)
      : await readStoreRecordsForFullScope(db, {
          scopeStart,
          scopeEnd,
          isFullUnfiltered
        });

    const backupId = generateUUID();
    const generatedAt = nowIsoString();
    const filename = buildBackupFilename(backupType, scheduledDate);
    const parentBackupIds =
      isIncremental && lastAutoCompleted
        ? [lastAutoCompleted.backup_id || lastAutoCompleted.id]
        : [];

    const pkg = {
      format: BACKUP_FORMAT_ID,
      backup_format_version: BACKUP_FORMAT_VERSION,
      backup_id: backupId,
      backup_type: backupType,
      trigger,
      schema_version: DB_VERSION,
      device_id: deviceId,
      scheduled_backup_date: scheduledDate,
      generated_at: generatedAt,
      scope_start: scopeStart,
      scope_end: scopeEnd,
      parent_backup_ids: parentBackupIds,
      sequence_from: extracted.sequenceFrom,
      sequence_to: extracted.sequenceTo,
      password_protected: Boolean(passwordConfig?.hash_b64),
      password_verifier: passwordConfig?.hash_b64 ? structuredClone(passwordConfig) : null,
      stores: extracted.stores
    };

    const payloadChecksum = await computeTextSha256Hex(buildCanonicalChecksumTarget(pkg));
    pkg.payload_checksum_sha256 = payloadChecksum;

    const jsonText = JSON.stringify(pkg, null, 2);
    const bytes = new TextEncoder().encode(jsonText);
    const blob = new Blob([bytes], { type: 'application/json' });

    const recordCounts = {};
    let totalRecords = 0;
    for (const [sName, rows] of Object.entries(extracted.stores)) {
      recordCounts[sName] = rows.length;
      totalRecords += rows.length;
    }

    const historyEntry = await repos.backupHistory.create({
      id: backupId,
      backup_id: backupId,
      backup_type: backupType,
      trigger,
      filename,
      scheduled_backup_date: scheduledDate,
      generated_at: generatedAt,
      scope_start: scopeStart,
      scope_end: scopeEnd,
      parent_backup_ids: parentBackupIds,
      sequence_from: extracted.sequenceFrom,
      sequence_to: extracted.sequenceTo,
      record_counts: recordCounts,
      total_records: totalRecords,
      size_bytes: bytes.byteLength,
      checksum_sha256: payloadChecksum,
      password_protected: pkg.password_protected,
      manual_upload_confirmed_at: null,
      status: 'COMPLETED'
    });

    await repos.backupHistory.saveArchiveBlob(backupId, bytes);

    return {
      historyEntry,
      package: pkg,
      bytes,
      blob,
      filename
    };
  }

  /**
   * Automatically execute due scheduled (last day of month) or missed monthly backups
   * without duplicating existing scheduled dates or interfering with UI interactions.
   */
  async function checkAndRunScheduledBackups({ todayDate = getTodayLocalDateString() } = {}) {
    if (activeScheduleCheck) {
      return activeScheduleCheck;
    }

    activeScheduleCheck = (async () => {
      try {
        const anchorDate = await ensureAnchorDate(todayDate);
        const history = await repos.backupHistory.listChronological();
        const completedAutoDates = history
          .filter(
            (h) =>
              h.status === 'COMPLETED' &&
              (h.trigger === 'AUTO_SCHEDULED' || h.trigger === 'AUTO_MISSED')
          )
          .map((h) => h.scheduled_backup_date);

        const dueRuns = computeDueBackupRuns({
          todayDate,
          anchorDate,
          completedScheduledDates: completedAutoDates
        });

        const createdBackups = [];
        for (const run of dueRuns) {
          // Re-check right before creating to strictly prevent duplicates
          const currentHistory = await repos.backupHistory.listChronological();
          const alreadyDone = currentHistory.some(
            (h) =>
              h.status === 'COMPLETED' &&
              (h.trigger === 'AUTO_SCHEDULED' || h.trigger === 'AUTO_MISSED') &&
              h.scheduled_backup_date === run.scheduledDate
          );
          if (alreadyDone) continue;

          const created = await buildAndPersistBackup({
            backupType: run.backupType,
            trigger: run.trigger,
            scheduledDate: run.scheduledDate,
            scopeStart: run.scopeStart,
            scopeEnd: run.scopeEnd
          });
          createdBackups.push(created.historyEntry);
        }

        return {
          ran: createdBackups.length > 0,
          createdCount: createdBackups.length,
          createdBackups
        };
      } finally {
        activeScheduleCheck = null;
      }
    })();

    return activeScheduleCheck;
  }

  async function createManualBackup({ password = '', todayDate = getTodayLocalDateString() } = {}) {
    const pwConfig = await getPasswordConfig();
    if (pwConfig?.hash_b64) {
      const ok = await verifyPasswordAgainstVerifier(password, pwConfig);
      if (!ok) {
        throw new ValidationError('Valid backup password is required for protected backup operations.');
      }
    }

    return buildAndPersistBackup({
      backupType: BACKUP_TYPES.MANUAL_FULL,
      trigger: 'MANUAL',
      scheduledDate: todayDate,
      scopeStart: null,
      scopeEnd: todayDate
    });
  }

  async function downloadArchivedBackup(backupId, { password = '' } = {}) {
    const entry = await repos.backupHistory.getById(backupId);
    if (!entry) throw new NotFoundError('Backup history record not found.');

    const pwConfig = await getPasswordConfig();
    if (entry.password_protected && pwConfig?.hash_b64) {
      const ok = await verifyPasswordAgainstVerifier(password, pwConfig);
      if (!ok) {
        throw new ValidationError('Valid backup password is required to download this protected backup.');
      }
    }

    const archiveRec = await repos.backupHistory.getArchiveBlob(backupId);
    if (!archiveRec?.archive_blob) {
      throw new NotFoundError('Backup archive data is unavailable on this device.');
    }

    const bytes =
      archiveRec.archive_blob instanceof Uint8Array
        ? archiveRec.archive_blob
        : new Uint8Array(archiveRec.archive_blob);
    const blob = new Blob([bytes], { type: 'application/json' });

    if (typeof document !== 'undefined' && typeof URL?.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = entry.filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // Ignore cleanup failure.
        }
      }, 1000);
    }

    return { entry, bytes, blob, filename: entry.filename };
  }

  async function markTelegramUploaded(backupId) {
    return repos.backupHistory.update(backupId, {
      manual_upload_confirmed_at: nowIsoString()
    });
  }

  async function getDashboardSummary(todayDate = getTodayLocalDateString()) {
    const [history, pwStatus] = await Promise.all([
      repos.backupHistory.listChronological(),
      getPasswordStatus()
    ]);
    const completed = history.filter((h) => h.status === 'COMPLETED');
    const lastBackup = completed[completed.length - 1] || null;
    const completedAutoDates = completed
      .filter((h) => h.trigger === 'AUTO_SCHEDULED' || h.trigger === 'AUTO_MISSED')
      .map((h) => h.scheduled_backup_date);
    const nextSchedule = getNextScheduledBackupInfo(todayDate, completedAutoDates);

    return {
      history: [...completed].reverse(),
      lastBackup,
      nextSchedule,
      passwordStatus: pwStatus
    };
  }

  async function parseBackupInput(rawInput) {
    let rawText = null;
    if (typeof rawInput === 'string') {
      rawText = rawInput;
    } else if (rawInput instanceof Uint8Array) {
      rawText = new TextDecoder('utf-8').decode(rawInput);
    } else if (ArrayBuffer.isView(rawInput)) {
      rawText = new TextDecoder('utf-8').decode(
        new Uint8Array(rawInput.buffer, rawInput.byteOffset, rawInput.byteLength)
      );
    } else if (rawInput instanceof ArrayBuffer) {
      rawText = new TextDecoder('utf-8').decode(new Uint8Array(rawInput));
    } else if (
      typeof Blob !== 'undefined' &&
      rawInput instanceof Blob &&
      typeof rawInput.text === 'function'
    ) {
      rawText = await rawInput.text();
    } else if (rawInput && typeof rawInput === 'object') {
      return rawInput;
    } else {
      throw new ValidationError('Invalid backup file: empty or unsupported file input.');
    }

    const cleaned = rawText.replace(/^\uFEFF/, '').trim();
    if (!cleaned) {
      throw new ValidationError('Invalid backup file: selected file is empty.');
    }
    try {
      return JSON.parse(cleaned);
    } catch {
      throw new ValidationError('Invalid backup file: content is not valid JSON.');
    }
  }

  /**
   * Parse and strictly verify backup format, schema version, SHA-256 checksum,
   * and PBKDF2 password verifier without modifying IndexedDB.
   */
  async function validateBackupFile(rawInput, { password = '' } = {}) {
    const pkg = await parseBackupInput(rawInput);

    if (!pkg || pkg.format !== BACKUP_FORMAT_ID) {
      throw new ValidationError('Invalid backup file format (not a Nikhil Transports backup package).');
    }
    if (pkg.backup_format_version !== BACKUP_FORMAT_VERSION) {
      throw new ValidationError(`Unsupported backup format version (${pkg.backup_format_version}).`);
    }
    if (!Object.values(BACKUP_TYPES).includes(pkg.backup_type)) {
      throw new ValidationError(`Unsupported backup type (${pkg.backup_type || 'unknown'}).`);
    }
    if (!Number.isInteger(pkg.schema_version) || pkg.schema_version < 1 || pkg.schema_version > DB_VERSION) {
      throw new ValidationError(
        `Incompatible database schema version (${pkg.schema_version}). Current app supports up to v${DB_VERSION}.`
      );
    }
    if (!pkg.stores || typeof pkg.stores !== 'object' || Array.isArray(pkg.stores)) {
      throw new ValidationError('Corrupted backup file: missing data stores payload.');
    }
    if (!pkg.payload_checksum_sha256) {
      throw new ValidationError('Corrupted backup file: missing integrity checksum.');
    }

    const expectedChecksum = await computeTextSha256Hex(buildCanonicalChecksumTarget(pkg));
    if (expectedChecksum !== pkg.payload_checksum_sha256) {
      throw new ValidationError(
        'Backup integrity check failed (SHA-256 mismatch). The file may be corrupted or modified.'
      );
    }

    // Validate password against backup's verifier AND/OR target device password if protected
    const devicePwConfig = await getPasswordConfig();
    if (pkg.password_protected && pkg.password_verifier) {
      const ok = await verifyPasswordAgainstVerifier(password, pkg.password_verifier);
      if (!ok) {
        throw new ValidationError('Incorrect backup password for this protected backup file.');
      }
    } else if (devicePwConfig?.hash_b64) {
      const ok = await verifyPasswordAgainstVerifier(password, devicePwConfig);
      if (!ok) {
        throw new ValidationError('Device backup password is required to authorize restore.');
      }
    }

    // Pre-decode all stores before opening write transaction so malformed binary payloads abort before touching DB
    const decodedStores = {};
    let totalRecords = 0;
    for (const storeName of BUSINESS_DATA_STORES) {
      const rawRows = pkg.stores[storeName] || [];
      if (!Array.isArray(rawRows)) {
        throw new ValidationError(`Corrupted store list for "${storeName}".`);
      }
      for (const row of rawRows) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          throw new ValidationError(`Corrupted record entry in "${storeName}".`);
        }
      }
      try {
        decodedStores[storeName] = rawRows.map((row) => deserializeStoreRecord(storeName, row));
      } catch {
        throw new ValidationError(`Corrupted binary asset payload in "${storeName}".`);
      }
      totalRecords += decodedStores[storeName].length;
    }

    const isIncremental = pkg.backup_type === BACKUP_TYPES.INCREMENTAL;
    if (!isIncremental) {
      if (
        !Array.isArray(pkg.stores[STORES.COMPANIES]) ||
        !Array.isArray(pkg.stores[STORES.BILLS]) ||
        !Array.isArray(pkg.stores[STORES.INVOICE_SEQUENCES])
      ) {
        throw new ValidationError('Corrupted full backup: core billing stores are missing.');
      }
    }

    return {
      valid: true,
      package: pkg,
      decodedStores,
      totalRecords,
      isIncremental,
      requiresPassword: Boolean(pkg.password_protected || devicePwConfig?.hash_b64)
    };
  }

  async function clearUniqueIndexCollision(store, indexName, uniqueKey, incomingId) {
    if (uniqueKey === undefined || uniqueKey === null || uniqueKey === '') return;
    if (Array.isArray(uniqueKey) && uniqueKey.some((v) => v === undefined || v === null || v === '')) {
      return;
    }
    const existing = await store.index(indexName).get(uniqueKey);
    if (existing && existing.id !== incomingId) {
      await store.delete(existing.id);
    }
  }

  /**
   * Atomically restore validated backup data into IndexedDB inside a single transaction.
   * Optionally generates a local pre-restore safety backup first.
   */
  async function restoreBackup(
    rawInput,
    { password = '', createSafetyBackup = true, todayDate = getTodayLocalDateString() } = {}
  ) {
    if (activeScheduleCheck) {
      try {
        await activeScheduleCheck;
      } catch {
        // Ignore background schedule error before restore.
      }
    }

    const validated = await validateBackupFile(rawInput, { password });

    let safetyBackup = null;
    if (createSafetyBackup) {
      safetyBackup = await buildAndPersistBackup({
        backupType: BACKUP_TYPES.PRE_RESTORE_SAFETY,
        trigger: 'PRE_RESTORE_SAFETY',
        scheduledDate: todayDate,
        scopeStart: null,
        scopeEnd: todayDate
      });
    }

    const db = await getDb();
    const currentDeviceId = await repos.settings.getSetting('device_id', generateUUID());
    const currentPasswordCfg = await getPasswordConfig();
    const currentAnchorDate = await repos.settings.getSetting(BACKUP_ANCHOR_DATE_KEY, null);

    const tx = db.transaction(BUSINESS_DATA_STORES, 'readwrite');
    const donePromise = tx.done;
    donePromise.catch(() => {});

    try {
      if (!validated.isIncremental) {
        for (const storeName of BUSINESS_DATA_STORES) {
          await tx.objectStore(storeName).clear();
        }
      }

      for (const storeName of BUSINESS_DATA_STORES) {
        const store = tx.objectStore(storeName);
        for (const rec of validated.decodedStores[storeName]) {
          if (storeName === STORES.APP_SETTINGS && rec.key === BACKUP_PASSWORD_SETTING_KEY) {
            continue;
          }
          if (storeName === STORES.APP_SETTINGS && rec.key === 'device_id') {
            // Preserve local device identifier on cross-device restores when target device already has one
            continue;
          }

          // Guard unique secondary indexes during incremental merges so renamed/cross-device IDs never abort with ConstraintError.
          if (validated.isIncremental) {
            if (storeName === STORES.COMPANIES) {
              await clearUniqueIndexCollision(store, 'by_code', rec.company_code, rec.id);
            } else if (storeName === STORES.VEHICLES) {
              await clearUniqueIndexCollision(store, 'by_number', rec.vehicle_number_normalized, rec.id);
            } else if (storeName === STORES.BILLS) {
              await clearUniqueIndexCollision(store, 'by_invoice_number', rec.invoice_number, rec.id);
            } else if (storeName === STORES.BILL_TRIP_LINKS) {
              await clearUniqueIndexCollision(store, 'by_bill_trip', [rec.bill_id, rec.trip_id], rec.id);
            }
          }

          await store.put(rec);
        }
      }

      // Ensure default invoice sequence row exists after full restore even if backup came from an empty/older sequence state.
      if (!validated.isIncremental && validated.decodedStores[STORES.INVOICE_SEQUENCES].length === 0) {
        const seqStore = tx.objectStore(STORES.INVOICE_SEQUENCES);
        const existingSeq = await seqStore.get('default');
        if (!existingSeq) {
          const settingsStore = tx.objectStore(STORES.APP_SETTINGS);
          const legacySeqSetting = await settingsStore.get('invoice_sequence');
          const seqVal = legacySeqSetting?.value || { prefix: 'NT-', nextNumber: 1, padLength: 4 };
          const now = nowIsoString();
          await seqStore.put({
            id: 'default',
            device_id: currentDeviceId || '',
            prefix: seqVal.prefix ?? 'NT-',
            next_number:
              Number.isInteger(seqVal.nextNumber) && seqVal.nextNumber >= 1 ? seqVal.nextNumber : 1,
            pad_length:
              Number.isInteger(seqVal.padLength) && seqVal.padLength >= 1 ? seqVal.padLength : 4,
            reset_policy: 'NEVER',
            last_issued_invoice_number: null,
            last_issued_at: null,
            version: 1,
            deleted_at: null,
            created_at: now,
            updated_at: now
          });
        }
      }

      // Ensure local device metadata & current password configuration remain intact
      const settingsStore = tx.objectStore(STORES.APP_SETTINGS);
      await settingsStore.put({
        key: 'device_id',
        value: currentDeviceId,
        updated_at: nowIsoString(),
        version: 1
      });
      if (currentPasswordCfg) {
        await settingsStore.put({
          key: BACKUP_PASSWORD_SETTING_KEY,
          value: currentPasswordCfg,
          updated_at: nowIsoString(),
          version: 1
        });
      }
      if (!validated.isIncremental) {
        await settingsStore.put({
          key: BACKUP_ANCHOR_DATE_KEY,
          value: validated.package.scheduled_backup_date || todayDate,
          updated_at: nowIsoString(),
          version: 1
        });
      } else if (currentAnchorDate) {
        await settingsStore.put({
          key: BACKUP_ANCHOR_DATE_KEY,
          value: currentAnchorDate,
          updated_at: nowIsoString(),
          version: 1
        });
      }

      await donePromise;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // Ignore abort error.
      }
      throw err;
    }

    return {
      restoredBackupId: validated.package.backup_id,
      backupType: validated.package.backup_type,
      restoredRecordsCount: validated.totalRecords,
      isIncremental: validated.isIncremental,
      safetyBackup
    };
  }

  return {
    getPasswordStatus,
    setBackupPassword,
    removeBackupPassword,
    checkAndRunScheduledBackups,
    createManualBackup,
    downloadArchivedBackup,
    markTelegramUploaded,
    getDashboardSummary,
    validateBackupFile,
    restoreBackup
  };
}
