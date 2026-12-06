# AGENTS.md — Nikhil Transports Billing Application

> Master project brief and working instructions for AI coding agents (including Antigravity agents) and human developers. Read this file before planning, editing, or generating code. Confirmed requirements are authoritative. Do not silently invent features or change business rules.

**Project:** Nikhil Transports Billing Application  
**Target:** Version 1 — Local-only, offline-first  
**Last updated:** 5 December 2026

## 1. Project mission and Version 1 scope

Build a reliable billing and transportation-record application for Nikhil Transports. It must run on Windows PCs and Android phones, work without internet, store and process business data locally on each device, generate printable PDF bills, and create protected local backups.

**Version 1 is local-only:**
- No live cloud database, PHP API, online hosting, or device-to-device synchronisation.
- Normal billing, calculations, trip entry, search, PDF generation, and local backup generation must not require internet.
- Windows and Android have separate local databases. Changes on one device do not automatically appear on the other.
- Prepare the architecture sensibly for possible future sync, but do not build or activate sync in Version 1.

## 2. Non-negotiable principles

1. Local-first: save business changes locally first.
2. Offline operation for core functions.
3. No unnecessary server dependency.
4. Never silently discard business records.
5. Preserve financial history, dates, edits, and invoice snapshots.
6. A backup is complete only after creation and verification succeed.
7. Give clear save, backup, and file-operation feedback.
8. Keep the interface simple and suitable for a small transport business.
9. Use stable IDs, timestamps, and a clean data-access layer for future readiness without implementing cloud infrastructure now.

## 3. Technology direction

| Layer | Version 1 choice | Responsibility |
|---|---|---|
| Application | Installable PWA | Windows and Android interface |
| Frontend | HTML, CSS, JavaScript | Screens, forms, validation, calculations |
| Local database | IndexedDB | Structured business records |
| Offline app shell | Service Worker | Cache application files |
| PDF generation | Client-side JavaScript PDF library (evaluate jsPDF or equivalent) | Local bill PDFs |
| Backup packaging | Browser-compatible ZIP/archive library | Package local data and assets |
| Backup encryption | Password-protected archive using strong authenticated encryption supported by the chosen library | Protect backup contents |
| Integrity | SHA-256 | Detect damaged/altered backup files |
| Development | Antigravity IDE; XAMPP optional for local development/testing | Development environment |

Do not introduce PHP, MySQL, Supabase, Firebase, Cloudflare, or online hosting into Version 1 unless the owner explicitly changes scope. XAMPP is optional for development; the deployed PWA must not depend on XAMPP running on the customer's device.

### PWA limitations
- The app shell can work offline after installation/cache.
- Browser storage can be cleared or evicted. Request persistent storage where supported, check storage usage, and remind users to back up.
- A PWA cannot guarantee scheduled work while fully closed.
- Check monthly backup schedule on app launch and while active.
- If guaranteed closed-app scheduling is later required, investigate Windows Task Scheduler or a native desktop/Android helper as a separate enhancement. Do not claim a normal PWA guarantees this.

## 4. Main modules

1. Dashboard
2. Create Local Bill
3. Create Monthly Bill
4. All Bills
5. My Folders
6. Daily Trips
7. Company Management
8. Vehicle Management
9. Backup & Restore
10. Settings

## 5. Business profile and settings

Maintain business profile details used on bills:
- Business name: Nikhil Transports
- Address and contact details
- GSTIN, if supplied
- Bank details
- GPay/payment details, if supplied
- Company logo
- Proprietor stamp/signature image
- Invoice numbering settings
- Print settings
- Backup settings/history

Never invent real contact, GSTIN, bank, or payment information. Use clearly labelled placeholders in development/demo data.

### Logo and proprietor stamp/signature
- Logo preference: black and white, truck with “NIKHIL TRANSPORTS”, transparent background preferred.
- Proprietor stamp and signature are one combined transparent PNG.
- Owner can upload, preview, replace, and remove it in Settings.
- Bill checkbox: “Add Proprietor Stamp & Signature”.
- Checked: show the combined image in the proprietor signature area; unchecked: omit it.
- Include assets in local backups.

