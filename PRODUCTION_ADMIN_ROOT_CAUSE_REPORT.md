# SMRIKAAM WORKFORCE — Production Admin Root Cause Report

**Date:** 2026-12-24  
**Affected Production Views:** `/admin/applications` and `/admin/enquiries` (both displaying empty data and `Internal server error`)

---

## Executive Summary

The production backend **is online and connected to PostgreSQL** (verified live: `GET https://api.smrikaamworkforce.com/api/health` → `200`, `database: "connected"`, `latencyMs: 2`; `GET https://smrikaam-workforce-backend.onrender.com/api/health` → `200`, `database: "connected"`, `latencyMs: 2`).

CORS preflight from `https://www.smrikaamworkforce.com` to `https://api.smrikaamworkforce.com/api/admin/applications` returns **`204`** with `Access-Control-Allow-Origin: https://www.smrikaamworkforce.com` and `Access-Control-Allow-Credentials: true`. Authentication returns **`401 UNAUTHORIZED`** cleanly on every unauthenticated `/api/admin/*` route.

Therefore, **this is NOT a database outage, NOT a CORS block, and NOT a broken auth middleware**.

---

## Primary Root Causes Identified

### 1. Pending Production Database Migrations (Causes `500 Internal server error`)

Commit `5e6f3fe` (deployed to Render) added `backend/database/migrations/003_enquiries_and_application_fields.sql` and immediately updated backend SQL queries to depend on it:

- **`GET /api/admin/applications`** (`backend/src/modules/applications/applications.routes.ts`) explicitly selects:
  - Migration `003` columns: `current_location`, `preferred_function`, `preferred_industry`, `current_employer`, `current_ctc`, `expected_ctc`, `notice_period`, `consent_privacy`.
  - Migration `002` columns: `crm_sync_status`, `crm_reference_id`, `crm_sync_error`, `crm_synced_at`, `crm_retry_count`.
  - If migration `003` (or `002`) has **not** been applied to the production Neon database, PostgreSQL throws `42703: column a.<col> does not exist`.
- **`GET /api/admin/enquiries`** (`backend/src/modules/enquiries/enquiries.routes.ts`) queries `FROM enquiries` directly.
  - If migration `003` has **not** been applied to production, PostgreSQL throws `42P01: relation "enquiries" does not exist`.
- **Why Dashboard did NOT crash:** `GET /api/admin/dashboard` wrapped the `enquiries` query in `.catch(() => ({ rows: [{ total: '0', pending: '0' }] }))`, silently hiding the missing table and showing `0` enquiries!
- **Why the UI showed generic `Internal server error.`:** Before our fix, `error.middleware.ts` turned all non-`23505`/`22P02` PostgreSQL errors (including `42P01` and `42703`) in production into `500 { "error": "Internal server error.", "code": "INTERNAL_ERROR" }`.

### 2. Local Uncommitted Contract Fixes Not Yet Deployed to Render

Comparing `HEAD` (`fd125f7`) / commit `5e6f3fe` against the local working tree reveals:
- In deployed `5e6f3fe`, `GET /api/admin/applications` did **not** return `jobs`, `admins`, `applicationRef`, `totalExperience`, `fullName`, `email`, `phone`, `resumePublicId`, `resumeName`, `resumeSize`, or `notesHistory` expected by `RecruitmentView.tsx`.
- In deployed `5e6f3fe`, `GET /api/admin/enquiries` did **not** return `referenceId`, `admins`, `assignedTo`, `assignedToName`, or `notesHistory` expected by `EnquiriesView.tsx`, and lacked `PUT /api/admin/enquiries/:id` and `GET /api/admin/enquiries/export`.
- In `MediaLibraryView.tsx` vs `media.routes.ts`, the backend returned `{ media }` while the frontend read `res.assets` (fixed locally in this session).

### 3. Production Data Presence (What We Could vs. Could Not Verify)

| Evidence | Source | Finding |
|---|---|---|
| Live DB connectivity | `GET https://api.smrikaamworkforce.com/api/health` | `200`, `database: "connected"`, `latencyMs: 2` |
| Admin user exists | `GET https://api.smrikaamworkforce.com/api/admin/auth/setup-status` | `200`, `needsSetup: false` |
| Public published jobs | `GET https://api.smrikaamworkforce.com/api/public/jobs` | `200`, `total: 0` |
| Public published pages | `GET https://api.smrikaamworkforce.com/api/public/bootstrap` | `200`, `pages: []` |
| Production `applications` & `enquiries` rows | Requires authenticated prod session or Neon SQL console | **Unverified / Do NOT assume empty** |
| Production `schema_migrations` table | Requires Neon SQL console / Render logs | **Unverified — inspect before deploying** |

---

## Exact Read-Only Operator Verification Steps (Neon SQL Console)

Run these **read-only** queries in your production Neon SQL console to confirm exact schema and row counts (never run `DROP`, `TRUNCATE`, or `seed`):

```sql
SELECT id, applied_at FROM schema_migrations ORDER BY id;
SELECT column_name FROM information_schema.columns WHERE table_name = 'applications' ORDER BY ordinal_position;
SELECT to_regclass('public.enquiries') AS enquiries_table;
SELECT COUNT(*) AS applications_count FROM applications;
SELECT COUNT(*) AS candidates_count FROM candidates;
SELECT COUNT(*) AS resumes_count FROM resumes;
```

If `003_enquiries_and_application_fields.sql` (or `002_frappe_crm_sync.sql` / `004_jobs_extended_fields.sql`) is missing from `schema_migrations`, take a Neon branch/snapshot backup first, then apply the missing additive migration(s) strictly with `npm run migrate` against production.

---

## Frappe CRM Separation Note

Frappe CRM (`https://smrikaam-crm.nvi.frappe.cloud`) is separate from Workforce PostgreSQL reads. `backend/render.yaml` sets `FRAPPE_SYNC_ENABLED: "false"`. Frappe sync failures are caught during `POST /api/public/applications` and recorded in `applications.crm_sync_status = 'failed'`; they **do not** cause `GET /api/admin/applications` or `GET /api/admin/enquiries` to return `500`.
