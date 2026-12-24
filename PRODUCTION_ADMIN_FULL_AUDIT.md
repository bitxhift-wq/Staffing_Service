# SMRIKAAM WORKFORCE — Production Admin Full Audit (All 18 Modules)

**Date:** 2026-12-24  
**Production Frontend:** `https://www.smrikaamworkforce.com` (Vercel SPA)  
**Production Backend URLs Observed (both live):**
- `https://api.smrikaamworkforce.com` → `200 {"ok":true,"service":"smrikaam-workforce-backend","database":"connected","latencyMs":2}`
- `https://smrikaam-workforce-backend.onrender.com` → `200 {"ok":true,"service":"smrikaam-workforce-backend","database":"connected","latencyMs":2}` (configured in `.env.production` as `VITE_API_BASE_URL`)
- `https://www.smrikaamworkforce.com/api/*` → `404` (expected; `vercel.json` does not proxy `/api/*`)

> **Important Scope Note:** Authenticated production session cookies were **not** provided in this environment. Therefore, production HTTP probes verified public endpoints (`200`) and unauthenticated admin auth enforcement (`401 {"error":"Authentication required.","code":"UNAUTHORIZED"}`). Authenticated production database row counts and Render runtime log entries are marked `BLOCKED` until inspected with authorized Render/Neon dashboard access.

---

## Complete 18-Module Audit Matrix