## 6. Company management

Suggested fields:
- Stable internal UUID
- Human-readable company code/ID (example `COM-001`)
- Company name
- Contact person (optional)
- Contact/mobile (optional)
- Address (optional)
- Company type: `LOCAL` or `MONTHLY`
- Active/inactive status
- Created/updated timestamps

Rules:
- Company IDs are unique and permanent.
- Selecting/entering Company ID autofills company name and type.
- Provide search; allow add, edit, deactivate.
- Prefer deactivation over deletion when historical records refer to a company.
- Preserve company name/type snapshots on historical trip records.

## 7. Vehicle management

Maintain a vehicle directory with stable UUID, vehicle type, and vehicle number. Provide add, edit, search, and deactivate. Trip entry should select a registered vehicle, while saved trips preserve historical vehicle type/number snapshots.

## 8. Daily Trips

### 8.1 Navigation and hierarchy

`Daily Trips → Year → Month → Daily trip files`

- Year folders are based on user-selected Entry Date.
- Each year has 12 month folders.
- Month view lists daily trip files.
- A `+` action inside a month creates a daily trip file.
- Daily file has a user-editable display/file name.
- Prevent accidental duplicate files for the same date, but allow another file after intentional confirmation.

### 8.2 Date fields and rules

Keep distinct:
- `entry_date`: user-selected date transportation happened; official business date.
- `file_name`: editable display name.
- `created_at`: actual file creation timestamp.
- `updated_at`: last modification timestamp.

Rules:
- File belongs to year/month based on `entry_date`, not creation date.
- Late entry is allowed. Example: created 5 December with Entry Date 4 December belongs under that year's December → 4 December.
- Renaming must not change Entry Date.
- Changing Entry Date requires confirmation and moves the file to the correct year/month.
- Reports and date filters use `entry_date`, not `created_at`.

### 8.3 Trip fields and table

Each trip has:
- Stable trip UUID
- Daily file UUID
- Serial number within daily file
- Vehicle UUID and vehicle type/number snapshot
- Company UUID
- Company ID/code snapshot
- Company name snapshot
- Company type snapshot (`LOCAL` or `MONTHLY`)
- Charges
- Payment method/status where applicable
- Created/updated timestamps

Table columns: `Sr. No. | Vehicle | Company ID | Company Name | Charges | Payment Method | Payment Status`

### 8.4 Local company payment rules

For `LOCAL` company:
- Pending: method empty; amount remains outstanding.
- Cash: method `CASH`; amount received.
- UPI: method `UPI`; amount received.

`NIL` payment status means no amount outstanding/paid, not zero trip charge.

If a pending trip is paid later, record payment date and method. Do not change trip date.

### 8.5 Monthly company rules

For `MONTHLY` company:
- Hide payment method/status controls in daily trip entry.
- Store status internally as not applicable for this trip-entry workflow.
- Accumulate charges for monthly billing/supporting details.

### 8.6 Totals and reports

- Calculate each daily file's trip count and total charges from trip records.
- Do not rely on a manually editable total as the only source of truth.
- Search/filter by date, vehicle, company ID/name, payment status.
- Distinguish Trip Date, Payment Date, and Record Creation Date.

### 8.7 Payment history

Prefer an append-only payment transaction ledger rather than overwriting historical payment information.

Suggested fields: payment UUID, trip UUID, payment date, method (`CASH`/`UPI`), amount received, created timestamp. Design should support partial payments later, even if the first interface initially records full settlement only.

Example: ₹3,000 trip on 31 December remains a 31 December trip if paid on 1 January. The payment transaction is dated 1 January. December trip reports remain accurate; January payment reports show the receipt.

## 9. Local Bill

Use the owner's supplied Nikhil Transports bill design.

### Layout
- Company logo and NIKHIL TRANSPORTS header
- Receiver/customer name and address
- Invoice number and date
- Transportation table: Sr. No., Date, Particulars, Vehicle Type, Vehicle Number, Amount
- Amount in Words
- Previous Balance, Current Bill Amount, Total Amount
- Bank details
- From Nikhil Transports / Proprietor signature area
- GSTIN where configured

