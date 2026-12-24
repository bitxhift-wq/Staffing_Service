# SMRIKAAM WORKFORCE — Complete Production-Grade Audit, Debug & Repair Report

Date: 2026-12-24  
Workspace: `C:\staff\Staffing_Service`  
Branch: `main` (base commit `fd125f7`)  
Production Website: `https://www.smrikaamworkforce.com` (Vercel)  
Active Standalone Backend: `https://smrikaam-workforce-backend.onrender.com` (Render Docker, `backend/`)  
Database: Neon PostgreSQL (`pg`)

> **Production Safety Guarantee**: Zero production database mutations, zero production data deletions, zero Git pushes, and zero Vercel/Render deployments were performed. All changes remain local for review and approval.

---

## 1. Executive Summary

A full end-to-end audit of the SMRIKAAM Workforce application uncovered **exact root causes** for the critical `"Validation failed."` job creation bug on `/admin/jobs`, along with several high-impact frontend/backend contract mismatches, missing API routes, permission-code mismatches, and a potential crash on the public Job Detail page.

All confirmed P0 and P1 issues in the active Recruitment, Applications, Enquiries, Dashboard, RBAC navigation, and Job Detail flows have been repaired cleanly while preserving existing architecture, branding, security, and database records.

### Verification Snapshot
- **Frontend Build (`npm run build`)**: PASS (`tsc -b && node scripts/prerender.js`, client + SSR prerender + sitemap + robots)
- **Legacy Server Typecheck (`npm run typecheck:server`)**: PASS
- **Root Test Suite (`npm test`)**: PASS (`7/7` tests)
- **Backend Typecheck (`backend`: `npm run typecheck`)**: PASS
- **Backend Build (`backend`: `npm run build`)**: PASS
- **Backend Test Suite (`backend`: `npm test`)**: PASS (`4/4` files, `34/34` tests including new `tests/jobs-audit.test.ts`)

---

## 2. Existing Architecture Map

```
Browser (https://www.smrikaamworkforce.com)
  │
  ▼
Frontend SPA (Vercel — React 19 / Vite 8 / TypeScript / React Router 7)
  ├── Public Pages (/, /careers, /careers/:slug, /blog, /pages/:slug)
  ├── Admin Portal (/admin, /admin/jobs, /admin/applications, /admin/enquiries, ...)
  └── API Layer (src/cms/api.ts, src/cms/apiUrl.ts -> VITE_API_BASE_URL)
        │
        ▼ (HTTPS + CORS allowlist + HttpOnly session cookie + X-CSRF-Token)
Standalone Backend (Render Docker — Node.js 24 / Express 4 / Zod / Multer / Helmet)
  ├── backend/src/modules/auth/          (scrypt hashing, DB sessions, CSRF tokens)
  ├── backend/src/modules/jobs/          (public & admin job requisitions CRUD)
  ├── backend/src/modules/applications/  (candidate applications, multipart resume upload, CRM sync)
  ├── backend/src/modules/resumes/       (private authenticated downloads)
  ├── backend/src/modules/enquiries/     (public shortlist form + admin listing/update/export)
  ├── backend/src/modules/cms/           (CMS pages & sections)
  ├── backend/src/modules/media/         (public media assets)
  ├── backend/src/modules/users/         (admin user management)
  ├── backend/src/modules/roles/         (RBAC roles & permissions matrix)
  ├── backend/src/modules/audit/         (immutable audit trail)
  └── backend/src/modules/compat/        (dashboard KPIs, job categories, sessions)
        │
        ├──► Neon PostgreSQL (pg Pool, SSL enabled automatically for neon.tech)
        ├──► File Storage (LocalStorageAdapter in dev / R2StorageAdapter for Cloudflare R2)
        └──► Frappe CRM (optional server-side sync, disabled unless FRAPPE_SYNC_ENABLED=true)
```

> **Note on Dual Backends**: The repository also retains a legacy SQLite monolith in `server/` (tested by root `npm test`). The active production backend referenced by `.env.production` and `backend/render.yaml` is `backend/`.

---

## 3. Root Cause of Critical Job Creation `"Validation failed."` Bug (Phase 6)

When creating a job requisition from `/admin/jobs` (`src/cms/modules/RecruitmentView.tsx`), the production UI displayed `"Validation failed."` even when Step 3 (Compensation & SEO) was populated.

### Exact Causes Identified
1. **`responsibilities` type mismatch (Immediate 400 failure)**:
   - Frontend `<textarea>` stored `responsibilities` as a `string` and sent it as a raw string in JSON.
   - Backend `CreateJobSchema` (`backend/src/modules/jobs/jobs.schema.ts`) required `z.array(z.string().trim())`.
   - Result: Zod threw `VALIDATION_ERROR` on **every** submission.
