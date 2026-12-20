import {
  compareDateStrings,
  formatDateParts,
  getLastDateOfMonthString,
  getMonthName,
  getTodayLocalDateString,
  parseDateString
} from '../../utils/dates.js';

export const BACKUP_TYPES = Object.freeze({
  FULL_ANNUAL_JAN: 'FULL_ANNUAL_JAN',
  FULL_CONSOLIDATED: 'FULL_CONSOLIDATED',
  INCREMENTAL: 'INCREMENTAL',
  MANUAL_FULL: 'MANUAL_FULL',
  PRE_RESTORE_SAFETY: 'PRE_RESTORE_SAFETY'
});

/**
 * Return the exact Phase 7 backup rule for a 1-indexed calendar month.
 * - January (1): Full backup (previous year's data + January).
 * - March (3), June (6), September (9): Full consolidated backup (current-year data up to backup date).
 * - Other months: Incremental backup (changes since previous successful backup).
 */
export function getScheduleRuleForMonth(year, month) {
  const scheduledDate = getLastDateOfMonthString(year, month);

  if (month === 1) {
    return {
      year,
      month,
      backupType: BACKUP_TYPES.FULL_ANNUAL_JAN,
      label: `January Annual Full (${year - 1} + Jan ${year})`,
      scheduledDate,
      scopeStart: formatDateParts(year - 1, 1, 1),
      scopeEnd: scheduledDate,
      isFull: true
    };
  }

  if (month === 3 || month === 6 || month === 9) {
    return {
      year,
      month,
      backupType: BACKUP_TYPES.FULL_CONSOLIDATED,
      label: `${getMonthName(month)} Quarterly Full (Jan–${getMonthName(month).slice(0, 3)} ${year})`,
      scheduledDate,
      scopeStart: formatDateParts(year, 1, 1),
      scopeEnd: scheduledDate,
      isFull: true
    };
  }

  return {
    year,
    month,
    backupType: BACKUP_TYPES.INCREMENTAL,
    label: `${getMonthName(month)} ${year} Incremental`,
    scheduledDate,
    scopeStart: formatDateParts(year, month, 1),
    scopeEnd: scheduledDate,
    isFull: false
  };
}

/**
 * Compute all due scheduled/missed month-end dates between `anchorDate` and `todayDate`
 * that do not yet have a completed automatic/missed backup record.
 */
export function computeDueBackupRuns({ todayDate = getTodayLocalDateString(), anchorDate, completedScheduledDates = [] }) {
  const completedSet = new Set(completedScheduledDates);
  const startStr = anchorDate && compareDateStrings(anchorDate, todayDate) <= 0 ? anchorDate : todayDate;
  const start = parseDateString(startStr);
  const end = parseDateString(todayDate);

  const due = [];
  let y = start.year;
  let m = start.month;

  while (y < end.year || (y === end.year && m <= end.month)) {
    const rule = getScheduleRuleForMonth(y, m);
    const cmp = compareDateStrings(rule.scheduledDate, todayDate);
    if (cmp <= 0 && !completedSet.has(rule.scheduledDate)) {
      due.push({
        ...rule,
        trigger: cmp === 0 ? 'AUTO_SCHEDULED' : 'AUTO_MISSED'
      });
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  return due;
}

/**
 * Return the next upcoming month-end backup schedule relative to `todayDate` and already-completed dates.
 */
export function getNextScheduledBackupInfo(todayDate = getTodayLocalDateString(), completedScheduledDates = []) {
  const completedSet = new Set(completedScheduledDates);
  const { year, month } = parseDateString(todayDate);

  let y = year;
  let m = month;
  for (let i = 0; i < 24; i += 1) {
    const rule = getScheduleRuleForMonth(y, m);
    if (compareDateStrings(rule.scheduledDate, todayDate) >= 0 && !completedSet.has(rule.scheduledDate)) {
      return rule;
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  return getScheduleRuleForMonth(year, month);
}

/**
 * Build a deterministic backup filename containing the full backup date (YYYY-MM-DD).
 */
export function buildBackupFilename(backupType, scheduledDate) {
  const cleanDate = String(scheduledDate || getTodayLocalDateString()).replace(/[^0-9-]/g, '');
  const typeTag =
    backupType === BACKUP_TYPES.FULL_ANNUAL_JAN
      ? 'Full_Annual'
      : backupType === BACKUP_TYPES.FULL_CONSOLIDATED
        ? 'Full_Consolidated'
        : backupType === BACKUP_TYPES.INCREMENTAL
          ? 'Incremental'
          : backupType === BACKUP_TYPES.PRE_RESTORE_SAFETY
            ? 'PreRestore_Safety'
            : 'Manual_Full';
  return `Nikhil_Transports_${typeTag}_${cleanDate}.ntbak.json`;
}
