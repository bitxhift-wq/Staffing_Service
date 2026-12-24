# SMRIKAAM WORKFORCE — API Inventory

Production frontend: `https://www.smrikaamworkforce.com` (Vercel)  
Active standalone backend: `https://smrikaam-workforce-backend.onrender.com` (Render, `backend/src/`)  
Database: Neon PostgreSQL (`pg`)  
Last verified: 2026-12-24 (local typecheck, build, and automated unit/integration tests; no production mutations performed)

## Health & System

| Endpoint | Method | Auth | Frontend Caller | Backend Handler | Expected Response | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | Public | Render health check / monitoring | `backend/src/app.ts` | `200` (DB ok) / `503` (DB unavailable) JSON | Verified (`backend.test.ts`) |
| `/api/does-not-exist` | `GET` | Public | Negative test | `notFoundHandler` | `404` `{ error, code: "NOT_FOUND" }` | Verified (`backend.test.ts`) |

## Public Endpoints

| Endpoint | Method | Auth | Frontend Caller | Backend Handler | Expected Response | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/public/bootstrap` | `GET` | Public | `src/cms/PublicContext.tsx` | `compat.routes.ts` | `200` `{ pages, services, testimonials, settings }` | Verified (`backend.test.ts`) |
| `/api/public/blog` | `GET` | Public | `src/cms/PublicBlogAndPages.tsx` | `compat.routes.ts` | `200` `{ posts: [], categories: [] }` | Verified (`backend.test.ts`) |
| `/api/public/cms/pages/:slug` | `GET` | Public | `src/cms/PublicBlogAndPages.tsx` | `cms.routes.ts` | `200` `{ page }` / `404` | Code audited |
| `/api/public/pages/:slug` | `GET` | Public | `src/cms/PublicBlogAndPages.tsx` | `app.ts` → `cms.routes.ts` | `200` `{ page }` / `404` | Code audited |
| `/api/public/jobs` | `GET` | Public | `src/CareersPage.tsx`, `src/cms/JobDetailPage.tsx` | `jobs.routes.ts` | `200` `{ jobs, total, page, pageSize }` | Verified (`backend.test.ts`) |
| `/api/public/jobs/:slug` | `GET` | Public | `src/cms/JobDetailPage.tsx` | `jobs.routes.ts` | `200` `{ job }` / `404` | Code audited |
| `/api/public/applications` | `POST` | Public (rate-limited, multipart) | API consumers | `applications.routes.ts` | `201` `{ applicationId, applicationRef, status, submittedAt, crmSyncStatus }` | Code audited |
| `/api/public/jobs/apply` | `POST` | Public (rate-limited, multipart) | `src/CareersPage.tsx`, `src/cms/JobDetailPage.tsx` | `app.ts` → `applications.routes.ts` | `201` `{ applicationId, applicationRef, status, submittedAt, crmSyncStatus }` | Verified (`integration-gaps.test.ts`) |
| `/api/public/enquiries` | `POST` | Public (rate-limited) | `src/main.tsx` | `enquiries.routes.ts` | `201` `{ enquiryId, status, submittedAt, message }` | Verified (`integration-gaps.test.ts`) |
| `/api/public/media/:filename` | `GET` | Public (local driver only) | Public media URLs | `media.routes.ts` | `200` file / `404` | Code audited |

## Admin Authentication & Profile

| Endpoint | Method | Auth | Frontend Caller | Backend Handler | Expected Response | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/admin/auth/setup-status` | `GET` | Public | `src/cms/AdminPortal.tsx` | `auth.controller.ts` | `200` `{ needsSetup, setupTokenRequired }` | Code audited |
| `/api/admin/auth/login` | `POST` | Public (rate-limited) | `src/cms/AdminPortal.tsx` | `auth.controller.ts` | `200` `{ user, csrfToken }` + `HttpOnly` cookie | Code audited |
| `/api/admin/auth/logout` | `POST` | Auth + CSRF | `src/cms/AdminPortal.tsx` | `auth.controller.ts` | `200` `{ ok: true }` | Code audited |
| `/api/admin/auth/me` | `GET` | Auth | `src/cms/AdminPortal.tsx` | `auth.controller.ts` | `200` `{ user, csrfToken }` / `401` | Verified 401 (`backend.test.ts`) |
| `/api/admin/profile/sessions` | `GET` | Auth | `src/cms/modules/SettingsAndProfileView.tsx` | `compat.routes.ts` | `200` `{ sessions, currentSessionId }` | Verified 401 (`backend.test.ts`) |
| `/api/admin/profile/sessions/:id` | `DELETE` | Auth + CSRF | `src/cms/modules/SettingsAndProfileView.tsx` | `compat.routes.ts` | `200` `{ ok: true }` / `404` | Code audited |

