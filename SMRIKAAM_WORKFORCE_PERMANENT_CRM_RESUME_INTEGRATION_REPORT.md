# SMRIKAAM WORKFORCE — Permanent Frappe CRM Resume Integration Report

**Date:** 2026-12-24  
**Project:** `C:\staff\Staffing_Service`  
**CRM Target:** `https://smrikaam-crm.nvi.frappe.cloud` (existing integration preserved — **not** replaced or switched to R2)

---

## 1. Confirmed Defects Fixed

| # | Defect | Root Cause | File(s) Modified | Fix |
|---|---|---|---|---|
| 1 | Raw private Frappe resume URL exposed in Admin JSON | `GET /api/admin/applications` and `GET /api/admin/applications/:id` returned `r.frappe_file_url AS "frappeFileUrl"` | [applications.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/applications/applications.routes.ts), [admin-production-regressions.test.ts](file:///C:/staff/Staffing_Service/backend/tests/admin-production-regressions.test.ts) | Replaced with boolean `(COALESCE(r.frappe_file_url, '') <> '') AS "hasCrmResume"` so raw private URLs are never exposed to browsers |
| 2 | No inline **View Resume** mode in Admin proxy or UI | `GET /api/admin/resumes/:id/download` always sent `Content-Disposition: attachment`; UI had a single `Resume` link and no Retry button | [resumes.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/resumes/resumes.routes.ts), [RecruitmentView.tsx](file:///C:/staff/Staffing_Service/src/cms/modules/RecruitmentView.tsx) | Added `?inline=1` (inline **only** for `application/pdf`; forces `attachment` for DOC/DOCX) behind `requireAuth` + `requirePermission('resumes.download')` with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and distinct `resumes.view` / `resumes.download` audit logs. Added **View**, **Download**, and **Retry CRM** buttons in Admin UI |
| 3 | CRM retry dropped `preferredFunction`, `preferredIndustry`, and `currentLocation` | `POST /api/admin/applications/:id/crm-sync` query omitted those migration `003` columns | [applications.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/applications/applications.routes.ts) | Selected and forwarded `current_location`, `preferred_function`, and `preferred_industry` on retry |
| 4 | `fetchFrappePrivateFile()` missing path traversal guard | Allowed any path starting with `/private/files/` or `/files/` without blocking `..` or `\` | [frappeClient.ts](file:///C:/staff/Staffing_Service/backend/src/utils/frappeClient.ts) | Explicitly rejects `..` and `\` in `fetchFrappePrivateFile()` |

---

## 2. Preservation Confirmations

- Existing Frappe CRM integration (`submitCandidateApplicationToFrappe`, `fetchFrappePrivateFile`, `POST /api/admin/applications/:id/crm-sync`), credentials, and configuration preserved intact.
- Existing CRM candidate records and resume attachments untouched (zero production writes).
- Resume storage configuration **not** switched to R2; zero files deleted or migrated.
- Existing 24h application deduplication (`409 DUPLICATE_APPLICATION`) and CRM retry deduplication (`crm_sync_status === 'synced'` → `{ ok: true, skipped: true }`) preserved.
- Transient CRM failure isolation preserved: Workforce application and resume are saved first; CRM failure sets `crm_sync_status = 'failed'` without losing the application.
- No production database, environment variables, commits, pushes, or deployments executed.

---

## 3. Actual Test Results (All Exit `0`)

| Command | Result | Exact Totals |
|---|---|---|
| `npm --prefix backend run typecheck` | **PASS** | 0 errors |
| `npm --prefix backend test` | **PASS** | **6/6 files, 47/47 tests passed** |
| — `tests/crm-resume-permanent.test.ts` (new) | **PASS** | 5/5 passed (PDF/DOC/DOCX upload, traversal block, duplicate skip, inline PDF view vs DOCX attachment + audit actions, unauth `401`) |
| — `tests/admin-production-regressions.test.ts` | **PASS** | 7/7 passed (includes `hasCrmResume: true` & `frappeFileUrl: undefined`) |
| — `tests/frappe.test.ts` | **PASS** | 7/7 passed (mocked retries, 4xx redaction, auth) |
| — `tests/jobs-audit.test.ts` | **PASS** | 7/7 passed |
| — `tests/integration-gaps.test.ts` | **PASS** | 8/8 passed |
| — `tests/backend.test.ts` | **PASS** | 13/13 passed |
| `npm --prefix backend run build` | **PASS** | Exit `0` |
| `npm run typecheck:server` | **PASS** | Exit `0` |
| `npm test` | **PASS** | **7/7 tests passed** |
| `npm run build` | **PASS** | Client + SSR + prerender succeeded |

---

## 4. Remaining Blockers & Production Readiness

- **Status:** **READY LOCALLY — HOLD FOR LIVE CRM & PRODUCTION GATES**
- **Not executed (no live prod/CRM credentials in this environment):**
  1. Live end-to-end submission against `https://smrikaam-crm.nvi.frappe.cloud` creating a real CRM candidate record + private attachment. (All CRM tests above used mocked `fetch`.)
  2. Confirmation that `FRAPPE_SYNC_ENABLED=true`, `FRAPPE_API_KEY`, and `FRAPPE_API_SECRET` are configured in Render Dashboard.
  3. Neon read-only migration check (`001`–`004`) and explicit approval before committing/deploying.
- **Safety note:** Do **not** deploy until the above live checks are completed with explicit approval.