### Behaviour
- User manually enters receiver details and transportation rows.
- Date, particulars, vehicle type, and vehicle number are user-entered fields as appropriate.
- Amount fields are numeric only.
- Invoice number is automatically generated sequentially on the device.
- Invoice date defaults to current date but is editable.
- Previous Balance defaults to ₹0.00 and is manually editable.
- Current Bill Amount is calculated from transportation rows.
- Total Amount = Previous Balance + Current Bill Amount.
- Amount in Words is generated automatically.
- Optional proprietor stamp/signature checkbox applies.
- Normally produce one-page A4 PDF based on supplied design.
- User chooses a bill folder during creation.

### Invoice number safety
Version 1 devices have independent local databases. Do not imply invoice sequences are shared. If both devices issue bills, provide a configurable device prefix/sequence strategy or warn the owner to avoid duplicate invoice numbers. Cloud-reserved ranges are future-version functionality.

## 10. Monthly Bill

A Monthly Bill has two parts.

### Page 1 — Main bill
- Same base design as Local Bill.
- Keep main bill to one A4 page.
- Select Company ID; autofill Company Name.
- Invoice number auto-generated on device.
- Invoice Date entered by user and editable.
- User selects Start Date and End Date to retrieve supporting trips.
- Previous Balance manually entered (default ₹0.00 unless owner specifies otherwise).
- Date and Particulars fields are manually entered.
- Text fields accept user-entered text; amount fields numeric only.
- Current Bill Amount is calculated from selected company's Daily Trips in inclusive date range.
- Total Amount = Previous Balance + Current Bill Amount.
- Amount in Words generated automatically.
- Optional proprietor stamp/signature checkbox applies.

### Page 2 onwards — Supporting trip list
Retrieve trips where company matches and `entry_date` is between Start Date and End Date inclusive.

Supporting details: date, particulars, vehicle type, vehicle number, amount.

Rules:
- End Date must not precede Start Date.
- Exclude records outside company/date filter.
- Warn if no trips found.
- Show retrieved trip count and total for verification.
- Page 1 Current Bill Amount equals sum of all retrieved trip charges.
- Do not add supporting-page total a second time.
- Calculate over the complete result set before PDF pagination; support hundreds of rows.
- Snapshot selected trip details/amounts when invoice is generated. Later trip edits must not silently change an existing invoice.

Example: ₹3,000 + ₹4,000 + ₹2,500 + ₹3,500 = ₹13,000. Previous Balance ₹2,000. Current Bill Amount ₹13,000; Total Amount ₹15,000.

Do not assume trips are automatically marked as billed; this rule is undecided.

## 11. Bills and folders

- Store each bill once with stable UUID.
- Support user-created folders: create, rename, delete, move bills.
- Allow creating a bill inside a chosen folder; preselect folder when launched from it, but allow changing before save.
- Provide Unfiled category.
- All Bills shows every bill across all folders.
- Search/filter by invoice number (exact/partial), customer, bill name, date range, folder.
- Support opening, editing, downloading/sharing PDF, and deleting with confirmation.
- Deleting a folder must not automatically delete its bills; move to Unfiled or ask user.
- Keep folder relationships consistent; avoid duplicate bill records.

## 12. Backup & Restore — Version 1 local backup system

This section adapts the confirmed backup schedule/workflow to the Version 1 local-only architecture.

### 12.1 Backup scope

Include:
- Business profile/settings
- Logo and proprietor stamp/signature
- Companies and vehicles
- Daily trip files and trip records
- Payment transactions/history
- Local and Monthly Bills
- Bill line items and monthly supporting-trip snapshots
- Generated PDFs and required attachments
- Bill folders and relationships
- Invoice numbering settings
- Backup settings/history
- Stable IDs, versions, deletion markers, audit/change history required for reliable restore

### 12.2 One master backup password

