# Nikhil Transports — Phase 7 Progress Tracker

- **Base Commit**: `a6bdaff` (Phase 6 verified)
- **Active Phase**: Phase 7 – Backup & Restore + Restore/Daily-Trip/PDF Fixes
- **Status**: Completed & Verified

## Completed Tasks
- [x] **Task 1 — Backup Restore Fix (`backupService.js`, `backupRestorePage.js`, `modal.js`)**:
  - Handled UTF-8 BOM / `Blob` / `File` / `ArrayBuffer` inputs and cross-realm `asset_blobs` serialization (`serializeStoreRecordAsync`).
  - Fixed incremental restore `ConstraintError` on unique indexes (`companies.by_code`, `vehicles.by_number`, `bills.by_invoice_number`, `bill_trip_links.by_bill_trip`).
  - Synchronized restore against in-flight launch schedule checks, ensured `invoice_sequences.default` on empty-sequence full restores, honored `openModal.onClose`, broadened file picker `accept`, added password modal prompt fallback, and added persistent inline restore feedback.
- [x] **Task 2 — Daily Trips Monthly Payment Hiding (`components.css`, `dailyTripsPage.js`)**:
  - Fixed CSS cascade where `.form-grid { display: grid }` and `.form-field { display: flex }` overrode `[hidden]` by adding `[hidden] { display: none !important; }` and explicitly hiding/disabling/resetting payment controls for `MONTHLY` companies.
- [x] **Task 3 — Monthly Bill PDF Supporting Pages (`billPdfService.js`, `invoicePreview.js`)**:
  - Removed `Customer: ...`, `Monthly Trip Annex (Informational Details)`, and `Total Supporting Trips: ... (Details only — included on Page 1)` from Page 2+.
  - Fixed trip date lookup to read `trip_entry_date_snapshot` (official trip Entry Date saved in `bill_trip_links`) so every listed supporting trip displays its official Entry Date across all pages instead of `—` or created/updated timestamps.
- [x] **GitHub Pages 404 Fix (`.github/workflows/deploy.yml`, `vite.config.js`, `tests/unit/pwaBuildCompatibility.test.js`)**:
  - Added `.github/workflows/deploy.yml` to run `npm ci`, `npm run build`, verify `dist/index.html`, upload `dist/` via `actions/upload-pages-artifact@v3`, and deploy via `actions/deploy-pages@v4`.
  - Updated `vite.config.js` `base` to `'/Nikhil_Transports/'` and aligned `pwaPrecacheManifestPlugin()` + `pwaBuildCompatibility.test.js`.
- [x] Added regression tests and verified `npm test` + `npm run build`.
