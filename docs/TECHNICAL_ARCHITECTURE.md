# Technical Architecture — Version 1

## 1. Architecture decision

Version 1 is a local-only offline-first PWA. The browser/device is the execution environment and IndexedDB is the system of record on that device. No PHP API, MySQL server, cloud database, or synchronisation service is included.

## 2. Logical architecture

```text
PWA UI (HTML/CSS/JS)
        |
        v
Application Services / Business Rules
        |
        +--> Billing calculations
        +--> Daily trip and payment logic
        +--> Folder/search logic
        +--> PDF generation
        +--> Backup/restore
        |
        v
Repository / Data Access Layer
        |
        v
IndexedDB (local device database)

Service Worker --> cached app shell/offline launch
Local file handling --> PDFs, logo, stamp/signature, backup archives
```

Each device has an independent local database. There is no shared data layer in Version 1.

## 3. Suggested source structure

```text
Nikhil_Transports_Billing/
├── AGENTS.md
├── PRD.md
├── TECHNICAL_ARCHITECTURE.md
├── DATA_MODEL.md
├── DEVELOPMENT_PLAN.md
├── QA_TEST_PLAN.md
├── ANTIGRAVITY_START_PROMPT.md
├── README.md
├── index.html
├── manifest.webmanifest
├── service-worker.js
├── assets/
│   ├── images/
│   └── fonts/
├── src/
│   ├── app/
│   ├── components/
│   ├── pages/
│   ├── services/
│   │   ├── billing/
│   │   ├── trips/
│   │   ├── payments/
│   │   ├── pdf/
│   │   └── backup/
│   ├── repositories/
│   ├── database/
│   │   ├── db.js
│   │   ├── schema.js
│   │   └── migrations/
│   ├── utils/
│   └── styles/
└── tests/
    ├── unit/
    └── integration/
```

This is a proposed structure. Inspect the actual project before creating or moving files.

## 4. Layer responsibilities

### UI layer
Renders pages/forms, gathers user input, displays validation/errors/status. It must not contain direct IndexedDB transaction logic.

### Application services
Implements business workflows: create bill, calculate totals, fetch monthly supporting trips, record payment, create backup, restore backup.

### Repository layer
Encapsulates IndexedDB CRUD/query operations and transaction boundaries. UI and business services use repositories rather than accessing IndexedDB directly.

### Database layer
Owns database opening, schema versioning, indexes, and migrations (`v001_initial.js`, `v002_billing_foundation.js` bringing `nikhil_transports_db` to `DB_VERSION = 2`). Never drop/reset user data as a migration shortcut.

### Phase 4 Stages 1, 2 & 3 — Bill Management, Local Bill & Monthly Bill Components
- **Repositories**: `BillRepository`, `BillLineItemRepository`, `BillTripLinkRepository`, `BillFolderRepository`, and `InvoiceSequenceRepository` — all writes atomically logged in `change_journal`.
- **Services**:
  - `src/services/billing/invoiceNumberService.js`: Transactionally allocates unique continuous device-local invoice numbers (`reset_policy: 'NEVER'`) with collision skipping against `bills.by_invoice_number`.
  - `src/services/billing/billCalculator.js`: Integer-paise totals and Indian currency amount-in-words.
  - `src/services/billing/billSnapshotService.js`: Captures immutable `issued_snapshot_json` (business profile, bank/GSTIN, logo/stamp metadata, receiver/company including contact person & GSTIN, billing period, Page 1 main row, design defaults, amounts, transportation/trip rows).
  - `src/services/billing/billFoundationService.js`: Bill statistics, cross-folder search/listing, transactional bill creation (`bills` + `bill_line_items` / `bill_trip_links`), and shared active `LOCAL` / `MONTHLY` company selectors (`COM-XXX | Name`).
  - `src/services/billing/localBillService.js`: Local Bill validation (`LOCAL` Customer Company required), creation, safe revision handling (`issued_snapshot_json` preserved on `ISSUED` bills with `revision_history`), and soft deletion without altering companies, trips, or reusing invoice numbers.
  - `src/services/billing/monthlyBillService.js`: Inclusive date-range Daily Trips retrieval for active `MONTHLY` companies, previously-billed trip identification via `bill_trip_links` (allowing multi-bill linking without mutating trips/payments), supporting-page pagination (`paginateSupportingTrips`), safe revision handling, and soft deletion.
  - `src/services/folders/folderService.js`: Reuses `bill_folders` and moves bills to `Unfiled` (`folder_id: null`) on folder deletion.
- **Stage 4 — Client-Side Offline PDF Generation (`src/services/pdf/`)**:
  - `src/services/pdf/pdfFontLoader.js`: Loads bundled local `@expo-google-fonts/noto-sans` Regular & Bold `.ttf` font files cached offline by the Service Worker (ensuring proper `₹` U+20B9 Rupee symbol rendering across Windows and Android without CDN requests).
  - `src/services/pdf/pdfEngine.js`: A4 portrait `jsPDF` + `jspdf-autotable` wrapper with background colour fill (`#FFFFFF` default) and aspect-ratio-safe PNG/JPEG image helper for company logo and optional Proprietor Stamp & Signature.
  - `src/services/pdf/billPdfService.js`: Generates immutable snapshot-based Local Bill PDFs (`Nikhil_Transports_Local_Invoice_<INVOICE>.pdf`) and Monthly Bill PDFs (`Nikhil_Transports_Monthly_Invoice_<INVOICE>.pdf`) with Page 1 main invoice, auto-paginated Page 2+ Supporting Trip Details, continuous serial numbering, manual Previous Balance (empty = `0`), and exclusion of billing Start/End Dates on Monthly PDFs.