2. **Error details stripped by frontend API client**:
   - `backend/src/middleware/error.middleware.ts` returned `{ error: "Validation failed.", code: "VALIDATION_ERROR", details: [...] }`.
   - `src/cms/api.ts` discarded `parsed.details` and threw only `"Validation failed."`, hiding which field failed.
3. **`pending_approval` status rejected**:
   - Frontend dropdown offered `pending_approval`, while backend `JobStatusSchema` and the PostgreSQL `CHECK` constraint only allowed `draft`, `published`, `closed`, `archived`.
4. **Property-name mismatches silently dropped user input**:
   - `summary` → backend expected `description`
   - `jobFunction` → backend expected `department`
   - `skills` → backend expected `requirements`
   - `experienceMin` / `experienceMax` → backend expected `experience` string
   - `deadline` → backend expected `applicationDeadline`
5. **Empty strings rejected on optional fields**:
   - `deadline: ""` / `applicationDeadline: ""` failed `/^\d{4}-\d{2}-\d{2}$/`.
   - `categoryId: ""` failed `.uuid()`.
6. **Missing database columns for form fields**:
   - `jobs` table lacked `job_ref_id`, `summary`, `description_html`, `client_name`, `is_client_confidential`, `industry`, `country`, `experience_min`, `experience_max`, `salary_min`, `salary_max`, `salary_currency`, `qualifications`, `openings_count`, `work_mode`, `shift_timing`, `is_featured`, `seo_title`, `seo_description`.
7. **Job Detail crash risk (`src/cms/JobDetailPage.tsx`)**:
   - Called `job.responsibilities.split('\n')` directly, which throws a runtime `TypeError` when the backend returns `responsibilities` as a JSONB array.

---

## 4. Additional Issues Discovered & Repaired

| Severity | Area | Issue Found | Fix Implemented |
| :--- | :--- | :--- | :--- |
| **P0** | Jobs Create/Edit | `responsibilities` string vs array, empty-string optionals, dropped aliases, hidden validation details | Normalized `jobs.schema.ts`, updated `jobs.routes.ts`, updated `RecruitmentView.tsx`, surfaced field-level `details` in `src/cms/api.ts` |
| **P1** | Recruitment Dashboard | `/api/admin/recruitment/dashboard` returned `{ counts }`, frontend expected `{ kpis, applicationFunnel, topJobs, byIndustry, recentApplications }` (all 6 KPI cards showed `—`) | Returned full contract (while keeping `counts` for backwards compatibility) in `compat.routes.ts` |
| **P1** | Candidate Applications | Backend returned lowercase statuses (`new`, `offered`) & `candidateName` without `jobs`/`admins`; frontend expected Title Case (`New`, `Selected`) + `fullName` + `jobs` + `admins` | Aligned `GET /api/admin/applications` and `PUT /api/admin/applications/:id` with Title Case labels, `q` search, `jobId=general`, and `appendNote` |
| **P1** | Enquiries Admin | `PUT /api/admin/enquiries/:id` and `GET /api/admin/enquiries/export` returned `404`; dashboard hardcoded `totalEnquiries: 0` | Added both endpoints, added `q`/`status` filters & `admins`, queried real enquiry counts in `/api/admin/dashboard` |
| **P1** | Admin Sidebar RBAC | `AdminPortal.tsx` checked `dashboard.view` (backend seeds `dashboard.read`) and `pages.read` (backend seeds `cms.read`), hiding nav items from non-super-admins | Updated `AdminPortal.tsx` to `dashboard.read` and `cms.read`, aligned `EnquiriesView.tsx` permission checks |
| **P1** | Public Job Detail | `job.responsibilities.split('\n')` crashes when backend returns JSONB array | Safely handles both `string[]` and `string`, displays `workMode` and `shift` |
| **P2** | Backend Typecheck | `backend/tsconfig.json` picked up parent `../node_modules/@types/react` when root `node_modules` existed | Pinned `"types": ["node"]` in `backend/tsconfig.json` |
| **P2** | Sample Requisition Fields | `Work Mode` and `Shift` fields missing from Admin Job Create form | Added optional `Work Mode` and `Shift Timing` inputs in `RecruitmentView.tsx` |

---

## 5. Security & Deployment Audit Findings