- User sets one master backup password.
- Same password protects every manual and automatic backup.
- Do not generate a different password per archive.
- Never store password in plaintext in database, manifest, source code, or logs.
- Use real archive encryption, not merely an application password prompt.
- Explain that if the password is lost, encrypted backups may be unrecoverable.
- Never place password/key in archive or Telegram beside it.

### 12.3 Monthly generation date

Generate a monthly backup for the **last calendar day of each month**.

If app was closed on that day, check for missed backups when app next opens. Generate missed backups chronologically, with correct scheduled cutoff and backup type.

Examples:
- January scheduled 31 January but app next opens 2 February: generate January backup with scheduled date 31 January.
- February scheduled 28 February in a non-leap year, 29 February in a leap year.

### 12.4 Confirmed backup calendar

| Month | Type | Scope |
|---|---|---|
| January | Special annual full | All previous calendar-year data + January of new year |
| February | Incremental | Changes since previous successful backup |
| March | Consolidated full | Current-year January–March; excludes previous-year records |
| April | Incremental | Changes since previous successful backup |
| May | Incremental | Changes since previous successful backup |
| June | Consolidated full | Current-year January–June; excludes previous-year records |
| July | Incremental | Changes since previous successful backup |
| August | Incremental | Changes since previous successful backup |
| September | Consolidated full | Current-year January–September; excludes previous-year records |
| October | Incremental | Changes since previous successful backup |
| November | Incremental | Changes since previous successful backup |
| December | Incremental | Changes since previous successful backup |

A consolidated full combines relevant prior changes into an independently verifiable full archive for its declared scope. January annual full includes previous calendar-year data plus new January.

### 12.5 Critical historical cutoff requirement

Do not simply export the current database and label it with an old date. If a missed January backup is generated in February, it must represent data as of the January cutoff, not include February changes.

Implement a local change journal/version history (or equivalent snapshot mechanism) for inserts, updates, and deletions. Each change needs a stable sequence/cursor and timestamp. Historical backup generation must reconstruct state at the scheduled cutoff. If required history is unavailable, stop and report that a correct historical backup cannot be generated; never create a misleading archive.

### 12.6 Filename convention

Use the **scheduled backup date**, not actual generation date:

`NIKHIL_YYYY-MM-DD_BACKUP_TYPE.zip`

Examples:
- `NIKHIL_2027-01-31_ANNUAL_FULL.zip`
- `NIKHIL_2027-02-28_INCREMENTAL.zip`
- `NIKHIL_2027-03-31_CONSOLIDATED_FULL.zip`
- `NIKHIL_2027-04-30_INCREMENTAL.zip`

If January backup is generated on 2 February, retain filename `NIKHIL_2027-01-31_ANNUAL_FULL.zip`.

Store actual generation timestamp separately inside manifest and Backup History.

### 12.7 Backup workflow

1. User can create a backup manually anytime.
2. App checks schedule on launch and while active.
3. If backup is due/missed, identify scheduled date and type.
4. Collect correct historical scope and required files.
5. Build archive.
6. Encrypt with single master backup password.
7. Calculate SHA-256.
8. Verify archive/checksum.
9. Save locally.
10. Record Backup History.
11. Notify user that backup is ready for Telegram upload.

Never overwrite an older backup. Keep all backups forever unless owner manually deletes one.

### 12.8 Telegram upload

Telegram is an optional manual off-site copy destination, not live database or sync engine.

- User manually uploads locally generated backup to private Nikhil Transports Telegram channel when internet is available.
- No Telegram bot required in Version 1.
- App may record user-confirmed upload status and optional message reference.
- Do not mark uploaded merely because archive was generated, downloaded, or shared.
- Keep local copy after Telegram upload.
- Never send password/key to Telegram beside archive.
- Keep another safe local copy where possible.

### 12.9 Backup History metadata

Suggested fields:
- `backup_id`
- `backup_type`
- `scheduled_backup_date`
- `period_start`
- `period_end`
- `created_at` (actual generation timestamp)
- `parent_backup_id` / `base_backup_id`
- `change_cursor_from` / `change_cursor_to`
- `file_name`
- `file_size`
- `checksum_sha256`
- `downloaded_at`
- `telegram_status` (pending / user-confirmed uploaded / not confirmed)
- `telegram_reference` (optional)
- `verification_status`
- `restore_test_status`