- **UI**:
  - `src/components/invoicePreview.js`: Shared A4 portrait black-and-white ruled invoice renderer supporting live background colour preview (`#FFFFFF` default), optional combined Proprietor Stamp & Signature PNG, and Monthly Bill Page 1 + paginated Supporting Trip-Detail Pages (Page 2 onwards).
  - `src/pages/billManagementPage.js` (`#/bills`): Bill statistics, Local Bills & Monthly Bills search/filter tables, and multi-page View (with Original vs Revision toggle + Download PDF), PDF, Move, Edit, and Delete actions.
  - `src/pages/allBillsPage.js` (`#/all-bills`): Unified cross-folder search and filter page across all Local and Monthly Bills by Invoice No., Company Name/ID/GSTIN, Bill Type, Company, Status, Folder/Unfiled, and Invoice Date range, with combined totals and bulk Move support.
  - `src/pages/foldersPage.js` (`#/folders`): Folder management dashboard (`My Folders`) supporting folder creation, renaming, safe deletion (relocating bills to `Unfiled`), folder-wise Local & Monthly Bill listing, and single/bulk bill relocation.
  - `src/components/billViewModal.js`: Shared bill preview modal (Original vs Revision + Download PDF), Move-to-Folder modal, and confirmation-guarded deletion helper.
  - `src/pages/localBillPage.js` (`#/local-bill`): Local Bill creation/editing screen with searchable `LOCAL` company dropdown (`COM-XXX | Name`), inline `+ Add New Company`, Vehicle Master suggestions, manual transportation rows, live A4 preview, and saved-bill PDF download.
  - `src/pages/monthlyBillPage.js` (`#/monthly-bill`): Monthly Bill creation/editing screen with searchable `MONTHLY` company dropdown (`COM-XXX | Name`), inclusive Start/End Date trip retrieval, previously-billed indicators, Page 1 service description & optional Vehicle Master auto-fill, live multi-page preview, and saved-bill PDF download.

### PWA layer
Service worker caches only the app shell and safe static assets (including lazy PDF chunks and local Noto Sans `.ttf` fonts). Do not cache sensitive generated bills/backups in a public/shared cache by default. Includes offline fetch fallback responses, non-destructive IndexedDB health checks (`checkDatabaseHealth`), SHA-256 asset verification, and graceful offline update handling (`swRegister.js`).

## 5. Data and transaction rules

- Use UUIDs for primary identifiers.
- Store dates in a consistent canonical format; keep business date separate from creation/update timestamps.
- Store money as integer paise or use a rigorously consistent decimal representation.
- Use IndexedDB transactions for related writes.
- Recalculate derived totals from source rows or maintain them with tested recalculation logic.
- Store invoice snapshots independently of later mutable trip records.
- Preserve historical company/vehicle labels on trip rows.
- Use soft deletion/change journal where needed for audit and historical backup reconstruction.

## 6. Backup architecture

```text
IndexedDB + local assets/PDFs
          |
          v
Backup snapshot builder (cutoff + scope)
          |
          v
Manifest + data + files
          |
          v
Password-based archive encryption
          |
          v
SHA-256 checksum and verification
          |
          v
Local backup file + Backup History
          |
          v
User manually uploads to private Telegram channel
```

### Manifest minimum
- Application/product identifier and backup format version
- Backup UUID
- Backup type
- Scheduled backup date
- Actual generated timestamp
- Scope/period start and end
- Parent/base backup IDs for incremental archives
- Change cursor/sequence range
- Record counts by entity
- Asset/file list and sizes
- Schema version
- Encryption format/parameters (never the password/key)
- SHA-256 checksum (stored externally or in a clearly defined non-recursive scheme)

### Incremental correctness
Incrementals need a durable change journal with monotonic sequence/cursor and tombstones. Failed backup attempts must not advance the last-successful cursor. Consolidated fulls must be independently restorable for their declared scope. Historical cutoff reconstruction must account for late edits and deletions.

## 7. Security

- Use a reviewed library/standard for authenticated password-based encryption. Do not invent cryptography.
- Use a strong key derivation function supported by the selected format/library, with per-archive random salt and secure parameters. The user's password remains the same; derived encryption keys/salts may differ per archive.
- Never store the password in plaintext.
- Validate archive contents before importing.
- Protect against path traversal/zip-slip during extraction.
- Limit archive sizes and validate file types.
- Restore into staging and swap only after validation.
- Never log secrets.

## 8. PWA constraints

- PWA offline support requires secure context (normally HTTPS for deployed origin; localhost is accepted for development).
- IndexedDB storage is browser-managed and may be cleared/evicted.
- Request persistent storage where supported and show quota/usage.
- Browser download/share behaviour differs by platform; test Windows and Android.
- PWA scheduled work is not guaranteed while fully closed. Check schedule on launch and while active. A native/OS scheduler is a separate approved enhancement.

## 9. Future sync compatibility (not implemented)

Keep UUIDs, created/updated timestamps, versions, soft-delete markers, and repository boundaries. Do not add API calls or cloud credentials in Version 1. Future sync can later add a transport adapter and conflict-resolution layer without coupling billing calculations to the network.