### Positive Security Controls Verified
- Passwords hashed with `scrypt` + constant-time comparisons (`backend/src/utils/crypto.ts`).
- Session tokens stored hashed (`SHA-256`) in PostgreSQL; `HttpOnly`, `Secure` (production / `SameSite=None`) cookies.
- CSRF token required on mutating admin routes (`requireCsrf`).
- Strict CORS allowlist (`https://smrikaamworkforce.com`, `https://www.smrikaamworkforce.com`) blocks unknown origins with `403 CORS_FORBIDDEN`.
- Helmet headers enabled (`X-Content-Type-Options: nosniff`, `X-Powered-By` disabled).
- Rate limiting enabled on auth, admin, and public write endpoints.
- Resume uploads validated by extension + MIME + size; path traversal blocked in both `LocalStorageAdapter` and `R2StorageAdapter`; served only via authenticated `resumes.download` endpoints with `Cache-Control: private, no-store`.
- Unknown API endpoints return JSON `404` (`NOT_FOUND`), never `index.html`.
- No hardcoded secrets or credentials found in source code.

### Recommendations / Remaining Items
1. **Ephemeral storage on Render Free Tier**: `backend/render.yaml` currently sets `STORAGE_DRIVER: local`. On Render free tier, uploaded resumes and media are wiped on container restart/redeploy. Configure Cloudflare R2 (`STORAGE_DRIVER=r2` + R2 env vars in Render Dashboard) before scaling live traffic.
2. **Cross-site cookies (`SameSite=None`)**: Frontend is `www.smrikaamworkforce.com` and backend is `smrikaam-workforce-backend.onrender.com` (different eTLD+1). Safari/strict browsers can block third-party cookies. Consider mapping a custom subdomain `api.smrikaamworkforce.com` to Render and switching `COOKIE_SAME_SITE=Lax`.
3. **Stored XSS hardening on `JobDetailPage.tsx`**: `descriptionHtml` is rendered via `dangerouslySetInnerHTML`. Currently only authenticated admins can write jobs; add an HTML sanitizer (e.g., DOMPurify) if untrusted editors are ever allowed.
4. **Optional CMS v1 gaps**: Blog, Services, Testimonials, Settings, and Profile write endpoints are not yet migrated to PostgreSQL (see `STAFFING_SERVICE_API_INVENTORY.md`).
5. **Email service**: No SMTP/Resend/SES email provider is currently wired in `backend/` for application confirmations or password reset emails.
6. **Legacy `server/` cleanup**: Update `PRODUCTION_DEPLOYMENT.md` to reflect the Vercel + Render + Neon PostgreSQL architecture once deployment is finalized.
7. **Live browser E2E against isolated DB**: Full live Playwright/browser verification against a real Neon branch/dev database was not run in this session because no isolated dev `DATABASE_URL` or authorized test admin credentials were supplied. All backend flows were verified via mocked DB Vitest integration tests.

---

## 6. Files Changed

### New Files
- `backend/database/migrations/004_jobs_extended_fields.sql` (additive-only, non-destructive migration — **not yet run in production**)
- `backend/tests/jobs-audit.test.ts`
- `STAFFING_SERVICE_API_INVENTORY.md`
- `STAFFING_SERVICE_COMPLETE_AUDIT_REPORT.md`

### Modified Files
- `backend/src/modules/jobs/jobs.schema.ts`
- `backend/src/modules/jobs/jobs.routes.ts`
- `backend/src/modules/applications/applications.routes.ts`
- `backend/src/modules/enquiries/enquiries.routes.ts`
- `backend/src/modules/compat/compat.routes.ts`
- `backend/tsconfig.json`
- `src/cms/api.ts`
- `src/cms/AdminPortal.tsx`
- `src/cms/JobDetailPage.tsx`
- `src/cms/modules/RecruitmentView.tsx`
- `src/cms/modules/EnquiriesView.tsx`

---

## 7. Safe Production Deployment Plan (Awaiting Approval)

**Do NOT deploy backend code before applying migration 004** (the updated `jobs.routes.ts` selects and inserts the new `jobs` columns).

1. **Backup Neon PostgreSQL**: Create a Neon branch/snapshot backup before any schema change.
2. **Test Migration 004 on an isolated Neon branch / dev DB**:
   ```bash
   cd backend
   DATABASE_URL="<dev-branch-url>" npm run migrate
   ```
3. **Apply Migration 004 to Production Neon DB** (only after dev verification & approval).
   - Migration is strictly additive (`ADD COLUMN IF NOT EXISTS`) and safe for existing rows.
4. **Push Approved Changes to GitHub (`main`)** → triggers Vercel frontend deploy and Render backend Docker deploy.
5. **Post-Deploy Smoke Verification**:
   - Check `GET https://smrikaam-workforce-backend.onrender.com/api/health` → `200 { ok: true, database: "connected" }`.
   - Login at `https://www.smrikaamworkforce.com/admin/jobs`.
   - Create the sample **Business Development Executive** requisition as **Draft**, verify it saves and reloads with all fields intact, and confirm it does **not** appear publicly on `/careers`.
   - Verify KPI cards on `/admin/jobs` populate with real counts instead of `—`.
   - Verify `/admin/applications` and `/admin/enquiries` load cleanly with no unexpected `404` or `400` responses.