### 12.10 Restore safeguards

- Verify password, archive integrity, checksum, manifest, scope, and incremental dependencies.
- Incremental restore requires correct base and all required chain files.
- Create safety backup of current local data before restoring.
- Restore into temporary/staging database first.
- Validate record counts, totals, PDFs, folders, relationships, settings, logo, signature.
- Avoid duplicates using stable UUIDs/version rules.
- Do not silently overwrite newer records.
- Ask owner to confirm before replacing active data.
- If files/dependencies are missing/damaged, stop and explain.
- Never automatically delete old backups.

### 12.11 Local-only adaptation

Earlier backup planning proposed server-side generation/cloud storage. That is **not Version 1**. Version 1 performs backup generation, encryption, checksum, history, and restore on the device. There is no temporary cloud archive to clean up.

## 13. Data model and future-sync readiness

Suggested core entities:
- `business_profile`
- `companies`
- `vehicles`
- `daily_trip_files`
- `trips`
- `trip_payments`
- `bills`
- `bill_line_items`
- `monthly_bill_trip_snapshots`
- `bill_folders`
- `app_settings`
- `backup_history`
- `change_journal` / record version history
- `assets` metadata

For future-sync-ready records consider:
- `id` (UUID)
- `created_at`
- `updated_at`
- `version`
- `deleted_at` (soft delete where appropriate)
- `last_modified_device_id` (optional future field)

Do not create a separate online account/customer system for external customers. The business owner is the software user. Transport companies/customers are business records used on bills/trips.

### Data consistency
- Use transactions for related writes.
- Do not store derived totals as the only truth; calculate from source rows or safely recalculate.
- Use integer paise or a consistent decimal-money strategy; do not use floating-point arithmetic for financial totals.
- Validate dates, amounts, references, and required fields.
- Preserve invoice snapshots and historical company/vehicle details.

## 14. Security and privacy

- Do not send business data to external services in Version 1 except when the user deliberately shares/exports a file (e.g. Telegram backup upload).
- No analytics or third-party trackers by default.
- Validate and sanitize user input.
- Use safe DOM APIs; do not inject untrusted user content as raw HTML.
- If a local app lock is added, do not confuse it with backup archive encryption.
- Backup encryption must be real file-level encryption.
- Never log passwords, encryption keys, or sensitive financial details.
- Use a strict Content Security Policy where practical.
- Treat device/OS account security as part of the security model.

## 15. UI/UX expectations

- Clean, professional transport-business interface.
- Responsive Windows and Android layout.
- Clear navigation, readable tables, touch-friendly mobile controls.
- Indian currency formatting (₹) and appropriate date formatting.
- Clear empty states, validation errors, save confirmations, destructive-action confirmations.
- Do not communicate critical status only by colour.
- Backup states: Due, Generating, Generated, Verified, Failed, Downloaded, User-confirmed Uploaded, Restore Tested.
- Do not show cloud-sync status in Version 1.

## 16. Development workflow for AI agents

### Before coding
1. Read this file completely.
2. Inspect existing project structure before editing.
3. Identify current implementation stage and preserve working code.
4. Write a short implementation plan.
5. Identify schema/migration implications before coding.
6. Never fabricate business details or realistic sample bank/GSTIN/contact details.

### Development phases

**Phase 1 — Foundation**
- Project structure/app shell
- Responsive navigation
- PWA manifest and service worker
- IndexedDB setup/schema versioning
- Reusable data-access layer
- Validation/error handling

**Phase 2 — Master data**
- Business profile/settings
- Company management
- Vehicle management
- Logo and stamp/signature assets

**Phase 3 — Daily Trips**
- Year/month/date file hierarchy
- Daily file create/edit/rename/date change
- Trip entry and company/vehicle selection
- Local vs Monthly payment behaviour
- Payment ledger
- Search/reports

**Phase 4 — Bills**
- Local Bill form and A4 PDF
- Monthly Bill form and supporting pages
- Calculations and amount in words
- Invoice numbering
- Snapshot monthly supporting trips

