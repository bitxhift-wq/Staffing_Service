-- SMRIKAAM WORKFORCE — Additive Enquiries Table & Extended Application Fields (Migration 003)
-- Safe & repeatable: never drops or modifies existing data.
-- DO NOT run automatically in production without explicit approval.

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS current_location VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS preferred_function VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS preferred_industry VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS current_employer VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS current_ctc VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expected_ctc VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS notice_period VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS consent_privacy BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(160) NOT NULL,
  company_name VARCHAR(200) NOT NULL DEFAULT '',
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(40) NOT NULL DEFAULT '',
  hiring_model VARCHAR(120) NOT NULL DEFAULT '',
  required_skills TEXT NOT NULL DEFAULT '',
  positions VARCHAR(40) NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  source VARCHAR(80) NOT NULL DEFAULT 'shortlist_form',
  status VARCHAR(32) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewing', 'contacted', 'closed')),
  submitted_ip VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON enquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries (status);

DROP TRIGGER IF EXISTS trg_enquiries_updated_at ON enquiries;
CREATE TRIGGER trg_enquiries_updated_at
  BEFORE UPDATE ON enquiries
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