## Admin Dashboard & Recruitment

| Endpoint | Method | Auth / Permission | Frontend Caller | Backend Handler | Expected Response | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/admin/dashboard` | `GET` | `dashboard.read` | `AdminPortal.tsx`, `DashboardView.tsx` | `compat.routes.ts` | `200` `{ kpis, publishingStats, stats, recentActivities, recentlyUpdatedPages }` | Verified 401 (`backend.test.ts`), updated for real enquiry counts |
| `/api/admin/recruitment/dashboard` | `GET` | `jobs.read` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `compat.routes.ts` | `200` `{ kpis, counts, applicationFunnel, topJobs, byIndustry, recentApplications }` | **FIXED & Verified** (`jobs-audit.test.ts`) |
| `/api/admin/jobs` | `GET` | `jobs.read` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `jobs.routes.ts` | `200` `{ jobs, admins }` | **FIXED** (added `q`, `employmentType`, extended fields) |
| `/api/admin/jobs` | `POST` | CSRF + `jobs.write` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `jobs.routes.ts` | `201` `{ job, jobRefId }` | **FIXED & Verified** (`jobs-audit.test.ts`) |
| `/api/admin/jobs/:id` | `GET` | `jobs.read` | `RecruitmentView.tsx` | `jobs.routes.ts` | `200` `{ job }` / `404` | Code audited |
| `/api/admin/jobs/:id` | `PUT` | CSRF + `jobs.write` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `jobs.routes.ts` | `200` `{ job }` / `404` | **FIXED** (extended fields + partial validation) |
| `/api/admin/jobs/:id/status` | `PATCH`/`POST` | CSRF + `jobs.publish` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `jobs.routes.ts` | `200` `{ job }` | Code audited (supports `pending_approval`) |
| `/api/admin/jobs/:id/duplicate` | `POST` | CSRF + `jobs.write` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `jobs.routes.ts` | `201` `{ id, jobRefId, slug }` | **FIXED** (copies all extended fields) |
| `/api/admin/jobs/:id` | `DELETE` | CSRF + `jobs.delete` | `RecruitmentViews.tsx` | `jobs.routes.ts` | `200` `{ ok: true }` (soft-delete) | Code audited |
| `/api/admin/job-categories` | `GET`/`POST` | `jobs.read` / `jobs.write` | `RecruitmentViews.tsx` | `compat.routes.ts` | `200` / `201` | Verified 401 (`backend.test.ts`) |
| `/api/admin/job-categories/:id` | `DELETE` | CSRF + `jobs.write` | `RecruitmentViews.tsx` | `compat.routes.ts` | `200` `{ ok: true }` / `404` | Code audited |

## Admin Applications, Resumes & Enquiries

| Endpoint | Method | Auth / Permission | Frontend Caller | Backend Handler | Expected Response | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/admin/applications` | `GET` | `applications.read` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `applications.routes.ts` | `200` `{ applications, jobs, admins }` | **FIXED & Verified** (`jobs-audit.test.ts`) |
| `/api/admin/applications/export` | `GET` | `applications.read` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `applications.routes.ts` | `200` `text/csv` | Verified 401 (`backend.test.ts`) |
| `/api/admin/applications/:id` | `GET` | `applications.read` | API consumers | `applications.routes.ts` | `200` `{ application }` / `404` | Code audited |
| `/api/admin/applications/:id` | `PUT` | CSRF + `applications.write` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `applications.routes.ts` | `200` `{ application }` | **FIXED & Verified** (`jobs-audit.test.ts`) |
| `/api/admin/applications/:id/status` | `PATCH` | CSRF + `applications.write` | API consumers | `applications.routes.ts` | `200` `{ application }` | Code audited |
| `/api/admin/applications/:id/crm-sync` | `POST` | CSRF + `applications.write` | API consumers | `applications.routes.ts` | `200` / `502` | Verified 401 (`frappe.test.ts`) |
| `/api/admin/resumes` | `GET` | `resumes.download` | `RecruitmentViews.tsx` | `resumes.routes.ts` | `200` `{ resumes }` | Verified 401 (`backend.test.ts`) |
| `/api/admin/resumes/:id/download` | `GET` | `resumes.download` | `RecruitmentView.tsx`, `RecruitmentViews.tsx` | `resumes.routes.ts` | `200` attachment (`no-store`) | Verified 401 (`backend.test.ts`) |
| `/api/admin/enquiries` | `GET` | `dashboard.read` | `EnquiriesView.tsx` | `enquiries.routes.ts` | `200` `{ enquiries, admins }` | **FIXED & Verified** (`jobs-audit.test.ts`) |
| `/api/admin/enquiries/export` | `GET` | `dashboard.read` | `EnquiriesView.tsx` | `enquiries.routes.ts` | `200` `text/csv` | **NEW & Verified** (`jobs-audit.test.ts`) |
| `/api/admin/enquiries/:id` | `PUT` | CSRF + `dashboard.read` | `EnquiriesView.tsx` | `enquiries.routes.ts` | `200` `{ enquiry }` | **NEW & Verified** (`jobs-audit.test.ts`) |