**Phase 5 — Folders and search**
- Bill folders
- All Bills
- Search, filters, move, edit, delete

**Phase 6 — Offline and quality**
- Offline launch/app-shell caching
- Storage persistence/usage checks
- Browser/device compatibility
- Accessibility/responsive testing

**Phase 7 — Backup & Restore**
- Master password setup/change policy
- Local archive generation
- Encryption and SHA-256
- Monthly schedule/missed-backup detection
- Change journal/historical cutoff reconstruction
- Backup History
- Telegram upload instructions/status
- Staged restore and disaster-recovery tests

**Phase 8 — Release**
- Windows use/install instructions
- Android PWA install instructions
- User guide
- Test full backup/restore on clean device
- Confirm offline operation

### Coding rules
- Make small, reviewable changes.
- Separate business logic from UI.
- Put IndexedDB access behind repository/service modules; do not scatter DB calls through screens.
- Use schema migrations; never reset DB to apply schema changes.
- Use modular JavaScript where supported.
- Explain non-obvious financial/date logic in comments.
- Avoid unnecessary frameworks/dependencies; check offline/browser compatibility.
- Do not implement cloud sync or PHP API in Version 1.
- Do not change supplied bill layout without owner approval.
- Never delete/overwrite user data during development or migration without explicit confirmation.

### Minimum testing
- Create/edit/search/delete bills and folders.
- Local Bill arithmetic and amount-in-words.
- Monthly Bill company/date inclusive retrieval.
- Monthly Bill total across many pages.
- Monthly invoice snapshot unaffected by later trip edits.
- Late entry and Entry Date change for daily files.
- Local vs Monthly payment behaviour.
- Payment date later than trip date.
- Offline launch/use after install.
- Backup with internet disabled.
- Correct/incorrect backup password.
- Checksum failure detection.
- Missed monthly backup generation.
- Leap-year February.
- Historical cutoff reconstruction after late edits/deletions.
- Full + incremental restore chain.
- Restore does not duplicate records.
- Restore failure leaves original data intact.
- PDFs, logo, stamp/signature, folders, settings, payment history survive restore.

## 17. Decisions not to assume

Ask the owner when implementation reaches these details; do not invent answers:
1. Exact invoice number prefix and reset policy.
2. Whether multiple devices may independently issue bills in Version 1 and final device-specific numbering convention.
3. Whether monthly trips may appear in more than one monthly invoice or must be marked billed.
4. Whether partial payments are required in first UI release.
5. Whether restore offers replace-only, merge-only, or both.
6. Whether local app lock is required and its policy.
7. Exact visual measurements/coordinates from supplied bill reference.
8. Exact backup cutoff time/time zone (use device local time initially but make policy explicit).
9. How to handle device clock changes or long periods without opening the app.
10. Whether a separate Windows/native helper is approved for guaranteed closed-app scheduling.

## 18. Version 1 definition of done

Version 1 is ready only when:
- It runs on Windows and Android as an installable PWA within supported browser capabilities.
- Core business workflows work offline.
- Required records are stored locally.
- Local and Monthly Bills produce correct A4 PDFs.
- Daily Trips, payment history, company and vehicle management work.
- Search and folder management work.
- Manual local backup works offline.
- Monthly backup schedule detection/missed-backup handling works within documented PWA limitations.
- Backups use one master password, real archive encryption, and SHA-256 verification.
- Restore is tested, including a full/incremental chain.
- Normal use requires no cloud API, online database, or synchronisation.

## 19. Agent response expectations

When asked to implement:
1. State the phase/module.
2. Briefly explain files/data structures to change.
3. Implement only the requested scope.
4. Test changed functionality.
5. Report files changed, tests performed, and remaining risks.
6. Update this file when an owner-confirmed requirement changes; never silently rewrite decisions.
7. If a request conflicts with this file, ask for clarification rather than choosing silently.

**Golden rule:** Build a dependable local billing application first. Cloud synchronisation is a possible future version, not a Version 1 dependency.
