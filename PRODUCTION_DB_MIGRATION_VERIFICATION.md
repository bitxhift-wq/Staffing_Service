# SMRIKAAM WORKFORCE — Production Database Migration Verification

**Date:** 2026-12-24  
**Project:** `C:\staff\Staffing_Service`  
**Mode:** Strictly read-only (no `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `DROP`, `TRUNCATE`, or migration commands executed against production).

---

## 1. Migration Runner & Tracking Table (from codebase)

Inspected from [migrate.ts](file:///C:/staff/Staffing_Service/backend/database/migrate.ts):

- **Tracking table:** `public.schema_migrations`
- **Schema:**
  ```sql
  id VARCHAR(255) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  ```
- **Execution order (alphabetical `.sql` files in `backend/database/migrations/`):**
  1. `001_initial_schema.sql`
  2. `002_frappe_crm_sync.sql`
  3. `003_enquiries_and_application_fields.sql`
  4. `004_jobs_extended_fields.sql`
- **Transaction safety:** Each migration file runs inside its own `BEGIN` / `COMMIT` transaction and rolls back on error.

---

## 2. Verification Classification Matrix

| Check | Scope | Classification | Evidence / Reason |
|---|---|---|---|
| Migration runner integrity (`migrate.ts`) | Codebase | **VERIFIED PASS** | Ordered, idempotent, transactional, records into `schema_migrations` |
| Isolated local DB migrations `001`–`004` | Local Docker (`127.0.0.1:5433`) | **VERIFIED PASS** | All 4 migrations applied and verified in prior step |
| Production DB connectivity | `https://api.smrikaamworkforce.com/api/health` | **VERIFIED PASS** | `200`, `{"ok":true,"service":"smrikaam-workforce-backend","database":"connected","latencyMs":2}` |
| Production Render URL connectivity | `https://smrikaam-workforce-backend.onrender.com/api/health` | **VERIFIED PASS** | `200`, `{"ok":true,"database":"connected","latencyMs":2}` |
| Production `admin_users` exists | `GET /api/admin/auth/setup-status` | **VERIFIED PASS** | `200`, `{"needsSetup":false,"setupTokenRequired":false}` |
| Production `jobs` table readable (public) | `GET /api/public/jobs` | **VERIFIED PASS** | `200`, `{"jobs":[],"total":0,"page":1,"pageSize":20}` |
| Production `schema_migrations` rows (`001`–`004`) | Production Neon PostgreSQL | **BLOCKED** | No production PostgreSQL read credentials available in this environment |
| Production `applications` columns (`001`, `002`, `003`) | Production Neon PostgreSQL | **BLOCKED** | Cannot query `information_schema.columns` without production DB access |
| Production `enquiries` table & columns (`003`) | Production Neon PostgreSQL | **BLOCKED** | Cannot query `information_schema.columns` without production DB access |
| Production indexes, constraints & FK validity | Production Neon PostgreSQL | **BLOCKED** | Cannot query `pg_indexes` / `pg_constraint` without production DB access |
| `GET /api/admin/applications` (authenticated) | Production API | **BLOCKED** | No authorized production admin session cookie available (unauth probe: `401 UNAUTHORIZED`) |
| `GET /api/admin/enquiries` (authenticated) | Production API | **BLOCKED** | No authorized production admin session cookie available (unauth probe: `401 UNAUTHORIZED`) |
| `GET /api/admin/dashboard` (authenticated) | Production API | **BLOCKED** | No authorized production admin session cookie available (unauth probe: `401 UNAUTHORIZED`) |
| `GET /api/admin/media` (authenticated) | Production API | **BLOCKED** | No authorized production admin session cookie available (unauth probe: `401 UNAUTHORIZED`) |
| Local `error.middleware.ts` schema-mismatch handling | Local codebase | **VERIFIED PASS** | Now returns sanitized `503 SCHEMA_MIGRATION_REQUIRED` for `42P01`/`42703` instead of opaque `500` |

> **Why we do NOT assume migrations are missing:** Because `GET /api/public/jobs` and `GET /api/admin/auth/setup-status` returned `200`, migration `001` is clearly present (and `004` is likely present because `publicJobsRouter` selects `job_ref_id`, `industry`, `is_featured`, etc. — returning `200` with `total: 0`!). However, `applications` (migrations `002` + `003`) and `enquiries` (migration `003`) cannot be confirmed until the read-only SQL below is run in Neon.

---

## 3. Ready-to-Run Read-Only SQL Checks (Production Neon SQL Console)

Paste and execute **only these `SELECT` statements** in your production Neon SQL console:

### 3.1 Confirm migrations `001`, `002`, `003`, `004` are recorded
```sql
SELECT id, applied_at
FROM public.schema_migrations
ORDER BY id;
```

### 3.2 Confirm `applications` contains every column referenced by `applications.routes.ts`
```sql
WITH expected(col) AS (
  VALUES
    ('id'), ('job_id'), ('candidate_id'), ('resume_id'),
    ('experience'), ('cover_note'), ('status'), ('internal_notes'),
    ('submitted_ip'), ('created_at'), ('updated_at'),
    -- Migration 002
    ('crm_sync_status'), ('crm_reference_id'), ('crm_sync_error'),
    ('crm_synced_at'), ('crm_retry_count'),
    -- Migration 003
    ('current_location'), ('preferred_function'), ('preferred_industry'),
    ('current_employer'), ('current_ctc'), ('expected_ctc'),
    ('notice_period'), ('consent_privacy')
)
SELECT
  e.col AS expected_column,
  CASE WHEN c.column_name IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END AS status,
  c.data_type
FROM expected e
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = 'applications'
 AND c.column_name = e.col
ORDER BY status DESC, e.col;
```

### 3.3 Confirm `enquiries` exists with all columns referenced by `enquiries.routes.ts`
```sql
SELECT to_regclass('public.enquiries') AS enquiries_table;

WITH expected(col) AS (
  VALUES
    ('id'), ('full_name'), ('company_name'), ('email'), ('phone'),
    ('hiring_model'), ('required_skills'), ('positions'), ('details'),
    ('source'), ('status'), ('submitted_ip'), ('created_at'), ('updated_at')
)
SELECT
  e.col AS expected_column,
  CASE WHEN c.column_name IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END AS status,
  c.data_type
FROM expected e
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = 'enquiries'
 AND c.column_name = e.col
ORDER BY status DESC, e.col;
```

### 3.4 Confirm required indexes & constraints
```sql
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('applications', 'enquiries', 'jobs', 'resumes', 'admin_users', 'sessions')
ORDER BY tablename, indexname;

SELECT conrelid::regclass AS table_name, conname, contype, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN (
  'public.applications'::regclass,
  'public.jobs'::regclass,
  'public.resumes'::regclass,
  'public.admin_user_roles'::regclass
)
ORDER BY table_name, contype, conname;
```

### 3.5 Confirm `admin_users` / `roles` / `jobs` / `applications` relationships & orphan check (counts only — zero PII)
```sql
SELECT
  (SELECT COUNT(*) FROM public.admin_users WHERE is_active = TRUE) AS active_admins,
  (SELECT COUNT(*) FROM public.roles) AS total_roles,
  (SELECT COUNT(*) FROM public.permissions) AS total_permissions,
  (SELECT COUNT(*) FROM public.jobs WHERE deleted_at IS NULL) AS active_jobs,
  (SELECT COUNT(*) FROM public.applications) AS total_applications,
  (SELECT COUNT(*) FROM public.candidates) AS total_candidates,
  (SELECT COUNT(*) FROM public.resumes) AS total_resumes,
  (SELECT COUNT(*) FROM public.applications a LEFT JOIN public.candidates c ON c.id = a.candidate_id WHERE c.id IS NULL) AS orphan_apps_missing_candidate,
  (SELECT COUNT(*) FROM public.applications a LEFT JOIN public.jobs j ON j.id = a.job_id WHERE a.job_id IS NOT NULL AND j.id IS NULL) AS orphan_apps_missing_job,
  (SELECT COUNT(*) FROM public.applications a LEFT JOIN public.resumes r ON r.id = a.resume_id WHERE a.resume_id IS NOT NULL AND r.id IS NULL) AS orphan_apps_missing_resume,
  (SELECT COUNT(*) FROM public.jobs j LEFT JOIN public.admin_users u ON u.id = j.created_by WHERE j.created_by IS NOT NULL AND u.id IS NULL) AS orphan_jobs_missing_creator;
```

---

## 4. Note on Existing Local Fixes

All previously implemented local fixes remain intact and uncommitted (no files overwritten, no production migrations run, no deployments performed).
