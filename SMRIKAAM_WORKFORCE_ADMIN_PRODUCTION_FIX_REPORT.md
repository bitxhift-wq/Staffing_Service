# SMRIKAAM WORKFORCE — Production Admin Error Fix Report (CRM Preservation)

**Date:** 2026-12-24  
**Project:** `C:\staff\Staffing_Service`  
**Production:** `https://www.smrikaamworkforce.com` · `https://api.smrikaamworkforce.com` · CRM: `https://smrikaam-crm.nvi.frappe.cloud`  
**Deployment Decision:** **HOLD** (local fixes & regression tests verified; production Neon migration check, Render R2 env check, and authenticated production smoke test still required before deploying).

---

## 1. Exact Root Cause for Each Failing Admin Page

| Page | Failing Endpoint | Exact Root Cause |
|---|---|---|
| Candidate Applications (`/admin/applications`) | `GET /api/admin/applications` | 1. Deployed commit `5e6f3fe` queries migration `003` columns (`current_location`, `preferred_function`, `preferred_industry`, `current_employer`, `current_ctc`, `expected_ctc`, `notice_period`, `consent_privacy`) and migration `002` CRM columns (`crm_sync_status`, etc.). If pending in Neon, PostgreSQL throws `42703`, previously masked as opaque `500 Internal server error.`.<br>2. Deployed `5e6f3fe` omitted `jobs`, `admins`, `total`, Title Case statuses, and frontend aliases expected by `RecruitmentView.tsx`. |
| Contact Enquiries (`/admin/enquiries`) | `GET /api/admin/enquiries` | 1. Deployed `5e6f3fe` queries `FROM enquiries` (migration `003`). If pending in Neon, PostgreSQL throws `42P01`, previously masked as opaque `500 Internal server error.`.<br>2. Deployed `5e6f3fe` omitted `admins`, `referenceId`, `total`, `page`/`pageSize`, `PUT /:id`, and `GET /export`. |
| Media Library (`/admin/media`) | `GET /api/admin/media` | Response property mismatch: backend returned `{ media }`, `MediaLibraryView.tsx` read `res.assets`. |
| Dashboard (`/admin/dashboard`) | `GET /api/admin/dashboard` | `enquiries` query silently swallowed `42P01` with `.catch(() => ({ rows: [{ total: '0', pending: '0' }] }))` without logging. |
| Jobs, Users, Roles, Audit Logs | `GET /api/admin/{jobs,users,roles,audit-logs}` | Verified working in isolated PG E2E (`200`) and properly gated by `401` unauthenticated in production. Jobs requires migration `004` columns in Neon before deploying updated `jobs.routes.ts`. |

---

## 2. Files Changed & Why (All Preserved Locally, Not Deployed)

- [error.middleware.ts](file:///C:/staff/Staffing_Service/backend/src/middleware/error.middleware.ts): Maps PG `42P01` / `42703` to sanitized `503 SCHEMA_MIGRATION_REQUIRED` with server-side structured logging (never exposes SQL/table names/credentials).
- [compat.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/compat/compat.routes.ts): Logs `logger.warn` when dashboard `enquiries` query fails instead of silently swallowing errors.
- [applications.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/applications/applications.routes.ts): Preserved existing uncommitted alignment (`jobs`, `admins`, Title Case statuses, `notesHistory`, `PUT /:id`) and added `total`.
- [enquiries.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/enquiries/enquiries.routes.ts) & [EnquiriesView.tsx](file:///C:/staff/Staffing_Service/src/cms/modules/EnquiriesView.tsx): Preserved uncommitted alignment (`admins`, `PUT /:id`, CSV export), added `page`/`pageSize`/`total`, defensive `|| []` guards.
- [media.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/media/media.routes.ts) & [MediaLibraryView.tsx](file:///C:/staff/Staffing_Service/src/cms/modules/MediaLibraryView.tsx): Dual-key `{ media, assets }` response and defensive frontend read.
- [admin-production-regressions.test.ts](file:///C:/staff/Staffing_Service/backend/tests/admin-production-regressions.test.ts): **New** 7-test regression suite covering `42P01`, `42703`, dashboard resilience, dual-key media response, Frappe CRM field preservation, paginated enquiries, and CRM retry auth protection.
- *(Earlier in session)* `app.ts`, `backend.test.ts`, `jobs.routes.ts`, `jobs.schema.ts`, `004_jobs_extended_fields.sql`, `render.yaml`, `scripts/check-prod-env.mjs`.

---

## 3. Frappe CRM Integration Preservation Verification

- `git diff backend/src/utils/frappeClient.ts` → **empty (zero changes)**.
- Candidate sync on `POST /api/public/applications`, `resumes.frappe_file_url` proxy download, and `POST /api/admin/applications/:id/crm-sync` retry route are completely preserved.
- `tests/frappe.test.ts`: **7/7 passed**.
- Regression test verified `crmSyncStatus`, `crmReferenceId`, and `frappeFileUrl` remain intact on `GET /api/admin/applications`, and `POST /api/admin/applications/:id/crm-sync` remains protected (`401` unauthenticated).

---

## 4. Resume Storage Preservation Verification

- `git diff backend/src/utils/storage.ts` → **empty (zero changes)**.
- `git diff backend/src/modules/resumes/resumes.routes.ts` → **empty (zero changes)**.
- Zero production resumes uploaded, moved, overwritten, or deleted.
- Private download auth/RBAC (`resumes.download`), `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and audit logging remain intact.

---

## 5. Test Commands & Actual Results

| Command | Result |
|---|---|
| `npm --prefix backend run typecheck` | **PASS** (exit `0`) |
| `npm --prefix backend test` | **PASS** — **5/5 files, 42/42 tests passed** (`admin-production-regressions.test.ts` 7/7, `integration-gaps.test.ts` 8/8, `jobs-audit.test.ts` 7/7, `frappe.test.ts` 7/7, `backend.test.ts` 13/13) |
| `npm test` | **PASS** — **7/7 tests passed** (run in task-228) |
| `npm run build` | **PASS** — client + SSR + prerender (run in task-228) |
| Isolated PG 17 E2E (`full-recovery-e2e.mjs`, `127.0.0.1:5433`) | **PASS** — 13/13 checks passed, cleaned up to `0` rows |

---

## 6. Remaining Production-Only Checks (Before Lifting HOLD)

1. Run the read-only `SELECT` SQL checks from [PRODUCTION_DB_MIGRATION_VERIFICATION.md](file:///C:/staff/Staffing_Service/PRODUCTION_DB_MIGRATION_VERIFICATION.md) in the production Neon SQL console to confirm `schema_migrations` (`001`–`004`), `applications`/`enquiries`/`resumes` columns, and existing row counts.
2. Run `node scripts/check-prod-env.mjs` inside Render Shell to verify `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` presence (without printing values).
3. Back up any existing `storage_driver = 'local'` resume files before redeploying with `STORAGE_DRIVER=r2`.
4. After explicit approval, apply any missing additive migration(s), deploy backend/frontend, and verify `/admin/applications`, `/admin/enquiries`, `/admin/dashboard`, `/admin/jobs`, `/admin/media`, and resume downloads using an authorized admin session.
