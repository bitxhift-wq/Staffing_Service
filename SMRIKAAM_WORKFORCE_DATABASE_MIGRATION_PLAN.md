# SMRIKAAM WORKFORCE — Database Migration Plan

**Date:** 2026-12-24  
**Tracking Table:** `public.schema_migrations` (`id VARCHAR(255) PRIMARY KEY`, `applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`)

---

## Ordered Migrations (All Tested Idempotent on Isolated PG 17)

1. `001_initial_schema.sql` — Core tables (`roles`, `permissions`, `admin_users`, `admin_user_roles`, `role_permissions`, `sessions`, `job_categories`, `jobs`, `candidates`, `resumes`, `applications`, `cms_pages`, `cms_sections`, `media_assets`, `audit_logs`) and `set_updated_at()` triggers.
2. `002_frappe_crm_sync.sql` — Additive CRM columns on `applications` and `frappe_file_url` on `resumes`.
3. `003_enquiries_and_application_fields.sql` — Additive 8 columns on `applications` + new `enquiries` table, indexes, and trigger.
4. `004_jobs_extended_fields.sql` — Additive 19 columns on `jobs`, `job_ref_id` backfill where empty, expanded `jobs_status_check` including `'pending_approval'`, and `idx_jobs_featured`.

---

## Controlled Production Execution Procedure (Do NOT Execute Without Approval)

1. **Read-only pre-check:** Run the `SELECT` queries in `PRODUCTION_DB_MIGRATION_VERIFICATION.md` in Neon SQL console. Record existing `schema_migrations` rows and counts for `applications`, `candidates`, `resumes`, `jobs`, `enquiries` (if present).
2. **Backup:** Create a named Neon branch / snapshot backup of the production database before running any migration.
3. **Dry run (optional but recommended):** Restore/branch production in Neon and run `npm --prefix backend run migrate` against the branch first.
4. **Apply additive migrations:**
   ```bash
   cd backend
   DATABASE_URL="<production-neon-url>" npm run migrate
   ```
   (Each file executes inside its own `BEGIN`/`COMMIT` transaction and rolls back automatically on error.)
5. **Post-migration verification:** Re-run the read-only `SELECT` checks from `PRODUCTION_DB_MIGRATION_VERIFICATION.md` and confirm:
   - All 4 IDs exist in `public.schema_migrations`.
   - Zero missing columns on `applications`, `enquiries`, `jobs`.
   - Pre-migration and post-migration row counts match identically.
6. **Rollback plan:** If an error occurs, the failing migration rolls back automatically. For any post-migration issue, restore from the Neon branch/snapshot created in Step 2 (all 4 migrations are additive and non-destructive; never run `DROP TABLE` or `TRUNCATE`).
