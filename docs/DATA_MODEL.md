# Data Model — Logical Design

This is a logical model, not a final IndexedDB schema. The agent must inspect requirements and propose indexes/constraints before implementation. Use UUID primary keys and schema migrations.

## Core entities

### business_profile
- id (`"default"` singleton)
- business_name
- mobile_number
- contact_details
- address
- gstin
- bank_name
- account_holder_name
- account_number
- ifsc_code
- gpay_upi_number
- other_payment_details
- bank_details (derived summary string for compatibility)
- payment_details (derived summary string for compatibility)
- logo_asset_id (references `assets.id`, nullable)
- proprietor_stamp_signature_asset_id (references `assets.id`, nullable)
- version
- deleted_at
- created_at
- updated_at

### companies
- id (UUID)
- company_code (unique, e.g. COM-001)
- name
- contact_person
- mobile
- address
- gstin (optional 15-character GSTIN)
- company_type (`LOCAL` / `MONTHLY`)
- is_active
- created_at
- updated_at

### vehicles
- id (UUID)
- vehicle_type
- vehicle_number
- vehicle_number_normalized (unique uppercase stripped of spaces/hyphens)
- is_active
- version
- deleted_at
- created_at
- updated_at

### daily_trip_files
- id (UUID)
- entry_date (canonical `YYYY-MM-DD` business date)
- entry_year (integer derived from `entry_date`)
- entry_month (integer `1..12` derived from `entry_date`)
- file_name
- version
- deleted_at
- created_at
- updated_at

### trips
- id (UUID)
- daily_trip_file_id
- entry_date (denormalized from parent file and updated transactionally on file relocation)
- serial_number
- vehicle_id
- vehicle_type_snapshot
- vehicle_number_snapshot
- company_id
- company_code_snapshot
- company_name_snapshot
- company_type_snapshot
- particulars (optional notes/route details)
- charges_paise
- paid_amount_paise (cached sum of `trip_payments` for `LOCAL` trips; `0` for `MONTHLY`)
- last_payment_method (`CASH` / `UPI` / `null`)
- payment_state (`PENDING` / `PARTIALLY_PAID` / `PAID` / `NOT_APPLICABLE`)
- version
- deleted_at
- created_at
- updated_at

### trip_payments
- id (UUID)
- trip_id
- payment_date (canonical `YYYY-MM-DD` receipt date, independent of trip `entry_date`)
- payment_method (`CASH` / `UPI`)
- amount_received_paise
- notes (optional payment reference)
- version
- deleted_at
- created_at
- updated_at

### bills
- id (UUID)
- bill_type (`LOCAL` / `MONTHLY`)
- bill_name (optional display/search label)
- invoice_number (unique, continuous sequence with configurable prefix)
- invoice_date (`YYYY-MM-DD`)
- company_id (references `companies.id`; required for Local Bills & Monthly Bills)
- company_code_snapshot
- company_name_snapshot
- company_contact_person_snapshot
- company_gstin_snapshot
- receiver_name
- receiver_address
- receiver_contact
- folder_id (nullable for Unfiled; references `bill_folders.id`)
- period_start (nullable `YYYY-MM-DD`, Monthly Bill inclusive billing start date)
- period_end (nullable `YYYY-MM-DD`, Monthly Bill inclusive billing end date)
- main_row_date (Monthly Bill Page 1 service date)
- main_row_particulars (Monthly Bill Page 1 informational description; does not add to total)
- trip_count_snapshot (integer count of linked trips for Monthly Bills)
- previous_balance_paise
- current_bill_amount_paise
- total_amount_paise
- amount_in_words_snapshot
- bill_status (`DRAFT` / `ISSUED` / `CANCELLED`)
- include_proprietor_stamp (boolean)
- background_color (default `#FFFFFF`)
- generated_pdf_asset_id (references `assets.id`, nullable)
- revision_number (integer; `0` on initial issue, incremented on explicit revisions)
- revision_history (array of `{ revision_number, revised_at, correction_reason, snapshot }`)
- issued_snapshot_json (immutable original issued snapshot of business profile, bank/GSTIN, logo/stamp metadata, receiver/company, design defaults, amounts, and transportation items)
- active_snapshot_json (latest active snapshot including any explicit revisions)
- last_modified_device_id
- version
- deleted_at
- created_at
- updated_at

### bill_line_items
- id (UUID)
- bill_id (indexed `by_bill_id` and `by_bill_sr`)
- serial_number
- line_date
- particulars
- vehicle_type
- vehicle_number
- amount_paise
- version
- deleted_at
- created_at
- updated_at

