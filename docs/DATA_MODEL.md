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
- id
- bill_type (`LOCAL` / `MONTHLY`)
- invoice_number
- invoice_date
- customer/company details snapshot
- folder_id (nullable for Unfiled)
- previous_balance_paise
- current_bill_amount_paise
- total_amount_paise
- amount_in_words_snapshot
- generated_pdf_asset_id (or managed file reference)
- issued_snapshot_json / immutable snapshot reference
- created_at
- updated_at

### bill_line_items
- id
- bill_id
- serial_number
- line_date
- particulars
- vehicle_type
- vehicle_number
- amount_paise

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
