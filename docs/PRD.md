# Product Requirements Document (PRD)
## Nikhil Transports Billing Application — Version 1

**Status:** Development baseline  
**Date:** 5 December 2026  
**Product type:** Offline-first, installable Progressive Web App (PWA)

## 1. Product overview

Nikhil Transports Billing Application is a local-first business application for managing transport bills, daily trips, customer/company records, vehicles, folders, PDFs, and backups.

Version 1 runs on Windows PCs and Android phones. Each device stores its own data locally. Core business functions must continue to work without internet.

## 2. Goals

- Create and manage Local Bills and Monthly Bills.
- Record daily vehicle trips and related charges.
- Maintain company and vehicle directories.
- Organise bills into folders and search all bills.
- Generate professional A4 PDF bills.
- Work offline after installation and initial app caching.
- Create manual and scheduled local backups.
- Restore backups safely using one master backup password.
- Allow the user to upload backup files manually to a private Telegram channel when internet is available.

## 3. Non-goals for Version 1

- Cloud database or online PHP API.
- Live device-to-device synchronisation.
- Shared data between Windows and Android.
- Cloud-generated backups or cloud file storage.
- Telegram bot integration.
- Guaranteed scheduled execution while a PWA is completely closed.

These may be considered in a future version. Do not implement them without owner approval.

## 4. Users and operating assumptions

The primary user is the Nikhil Transports business owner/operator. The app is not a multi-tenant SaaS product. Transport companies/customers are business records used in trips and invoices, not software-account users.

Each installed device has its own local database. The user must understand that data entered on one device does not automatically appear on another device in Version 1.

## 5. Platforms and technology constraints

- Installable PWA.
- HTML, CSS, JavaScript.
- IndexedDB for local structured data.
- Service Worker for offline app-shell caching.
- Client-side PDF generation.
- Local archive generation, password-based encryption, and SHA-256 integrity checks.
- No online backend requirement.

PWA background execution is limited. The app must check for due/missed backups on launch and while active. A native helper or OS scheduler would be a separately approved enhancement if guaranteed closed-app scheduling is required.

## 6. Functional requirements

### FR-01: Business profile and settings
The user can maintain business name, address, contact details, GSTIN, bank/payment details, logo, proprietor stamp/signature, invoice settings, print settings, and backup settings. Do not invent real values.

### FR-02: Logo and signature assets
The user can upload, preview, replace, and remove the company logo and one combined transparent proprietor stamp/signature image. Bill forms provide an “Add Proprietor Stamp & Signature” checkbox.

### FR-03: Company management
The user can create, edit, search, and deactivate companies. Each company has a stable UUID, unique human-readable Company ID (example COM-001), name, optional contact/address, type (LOCAL or MONTHLY), active status, and timestamps. Selecting a Company ID autofills name and type. Historical trips preserve company snapshots.

### FR-04: Vehicle management
The user can add, edit, search, and deactivate vehicles. Trips preserve vehicle type and number snapshots.

### FR-05: Daily Trips hierarchy
The user navigates Daily Trips → Year → Month → Daily trip files. Year/month placement is based on user-selected `entry_date`, not record creation date. Late entry is supported. Renaming a file does not change its date. Changing its date requires confirmation and moves it to the correct folder.

### FR-06: Trip entry
Each trip records a stable ID, daily file, serial number, vehicle, company, company snapshots, charges, payment details where applicable, and timestamps. Table columns: Sr. No., Vehicle, Company ID, Company Name, Charges, Payment Method, Payment Status.

### FR-07: Local company payments
For LOCAL companies, payment choices are Pending, Cash, and UPI. Pending has no payment method and remains outstanding. Cash/UPI indicate receipt. `NIL` means no outstanding amount, not zero trip charges. Later payment must preserve payment date separately from trip date.

### FR-08: Monthly company trips
For MONTHLY companies, hide payment method/status controls in daily trip entry and accumulate trip charges for monthly billing. Internal status may be NOT_APPLICABLE.

### FR-09: Payment history and reports
Prefer an append-only payment ledger. Reports distinguish Trip Date, Payment Date, and Record Creation Date. Do not overwrite historical payment events.

### FR-10: Local Bill
The Local Bill follows the supplied Nikhil Transports design: logo/header, receiver details, invoice number/date, transport rows, amount in words, previous balance, current bill amount, total, bank details, proprietor area, and configured GSTIN. Invoice number is device-local sequential; invoice date defaults to current date but is editable. Previous Balance defaults to ₹0 and is editable. Current Bill Amount is the sum of rows. Total = Previous Balance + Current Bill Amount. Amount in Words is automatic. Normally one A4 page.