| # | Admin Module | Frontend Component | API Endpoint(s) & Method | Backend Route File | PostgreSQL Table(s) | Auth / Permission | Production Unauth Probe | Classification |
|---|---|---|---|---|---|---|---|---|
| 1 | Dashboard | `DashboardView.tsx` | `GET /api/admin/dashboard` | `compat.routes.ts` | `jobs`, `applications`, `admin_users`, `cms_pages`, `media_assets`, `audit_logs`, `enquiries` | `requireAuth`, `dashboard.read` | `401 UNAUTHORIZED` | **BLOCKED** (authenticated prod read needed; note `enquiries` `.catch()` now logs warning instead of swallowing error) |
| 2 | Job Management | `RecruitmentView.tsx` (`JobsManagementView`) | `GET/POST /api/admin/jobs`, `PUT /api/admin/jobs/:id`, `POST /:id/status`, `POST /:id/duplicate`, `DELETE /:id` | `jobs.routes.ts` | `jobs`, `job_categories`, `admin_users` | `requireAuth`, `jobs.read/write/publish/delete` | `401` (`GET /api/public/jobs` → `200`, `total: 0`) | **EMPTY — verified no published public jobs** (local E2E PASS; prod admin drafts unverified without auth) |
| 3 | Candidate Applications | `RecruitmentView.tsx` (`CandidateApplicationsView`) | `GET /api/admin/applications`, `PUT /api/admin/applications/:id`, `GET /export`, `POST /:id/crm-sync` | `applications.routes.ts` | `applications`, `candidates`, `jobs`, `resumes`, `admin_users` | `requireAuth`, `applications.read/write` | `401 UNAUTHORIZED` | **FAIL** (user-observed prod `500 Internal server error`; root cause: pending migration `003`/`002` columns + undeployed uncommitted contract alignment) |
| 4 | Website Management | `PagesAndBuilderView.tsx` | `GET/POST/PUT/DELETE /api/admin/pages` | `cms.routes.ts` | `cms_pages` | `requireAuth`, `cms.read/write` | `401` (`GET /api/public/bootstrap` → `200`, `pages: []`) | **EMPTY — verified no published pages** |
| 5 | Page Builder | `PagesAndBuilderView.tsx` | `PUT /api/admin/pages/:id`, `POST /api/admin/pages/:id/:action` | `cms.routes.ts` | `cms_pages` | `requireAuth`, `cms.read/write` | `401` | **BLOCKED** (auth required) |
| 6 | Services | `ServicesView.tsx` | `GET /api/admin/services` (stub returns `[]`); writes unimplemented in v1 PG | `compat.routes.ts` | None in v1 PG schema | `requireAuth`, `cms.read` | `401` | **EMPTY — schema not implemented in v1 PG** |
| 7 | Blog Management | `BlogView.tsx` | `GET /api/admin/blog/posts`, `GET /api/admin/blog/categories` (stub returns `[]`) | `compat.routes.ts` | None in v1 PG schema | `requireAuth`, `cms.read` | `401` (`GET /api/public/blog` → `200`, `posts: []`) | **EMPTY — schema not implemented in v1 PG** |
| 8 | Media Library | `MediaLibraryView.tsx` | `GET /api/admin/media`, `POST /upload`, `DELETE /:id` | `media.routes.ts` | `media_assets` | `requireAuth`, `media.read/write/delete` | `401` | **FAIL** (fixed locally: backend returned `{ media }`, frontend read `res.assets`; now returns `{ media, assets }` & frontend reads `res.assets \|\| res.media \|\| []`) |
| 9 | Testimonials | `TestimonialsView.tsx` | `GET /api/admin/testimonials` (stub returns `[]`) | `compat.routes.ts` | None in v1 PG schema | `requireAuth`, `cms.read` | `401` | **EMPTY — schema not implemented in v1 PG** |
| 10 | Header & Footer | `HeaderFooterView.tsx` | `GET /api/admin/settings`, `PUT /api/admin/settings/header-footer` | `compat.routes.ts` | None in v1 PG schema | `requireAuth`, `dashboard.read` | `401` | **BLOCKED** (write endpoint not in v1 PG backend) |
| 11 | Contact Enquiries | `EnquiriesView.tsx` | `GET /api/admin/enquiries`, `PUT /api/admin/enquiries/:id`, `GET /export` | `enquiries.routes.ts` | `enquiries`, `admin_users` | `requireAuth`, `dashboard.read` | `401 UNAUTHORIZED` | **FAIL** (user-observed prod `500 Internal server error`; root cause: pending migration `003` `enquiries` table + undeployed uncommitted `admins`/`PUT`/`export` updates) |
| 12 | SEO Management | `NavigationAndSeoView.tsx` | `GET /api/admin/settings`, `PUT /api/admin/settings/seo`, `PUT /api/admin/pages/:id` | `compat.routes.ts` / `cms.routes.ts` | `cms_pages` (page meta only) | `requireAuth`, `dashboard.read` / `cms.write` | `401` | **BLOCKED** (global settings write not in v1 PG backend) |
| 13 | Navigation Menus | `NavigationAndSeoView.tsx` | `GET /api/admin/settings`, `PUT /api/admin/settings/navigation` | `compat.routes.ts` | None in v1 PG schema | `requireAuth`, `dashboard.read` | `401` | **BLOCKED** (write endpoint not in v1 PG backend) |
| 14 | User Management | `AccessControlView.tsx` | `GET/POST/PATCH /api/admin/users`, `POST /:id/reset-password` | `users.routes.ts` | `admin_users`, `admin_user_roles`, `roles` | `requireAuth`, `users.read/write` | `401` (`setup-status` → `200`, `needsSetup: false`) | **PASS** (unauth blocked, admin exists in prod DB) |
| 15 | Roles & Permissions | `AccessControlView.tsx` | `GET /api/admin/roles`, `PUT /api/admin/roles/:id/permissions` | `roles.routes.ts` | `roles`, `role_permissions`, `permissions` | `requireAuth`, `roles.read/write` | `401` | **BLOCKED** (auth required; local unit/PG schema verified) |
| 16 | Activity Logs | `AccessControlView.tsx` | `GET /api/admin/audit-logs` | `audit.routes.ts` | `audit_logs` | `requireAuth`, `audit.read` | `401` | **BLOCKED** (auth required) |
| 17 | Settings | `SettingsAndProfileView.tsx` | `GET /api/admin/settings`, `PUT /api/admin/settings/general` | `compat.routes.ts` | None in v1 PG schema | `requireAuth`, `dashboard.read` | `401` | **BLOCKED** (write endpoint not in v1 PG backend) |
| 18 | Profile | `SettingsAndProfileView.tsx` | `GET /api/admin/auth/me`, `GET/DELETE /api/admin/profile/sessions` | `auth.routes.ts` / `compat.routes.ts` | `admin_users`, `sessions` | `requireAuth` | `401` | **BLOCKED** (auth required) |

---

## Loading, Empty & Error States Verified
- `DashboardView.tsx`: Proper loading skeleton, error alert (`error || 'Unable to load dashboard.'`).
- `EnquiriesView.tsx`: Proper loading/empty/error states; updated defensively to default `res.enquiries || []` and `res.admins || []`.
- `MediaLibraryView.tsx`: Proper loading/empty/error states; fixed response key mismatch (`res.assets || res.media || []`).
- `RecruitmentView.tsx`: Proper loading skeletons, empty state, and error alerts for both Jobs and Candidate Applications.
