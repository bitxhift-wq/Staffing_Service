-- SMRIKAAM WORKFORCE — Additive Frappe CRM Sync Columns (Migration 002)
-- Safe & repeatable: never drops or modifies existing data.

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS crm_sync_status VARCHAR(24) NOT NULL DEFAULT 'not_applicable'
    CHECK (crm_sync_status IN ('not_applicable', 'pending', 'synced', 'failed')),
  ADD COLUMN IF NOT EXISTS crm_reference_id VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS crm_sync_error TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS crm_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS crm_retry_count INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_applications_crm_sync_status
  ON applications (crm_sync_status)
  WHERE crm_sync_status IN ('pending', 'failed');

ALTER TABLE resumes
  ADD COLUMN IF NOT EXISTS frappe_file_url TEXT NOT NULL DEFAULT '';