### bill_trip_links *(Added in IndexedDB v2)*
- id (UUID)
- bill_id (indexed `by_bill_id`)
- trip_id (indexed `by_trip_id`; same trip may link to multiple Monthly Bills)
- daily_trip_file_id
- serial_number
- trip_entry_date_snapshot
- particulars_snapshot
- vehicle_type_snapshot
- vehicle_number_snapshot
- charges_paise_snapshot
- version
- deleted_at
- created_at
- updated_at
- Unique composite index `by_bill_trip` (`[bill_id, trip_id]`) prevents linking the same trip twice to the same bill without mutating original `trips` or `trip_payments` records.

### invoice_sequences *(Added in IndexedDB v2)*
- id (`"default"` singleton per device database)
- device_id
- prefix (configurable in Settings, e.g. `NT-`, `NT-PC-`)
- next_number (continuous integer counter; never resets on calendar year change)
- pad_length (configurable zero-padding digits)
- reset_policy (`"NEVER"`)
- last_issued_invoice_number
- last_issued_at
- version
- deleted_at
- created_at
- updated_at

### monthly_bill_trip_snapshots
- id
- bill_id
- source_trip_id
- trip_date
- particulars_snapshot
- vehicle_type_snapshot
- vehicle_number_snapshot
- amount_paise

### bill_folders
- id
- name
- created_at
- updated_at

### assets
- id (UUID)
- asset_type (`LOGO` / `STAMP_SIGNATURE` / `BILL_PDF` / `ATTACHMENT`)
- file_name
- mime_type
- size_bytes
- checksum_sha256
- version
- deleted_at (metadata soft-deleted on replace/remove; blob retained for historical bills & cutoff backups)
- created_at
- updated_at

### asset_blobs
- asset_id (references `assets.id`)
- data (`Uint8Array` / `ArrayBuffer` binary payload stored in IndexedDB)
- created_at

### app_settings
- key
- value
- updated_at

### backup_history
- id
- backup_type
- scheduled_backup_date
- period_start
- period_end
- created_at
- parent_backup_id
- base_backup_id
- change_cursor_from
- change_cursor_to
- file_name
- file_size
- checksum_sha256
- local_storage_reference
- downloaded_at
- telegram_status
- telegram_reference
- verification_status
- restore_test_status

### change_journal
- sequence (monotonic per device database)
- entity_type
- entity_id
- operation (`INSERT` / `UPDATE` / `DELETE`)
- before_image or reversible change data as needed
- after_image or changed fields as needed
- changed_at
- schema_version

## Important design notes

1. `entry_date` is the trip business date; `created_at` is when entered.
2. Payment date is separate from trip date.
3. Preserve company and vehicle snapshots on trips.
4. Monthly bill supporting rows must be snapshotted at invoice generation.
5. Use integer paise for money, not floating-point.
6. Use soft deletion/change journal as needed for historical backup reconstruction.
7. Company codes and invoice numbers need uniqueness rules within the device.
8. Folder deletion must not delete bills.
9. Do not finalize field types/indexes until the agent presents a schema proposal and tests query patterns.
10. The exact representation of generated files in IndexedDB vs OPFS/other browser storage must be evaluated for cross-browser compatibility and backup completeness.
11. **Implemented Asset Storage & Relationships (Phase 2):** Binary assets (`LOGO`, `STAMP_SIGNATURE`, and future `BILL_PDF`) are stored in IndexedDB (`assets` metadata + separate `asset_blobs` binary store) for universal cross-browser compatibility across Windows and Android. `business_profile.logo_asset_id` and `business_profile.proprietor_stamp_signature_asset_id` reference immutable `assets.id` records; replacing or removing an image soft-deletes only the old `assets` metadata while retaining `asset_blobs` so issued bill snapshots and historical cutoff backups continue to resolve accurately.
12. **Bill Management Foundation & IndexedDB v2 Migration (Phase 4 Stage 1):** Added `v002_billing_foundation.js` upgrading `nikhil_transports_db` to `DB_VERSION = 2`. Added `bill_trip_links` (allowing many-to-many Monthly Bill ↔ Daily Trip links with snapshots without altering original `trips` or `trip_payments`), `invoice_sequences` (continuous non-resetting device sequence synced with `app_settings.invoice_sequence` and collision-checked against `bills.by_invoice_number`), and additional indexes on `bills` (`by_status`, `by_created_at`, `by_deleted`) and `bill_line_items` (`by_bill_id`).
