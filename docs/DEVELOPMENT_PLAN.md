# Development Plan

## Working rule
Build in small, testable phases. Do not generate the whole application in one pass. Before each phase, inspect current files and summarize intended changes. Keep `AGENTS.md` and `PRD.md` aligned with owner-confirmed decisions.

## Phase 0 — Project inspection and technical spike *(Completed)*
- Read AGENTS.md and PRD.md.
- Inspect repository and current runtime.
- Confirm target browsers/platforms for Windows and Android.
- Evaluate IndexedDB wrapper, PDF library, archive/encryption library, and file storage strategy.
- Prototype encrypted backup/restore and offline PWA capability before committing to a library.
- Present findings and risks; do not start full feature coding until architecture is approved.

**Exit criteria:** agreed dependency list, folder structure, IndexedDB strategy, backup encryption feasibility, and platform limitations documented.

## Phase 1 — Foundation *(Completed)*
- App shell, navigation, responsive layout.
- PWA manifest and service worker.
- IndexedDB open/version/migration framework.
- Repository layer and error handling.
- Currency/date utilities.
- Basic dashboard placeholders.

**Exit criteria:** installable app shell, offline relaunch after initial caching, database migration tests.

## Phase 2 — Master data *(Completed)*
- Business profile/settings.
- Company management.
- Vehicle management.
- Logo and combined stamp/signature asset management.

**Exit criteria:** CRUD, search, deactivation, historical snapshots test.

## Phase 3 — Daily Trips *(Completed)*
- Year/month/date file hierarchy.
- Create/rename/edit/delete daily files.
- Entry Date change confirmation and relocation.
- Trip entry with vehicle/company autofill.
- LOCAL/MONTHLY payment behaviour.
- Payment ledger.
- Trip summaries and filters.

**Exit criteria:** date hierarchy and payment-date/trip-date test cases pass.

## Phase 4 — Bills
- **Stage 1 — Bill Management Foundation *(Completed)***:
  - IndexedDB `v2` migration (`v002_billing_foundation.js`: `bill_trip_links`, `invoice_sequences`, extended `bills`/`bill_line_items` indexes).
  - Bill, Bill Line Item, Bill-Trip Link, Invoice Sequence, and Folder repositories/services.
  - Continuous non-resetting device invoice numbering with duplicate prevention.
  - Immutable `issued_snapshot_json` preparation and active `MONTHLY` company selector helper.
  - Bill Management Dashboard (`#/bills`) with bill statistics and navigation links.
- **Stage 2 — Local Bill Creation *(Completed)***:
  - Shared Customer Companies integration (`LOCAL` searchable dropdown `COM-001 | Name`, inline `+ Add New Company`, optional `gstin`).
  - Local Bill creation, safe revision editing (preserving original `issued_snapshot_json`), and confirmation-guarded deletion (`localBillService.js`).
  - Shared A4 black-and-white ruled invoice preview (`invoicePreview.js`) with `bill_design_settings` background colour (`#FFFFFF` default) and unchecked-by-default Stamp & Signature toggle.
  - Local Bill Management search/filter & View/Edit/Delete actions on `billManagementPage.js`.
- **Stage 3 — Monthly Bill Creation *(Completed)***:
  - Searchable active `MONTHLY` company selector (`COM-001 | Name`) and inclusive Start/End Date Daily Trips retrieval (`monthlyBillService.js`).
  - Previously billed trip identification via `bill_trip_links` with non-blocking warning and multi-bill linking support.
  - Single-page Page 1 Main Invoice + automatically paginated Supporting Trip-Detail Pages (`Page 2..N`) in `invoicePreview.js` without double-counting totals.
  - Immutable Monthly Bill + trip snapshots, safe revision lifecycle, and Monthly Bills management on `billManagementPage.js`.
- **Stage 4 — Client-Side A4 PDF Generation & Download *(Completed)***:
  - Offline client-side A4 portrait PDF generation (`jsPDF` + `jspdf-autotable` + bundled local Noto Sans TTF fonts for `₹` glyph support).
  - Snapshot-only Local and Monthly Bill PDF downloads (`Nikhil_Transports_Local_Invoice_<INVOICE>.pdf`, `Nikhil_Transports_Monthly_Invoice_<INVOICE>.pdf`), multi-page supporting trip pagination, manual Previous Balance handling, background colour, and optional stamp/signature support.

**Exit criteria:** PDF visual review and arithmetic test cases pass.

## Phase 5 — Folders and search *(Completed)*
- Folder CRUD and move (`src/services/folders/folderService.js`, `src/pages/foldersPage.js`).
- Cross-folder All Bills search & filter view (`src/pages/allBillsPage.js`).
- Single & bulk Move-to-Folder actions with Unfiled support across `Bill Management`, `My Folders`, and `All Bills`.
- Safe folder deletion relocating bills to `Unfiled` without altering bills, invoice numbers, snapshots, or Daily Trips.

**Exit criteria:** cross-folder All Bills and deletion safety tests pass.

## Phase 6 — Offline hardening *(Completed)*
- Hardened Service Worker offline navigation/static asset fallbacks and safe controller reload on update (`service-worker.js`, `src/services/pwa/swRegister.js`).
- Non-destructive IndexedDB health check (`checkDatabaseHealth`), stale connection auto-recovery, and clear IDB error mapping (`src/database/db.js`, `src/utils/errors.js`).
- Historical soft-deleted asset lookup + SHA-256 checksum/corrupt-image resilience across previews and PDF generation (`src/services/assets/assetService.js`, `src/services/pdf/pdfEngine.js`, `src/services/pdf/billPdfService.js`).
- Lazy-loaded PDF chunk for faster initial startup while precaching every offline JS/font chunk into `dist/service-worker.js`.

**Exit criteria:** documented supported browser matrix and offline acceptance suite passes.

## Phase 7 — Backup & Restore *(Completed)*
- Automatic month-end backup scheduling & missed-backup catchup on launch with duplicate prevention (`src/services/backup/backupScheduleService.js`, `src/services/backup/backupService.js`).
- January annual full (previous year + Jan), March/June/September YTD full, and other-month incremental backups with full backup dates in `.ntbak.json` filenames and retained `backup_history` + `backup_archives`.
- Salted PBKDF2-SHA256 backup password protection (`src/services/backup/backupPasswordService.js`, zero plaintext password storage; unencrypted JSON + SHA-256 checksum).
- Atomic IndexedDB restore with format/version/checksum/password validation, optional pre-restore safety backup, manual Telegram upload confirmation, and responsive Backup & Restore page (`src/pages/backupRestorePage.js`).

**Exit criteria:** restore drill succeeds for annual full + consolidated full + incremental chain; missed backup cutoff test passes; no data loss on failed restore.

## Phase 8 — Release preparation
- End-to-end regression.
- Accessibility/responsive review.
- User guide.
- Windows/Android install instructions.
- Clean-device backup restore test.
- Final release checklist.

## Rules for each implementation task
1. Identify phase and requirements.
2. List files/data structures to change.
3. Implement narrowly.
4. Run tests.
5. Report what changed, test results, and unresolved issues.
6. Update docs only for approved decisions.