## Admin CMS, Media, Users, Roles & Audit

| Endpoint | Method | Auth / Permission | Frontend Caller | Backend Handler | Expected Response | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/admin/cms/pages` | `GET`/`POST` | `cms.read` / `cms.write` | CMS callers | `cms.routes.ts` | `200` / `201` | Code audited |
| `/api/admin/pages` | `GET`/`POST` | `cms.read` / `cms.write` | `PagesAndBuilderView.tsx`, `NavigationAndSeoView.tsx` | `app.ts` → `cms.routes.ts` | `200` / `201` | Verified 401 (`backend.test.ts`) |
| `/api/admin/pages/:id` | `PUT` | CSRF + `cms.write` | `PagesAndBuilderView.tsx`, `NavigationAndSeoView.tsx` | `app.ts` → `cms.routes.ts` | `200` | Code audited |
| `/api/admin/media` | `GET`/`POST` | `media.read` / `media.write` | `MediaLibraryView.tsx`, `MediaPickerModal.tsx` | `media.routes.ts` | `200` / `201` | Code audited |
| `/api/admin/media/upload` | `POST` | CSRF + `media.write` | `MediaLibraryView.tsx`, `MediaPickerModal.tsx` | `media.routes.ts` | `201` | Code audited |
| `/api/admin/media/:id` | `DELETE` | CSRF + `media.delete` | `MediaLibraryView.tsx` | `media.routes.ts` | `200` | Code audited |
| `/api/admin/users` | `GET`/`POST` | `users.read` / `users.write` | `AccessControlView.tsx` | `users.routes.ts` | `200` / `201` | Verified 401 (`backend.test.ts`) |
| `/api/admin/users/:id` | `PATCH` | CSRF + `users.write` | `AccessControlView.tsx` | `users.routes.ts` | `200` | Code audited |
| `/api/admin/users/:id/reset-password` | `POST` | CSRF + `users.write` | `AccessControlView.tsx` | `users.routes.ts` | `200` | Code audited |
| `/api/admin/users/:id/revoke-sessions` | `POST` | CSRF + `users.write` | `AccessControlView.tsx` | `users.routes.ts` | `200` | Code audited |
| `/api/admin/roles` | `GET` | `roles.read` | `AccessControlView.tsx` | `roles.routes.ts` | `200` `{ roles, permissions }` | Code audited |
| `/api/admin/roles/:id/permissions` | `PUT` | CSRF + `roles.write` | `AccessControlView.tsx` | `roles.routes.ts` | `200` | Code audited |
| `/api/admin/audit-logs` | `GET` | `audit.read` | `AccessControlView.tsx` | `audit.routes.ts` | `200` | Verified 401 (`backend.test.ts`) |

## Known Missing Optional CMS Endpoints (Frontend Views Exist, Not Yet in v1 PostgreSQL Backend)

These optional CMS module endpoints return `404` on writes (read handlers return safe empty arrays/objects):
- `POST/PUT/DELETE /api/admin/blog/posts`, `/api/admin/blog/categories`
- `POST/PUT/DELETE /api/admin/services`, `/api/admin/services/reorder`
- `POST/PUT/DELETE /api/admin/testimonials`
- `PUT /api/admin/settings/general`, `/header-footer`, `/navigation`, `/seo`
- `PUT /api/admin/profile`
- `DELETE /api/admin/pages/:id`, `POST /api/admin/pages/:id/sections`, `POST /api/admin/pages/:id/:action`
- `GET /api/public/blog/:slug`
- `POST /api/admin/media/:id/replace`, `PUT /api/admin/media/:id`
- `POST /api/admin/auth/setup` (CLI bootstrap `npm run bootstrap:admin` is used in production instead for security)
