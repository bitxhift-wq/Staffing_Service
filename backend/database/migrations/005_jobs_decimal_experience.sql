-- SMRIKAAM WORKFORCE — Allow decimal experience values (Migration 005)
-- Supports values such as 0.5 (6 months), 1.5, 2.5, etc.
-- Safe & repeatable: preserves all existing whole-number job records.

ALTER TABLE jobs
  ALTER COLUMN experience_min TYPE NUMERIC(5, 1) USING experience_min::NUMERIC(5, 1),
  ALTER COLUMN experience_max TYPE NUMERIC(5, 1) USING experience_max::NUMERIC(5, 1);

ALTER TABLE jobs
  ALTER COLUMN experience_min SET DEFAULT 0,
  ALTER COLUMN experience_max SET DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.jobs'::regclass
      AND conname = 'jobs_experience_nonnegative_check'
  ) THEN
    ALTER TABLE jobs
      ADD CONSTRAINT jobs_experience_nonnegative_check
      CHECK (experience_min >= 0 AND experience_max >= 0);
  END IF;
END;
$$;
