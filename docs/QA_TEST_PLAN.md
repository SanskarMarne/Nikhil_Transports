# QA and Acceptance Test Plan

## 1. Test principles
- Test offline first.
- Test financial calculations with known expected values.
- Test restore on a separate/clean test database.
- Never use production business data for destructive tests.
- Verify failures do not corrupt existing records.

## 2. Core functional tests

### Companies and vehicles
- Create, edit, search, deactivate company.
- Reject duplicate company code.
- Company ID selection fills company name/type.
- Historical trip snapshot remains unchanged after company edit.
- Create/edit/search/deactivate vehicle.
- Historical vehicle snapshot remains unchanged after vehicle edit.

### Daily Trips
- Create file for selected Entry Date.
- Late-enter a past date; verify correct year/month placement.
- Rename file; verify Entry Date unchanged.
- Change Entry Date; confirm relocation.
- Prevent accidental duplicate date file; allow explicit confirmed additional file.
- Add trips and verify serial numbers and totals.
- LOCAL company: Pending, Cash, UPI behaviours.
- MONTHLY company: payment controls hidden/not applicable.
- Search by date, vehicle, company, payment status.

### Payments
- Trip on 31 December pending; payment on 1 January.
- Verify trip remains dated 31 December.
- Verify January payment report shows receipt.
- Verify December pending-as-of-date report remains accurate.
- If partial payments are implemented, test multiple receipts and remaining balance.

### Local Bill
- Verify all required bill fields and layout.
- Current amount equals sum of line amounts.
- Total equals previous balance plus current amount.
- Amount in Words matches total.
- Invoice date editable.
- Invoice number uniqueness within configured device strategy.
- Stamp/signature checkbox includes/excludes combined image.
- PDF is readable and fits intended A4 page.

### Monthly Bill
- Company selection autofills name.
- Start/End inclusive filter returns only matching company trips.
- End before Start is rejected.
- Empty result warns user.
- Current Bill Amount equals sum of all returned trips.
- Total adds Previous Balance exactly once.
- Hundreds of trips paginate without changing total.
- Supporting trip snapshot remains unchanged after source trip edit/delete.
- Page 1 remains one A4 page.

### Folders and search
- All Bills lists bills in all folders.
- Search exact/partial invoice number.
- Search customer, bill name, date range, folder.
- Move bill between folders.
- Delete folder without deleting bills; bills move to Unfiled or user chooses destination.
- Delete bill requires confirmation.

## 3. Offline/PWA tests
- Install on supported Windows browser.
- Install on supported Android browser.
- Launch after initial cache with internet disabled.
- Create/edit bills and trips offline.
- Generate PDF offline.
- Confirm app does not call a remote API for core workflows.
- Inspect storage quota and persistence handling.
- Verify app update does not erase IndexedDB.

## 4. Backup tests
- Manual backup with internet disabled.
- Same master password opens multiple backups.
- Wrong password fails safely.
- Password is not present in plaintext in DB, manifest, logs, or archive metadata.
- SHA-256 mismatch is detected.
- Corrupted archive is rejected.
- Filename uses scheduled date.
- Actual generation timestamp is stored separately.
- Keep older backup files; no automatic retention deletion.
- User confirmation required before marking Telegram upload complete.

### Schedule tests
- Backup due on each month's last calendar day.
- February non-leap year: 28 February.
- February leap year: 29 February.
- App closed on due date; next launch detects missed backup.
- Multiple missed months generated in chronological order.
- January annual full includes previous calendar year + January.
- March/June/September consolidated full scopes are correct.
- Other months are incremental from last successful backup.
- Failed backup does not advance change cursor.
- Missed historical backup excludes changes made after its scheduled cutoff.
- Late edits/deletions are correctly represented using change journal history.
- If historical state cannot be reconstructed, backup stops with clear error.

## 5. Restore tests
- Restore full backup to empty test database.
- Restore full + incremental chain.
- Missing incremental dependency blocks restore.
- Duplicate records are not created.
- Existing database safety backup is created before restore.
- Restore occurs in staging.
- Failed validation leaves active database unchanged.
- Bills, trip records, payment history, folders, PDFs, logo, signature, settings survive.
- Record counts and financial totals reconcile.

## 6. Non-functional tests
- Responsive layout at mobile and desktop sizes.
- Keyboard navigation and visible focus.
- Accessible labels and validation messages.
- Large trip/bill lists remain usable.
- No secrets in console/logs.
- No untrusted content injected as raw HTML.
- No unapproved third-party analytics.
