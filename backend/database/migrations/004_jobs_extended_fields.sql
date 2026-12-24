-- SMRIKAAM WORKFORCE — Additive Extended Job Requisition Fields (Migration 004)
-- Safe & repeatable: never drops or truncates existing data.
-- DO NOT run automatically in production without explicit approval.

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS job_ref_id VARCHAR(64) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS summary TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_html TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS client_name VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_client_confidential BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS industry VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS country VARCHAR(120) NOT NULL DEFAULT 'India',
  ADD COLUMN IF NOT EXISTS experience_min INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS experience_max INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS salary_min NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS salary_max NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS salary_currency VARCHAR(12) NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS qualifications TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS openings_count INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS work_mode VARCHAR(60) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shift_timing VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS seo_title VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS seo_description TEXT NOT NULL DEFAULT '';

-- Backfill job_ref_id for existing rows where empty (non-destructive)
UPDATE jobs
SET job_ref_id = UPPER(SUBSTRING(id::text FROM 1 FOR 8))
WHERE job_ref_id = '';

-- Expand status CHECK constraint safely to include 'pending_approval'
DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  WHERE t.relname = 'jobs'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%status%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE jobs DROP CONSTRAINT %I', constraint_name);
  END IF;

  ALTER TABLE jobs
    ADD CONSTRAINT jobs_status_check
    CHECK (status IN ('draft', 'pending_approval', 'published', 'closed', 'archived'));
END;
$$;

CREATE INDEX IF NOT EXISTS idx_jobs_featured
  ON jobs (is_featured, published_at DESC)
  WHERE status = 'published' AND deleted_at IS NULL;