### FR-11: Monthly Bill
Monthly Bill has a one-page A4 main bill plus supporting trip pages. User selects company and inclusive Start/End Date range. Invoice Date and main-page Date/Particulars fields are user-entered. Previous Balance is manual. Current Bill Amount is calculated from matching Daily Trips. Total = Previous Balance + Current Bill Amount. Supporting pages list matching trip date, particulars, vehicle type, vehicle number, and amount. Calculate over all matching records before pagination. Snapshot supporting trip data at invoice generation so later trip edits do not silently alter an issued bill. Do not assume trips are automatically marked as billed.

### FR-12: Bill folders
User can create, rename, delete, and move bills between folders. Provide Unfiled. All Bills displays all bills across folders. Deleting a folder must not delete its bills; move them to Unfiled or ask the user.

### FR-13: Search
Search/filter bills by exact or partial invoice number, customer, bill name, date range, and folder. Daily trip search/filter by date, vehicle, company ID/name, and payment status.

### FR-14: Local backup
Manual backup is available anytime and must work offline. Automatic monthly backup is due on the last calendar day. On app launch/while active, detect missed backups and generate them chronologically if the required historical state can be reconstructed.

### FR-15: Backup password and integrity
One master password protects every backup. Use genuine archive encryption, not just an app prompt. Do not store the password in plaintext or place it in the archive/Telegram message. Calculate SHA-256 and verify the archive. Warn that a forgotten password may make encrypted backups unrecoverable.

### FR-16: Backup calendar
- January: Special annual full, containing all previous calendar-year data plus January of the new year.
- February: Incremental since previous successful backup.
- March: Consolidated full for current-year January–March, excluding previous-year records.
- April and May: Incremental.
- June: Consolidated full for current-year January–June, excluding previous-year records.
- July and August: Incremental.
- September: Consolidated full for current-year January–September, excluding previous-year records.
- October, November, December: Incremental.

### FR-17: Backup filenames
Format: `NIKHIL_YYYY-MM-DD_BACKUP_TYPE.zip`, using scheduled last-day date, not actual generation date. Examples:
- `NIKHIL_2027-01-31_ANNUAL_FULL.zip`
- `NIKHIL_2027-02-28_INCREMENTAL.zip`
- `NIKHIL_2027-03-31_CONSOLIDATED_FULL.zip`

Store actual generation timestamp separately in the manifest/history.

### FR-18: Missed backup historical cutoff
A missed backup generated later must represent the data as of its scheduled cutoff. Do not export today's database and label it with an earlier date. Implement a change journal/version history or equivalent snapshot mechanism for inserts, updates, and deletes. If historical reconstruction is impossible, stop and report the issue rather than create a misleading backup.

### FR-19: Backup retention and Telegram
Keep backups locally forever unless the owner manually deletes them. User manually uploads backup to a private Telegram channel when online. No bot required. Keep the local copy after upload. Record Telegram upload only after explicit user confirmation.

### FR-20: Restore
Verify password, archive, checksum, manifest, scope, and incremental dependencies. Create a safety backup first. Restore to staging, validate records/totals/files/relationships, prevent duplicates by stable IDs, and require owner confirmation before activating restored data. Failed restore must leave active data intact.

## 7. Quality requirements

- Offline-first operation.
- Accurate money calculations; do not use binary floating point for currency. Use integer paise or a consistent decimal strategy.
- Responsive Windows and Android layouts.
- Clear validation and destructive-action confirmation.
- Data-access layer separated from UI.
- IndexedDB schema migrations; never reset the database to upgrade.
- No secrets in logs.
- No external analytics/trackers by default.
- Backup/restore tested on a clean installation.

## 8. Acceptance criteria

Version 1 is accepted when:
1. PWA installs and core functions work offline.
2. Companies, vehicles, daily trips, payments, bills, folders, and search work.
3. Local and Monthly Bills produce correct A4 PDFs.
4. Monthly supporting trip totals and snapshots are correct.
5. Manual backup works offline.
6. Monthly schedule and missed-backup detection work within documented PWA limits.
7. Backup uses one master password, real archive encryption, and SHA-256 verification.
8. Restore handles full/incremental dependencies and does not duplicate or silently overwrite data.
9. PDFs, assets, folders, settings, and payment history survive restore.
10. No cloud API/database/synchronisation is needed for normal use.

## 9. Open decisions — ask owner when relevant

- Invoice prefix and reset policy.
- Device-specific invoice numbering if more than one device issues bills.
- Whether monthly trips may appear on multiple monthly invoices or must be marked billed.
- Whether partial payments are in first UI release.
- Restore choices: replace, merge, or both.
- Local app lock requirements.
- Exact bill design measurements.
- Exact backup cutoff time/time zone.
- Handling device clock changes.
- Approval for a native helper if closed-app scheduled backups are required.
