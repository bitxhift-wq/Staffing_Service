# SMRIKAAM WORKFORCE × Frappe CRM — Complete Integration Audit

Date: 2026-12-24  
Workspace: `C:\staff\Staffing_Service`  
Mode: **Read-only audit** (no code, migrations, credentials, or deployment configs were modified)

---

## 1. Executive Summary & Exact Integration Purpose

Frappe CRM (`https://smrikaam-crm.nvi.frappe.cloud`) was originally integrated with SMRIKAAM Workforce as a **legacy front-end intake backend** for two public website workflows:
1. **Talent Shortlist / Client Enquiries** (`crm.api.booking_hub.submit_talent_enquiry`)
2. **Candidate Applications + Resume Uploads** (`crm.api.candidate_application.submit_application`)

When the standalone Node.js + Express + Neon PostgreSQL backend (`backend/`) was introduced, the architecture shifted so Workforce owns its own PostgreSQL database and **optionally mirrors candidate applications** to Frappe CRM server-side.

> **Critical Architectural Finding:** In the **current active backend (`backend/`)**, Frappe CRM is **disabled (`FRAPPE_SYNC_ENABLED=false`)**, has **no API credentials configured**, and is **only wired to candidate applications**—NOT to company/client enquiries, leads, contacts, organizations, or deals.

---

## 2. Business Purpose Matrix: Intended vs. Actually Implemented

| Business Purpose | Intended Role | Actual Status in `backend/` & Active Frontend |
| :--- | :--- | :--- |
| 1. Company / client enquiries | Create sales lead in Frappe CRM | **NOT IMPLEMENTED** in `backend/` (`POST /api/public/enquiries` saves only to PostgreSQL; `src/crm.ts` has an unused legacy browser helper `submit_talent_enquiry`) |
| 2. Lead management (`CRM Lead`) | Capture & qualify hiring prospects | **NOT IMPLEMENTED** (no `CRM Lead` references anywhere in codebase) |
| 3. Client organization management (`CRM Organization`) | Track client companies | **NOT IMPLEMENTED** |
| 4. Contact management | Track client contacts | **NOT IMPLEMENTED** |
| 5. Sales pipeline / Deals (`CRM Deal`) | Convert qualified leads to deals | **NOT IMPLEMENTED** |
| 6. Sales follow-ups | Tasks, calls, reminders | **NOT IMPLEMENTED** |
| 7. Customer relationship history | Notes/activity timeline | **NOT IMPLEMENTED** |
| 8. Email & communication tracking | Sync emails / notifications | **NOT IMPLEMENTED** |
| 9. Support tickets | Post-sale support | **NOT IMPLEMENTED** |
| 10. Customer onboarding | Post-deal handoff | **NOT IMPLEMENTED** |
| *(Actual)* Candidate application mirroring | Push candidate + resume to Frappe | **PARTIALLY IMPLEMENTED / DISABLED** (`backend/src/utils/frappeClient.ts` + `applications.routes.ts`, disabled via `FRAPPE_SYNC_ENABLED=false`) |
| *(Actual)* Private resume fetch from Frappe | Download `frappe_file_url` via admin API | **IMPLEMENTED BUT NOT VERIFIED** (`fetchFrappePrivateFile` in `frappeClient.ts`) |

---

## 3. Complete Inventory of Related Source Files

### Active Backend (`backend/`)
- [002_frappe_crm_sync.sql](file:///C:/staff/Staffing_Service/backend/database/migrations/002_frappe_crm_sync.sql) — additive columns on `applications` (`crm_sync_status`, `crm_reference_id`, `crm_sync_error`, `crm_synced_at`, `crm_retry_count`) and `resumes` (`frappe_file_url`).
- [003_enquiries_and_application_fields.sql](file:///C:/staff/Staffing_Service/backend/database/migrations/003_enquiries_and_application_fields.sql) — creates `enquiries` table (no `crm_sync_*` columns).
- [env.ts](file:///C:/staff/Staffing_Service/backend/src/config/env.ts) — defines `FRAPPE_CRM_BASE_URL`, `FRAPPE_API_KEY`, `FRAPPE_API_SECRET`, `FRAPPE_CANDIDATE_APP_PATH`, `FRAPPE_SYNC_ENABLED`, `FRAPPE_TIMEOUT_MS`.
- [frappeClient.ts](file:///C:/staff/Staffing_Service/backend/src/utils/frappeClient.ts) — server-side HTTP client (`isFrappeConfigured`, `parseFrappeApiResponse`, `submitCandidateApplicationToFrappe`, `fetchFrappePrivateFile`).
- [applications.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/applications/applications.routes.ts) — sets initial `crm_sync_status`, triggers synchronous sync on `POST /api/public/applications` / `/api/public/jobs/apply` when enabled, and provides manual retry `POST /api/admin/applications/:id/crm-sync`.
- [resumes.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/resumes/resumes.routes.ts) — falls back to `fetchFrappePrivateFile(resume.frappe_file_url)` when downloading a resume synced to Frappe.
- [enquiries.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/enquiries/enquiries.routes.ts) — **no Frappe integration**.
- [render.yaml](file:///C:/staff/Staffing_Service/backend/render.yaml) — sets `FRAPPE_CRM_BASE_URL=https://smrikaam-crm.nvi.frappe.cloud`, `FRAPPE_SYNC_ENABLED="false"`; omits `FRAPPE_API_KEY` and `FRAPPE_API_SECRET`.
- [frappe.test.ts](file:///C:/staff/Staffing_Service/backend/tests/frappe.test.ts) — 7 mocked unit/auth tests.

### Frontend (`src/`)
- [crm.ts](file:///C:/staff/Staffing_Service/src/crm.ts) — legacy direct-to-Frappe payload builders and response parser (`TALENT_SHORTLIST_SOURCE_ID = 'src_smrikaam_workforce_d0d29a'`, `CAREERS_SOURCE_ID = 'src_talento_partner_portal_7def62'`). No longer called by `src/main.tsx` or `src/CareersPage.tsx` (both now post to `/api/public/*`).
- [SettingsAndProfileView.tsx](file:///C:/staff/Staffing_Service/src/cms/modules/SettingsAndProfileView.tsx) — displays a `forwardEnquiriesToFrappeCrm` checkbox (backed by missing `PUT /api/admin/settings/general` in `backend/`).
- [vite-env.d.ts](file:///C:/staff/Staffing_Service/src/vite-env.d.ts) — declares optional `VITE_CRM_BASE_URL`, `VITE_FORM_ENDPOINT`, `VITE_CAREERS_ENDPOINT` (all empty in `.env.production`).

### Legacy SQLite Backend (`server/`)
- `server/migrations.ts`, `server/routes/adminEnquiries.ts`, `server/seed.ts` — store `crm_sync_status` default `'local'` and `forwardEnquiriesToFrappeCrm: true`. Not used in production.

### Search Note
- Zero occurrences exist anywhere in the repository for: `sync_entity_to_frappe`, `CRM Lead`, `CRM Deal`, `CRM Organization`.

---

## 4. API Endpoints Related to Frappe CRM

| Endpoint | Method | Auth | Direction | Status |
| :--- | :--- | :--- | :--- | :--- |
| `/api/public/jobs/apply` & `/api/public/applications` | `POST` | Public (rate-limited) | Workforce → Frappe (if `FRAPPE_SYNC_ENABLED=true` & configured) | Optional candidate sync only |
| `/api/admin/applications/:id/crm-sync` | `POST` | Auth + CSRF + `applications.write` | Workforce → Frappe (manual retry) | Skips if already `synced` |
| `/api/admin/resumes/:id/download` | `GET` | Auth + `resumes.download` | Frappe → Workforce (proxy download) | Uses `frappe_file_url` if present |
| `/api/method/crm.api.booking_hub.submit_talent_enquiry` | `POST` | Legacy browser/Frappe | Unused by active `src/main.tsx` | Not wired in `backend/` |
| `/api/method/crm.api.candidate_application.submit_application` | `POST` | `token <key>:<secret>` | Workforce → Frappe | Implemented in `frappeClient.ts` |
| Frappe CRM connection test (`/api/admin/crm/health`) | — | — | — | **NOT IMPLEMENTED** |
| Inbound Frappe webhook | — | — | Frappe → Workforce | **NOT IMPLEMENTED** |

---

## 5. Current Integration Status

### Environment Check (Values Redacted)
| Variable | Location (`backend/.env`) | Location (`backend/render.yaml`) |
| :--- | :--- | :--- |
| `FRAPPE_CRM_BASE_URL` | `https://smrikaam-crm.nvi.frappe.cloud` | `https://smrikaam-crm.nvi.frappe.cloud` |
| `FRAPPE_API_KEY` | **EMPTY** | Not defined |
| `FRAPPE_API_SECRET` | **EMPTY** | Not defined |
| `FRAPPE_CANDIDATE_APP_PATH` | `/api/method/crm.api.candidate_application.submit_application` | Defaulted in `env.ts` |
| `FRAPPE_SYNC_ENABLED` | **`false`** | **`"false"`** |
| `FRAPPE_TIMEOUT_MS` | `15000` | Defaulted in `env.ts` |

### Capability Classification
| Capability | Classification | Evidence |
| :--- | :--- | :--- |
| Integration enabled | **NOT IMPLEMENTED / DISABLED** | `FRAPPE_SYNC_ENABLED=false` |
| Frappe base URL configured | **IMPLEMENTED AND VERIFIED** | Configured in `backend/.env` & `render.yaml` |
| API token authentication (`token key:secret`) | **IMPLEMENTED BUT NOT VERIFIED** | `buildAuthHeader()` in `frappeClient.ts`, mocked tests pass |
| API credentials available | **BLOCKED BY CREDENTIALS** | `FRAPPE_API_KEY` and `FRAPPE_API_SECRET` empty |
| Connection test endpoint | **NOT IMPLEMENTED** | No health/ping endpoint for Frappe |
| Sync status persisted (applications) | **IMPLEMENTED BUT NOT VERIFIED** | Migration `002` columns exist; not verified against live DB |
| Sync status persisted (enquiries) | **NOT IMPLEMENTED** | `enquiries` table lacks `crm_sync_*` columns |
| Failure retries (transient 5xx / network) | **PARTIALLY IMPLEMENTED** | Inline 2 retries (150ms/300ms backoff) on request; no background queue/cron worker |
| Duplicate CRM record prevention | **PARTIALLY IMPLEMENTED** | `POST /api/admin/applications/:id/crm-sync` skips if `crm_sync_status === 'synced'`; no idempotency key sent to Frappe |
| Idempotent sync operations | **PARTIALLY IMPLEMENTED** | Safe on already-synced records; network timeout after Frappe accepts can still create duplicates |
| Failed record recovery UI | **NOT IMPLEMENTED** | Manual retry endpoint exists, no Retry button or CRM status badge in `RecruitmentView.tsx` |
| API response validation | **IMPLEMENTED AND VERIFIED** | `parseFrappeApiResponse()` handles `{ message: { ... } }` envelope & HTTP errors (mocked tests pass) |

---

## 6. Security Audit Findings

- **Server-side credential isolation:** **GOOD** — `FRAPPE_API_KEY` / `FRAPPE_API_SECRET` live only in `backend/src/config/env.ts` (never in `VITE_*` variables). Secret values are redacted from error messages (`redactErrorMessage()`).
- **HTTPS enforcement:** **PARTIAL** — Production URL uses `https://`, but `frappeClient.ts` does not explicitly reject `http://` base URLs when `NODE_ENV=production`.
- **Admin access control:** **GOOD** — `POST /api/admin/applications/:id/crm-sync` requires `requireAuth`, `requireCsrf`, and `applications.write`; `resumes/:id/download` requires `requireAuth` and `resumes.download`.
- **Data minimization violation (Recommended change):** Currently the integration mirrors **candidate PII + private resumes** to Frappe CRM instead of **client/company enquiries**. This duplicates sensitive candidate data across two systems unnecessarily.
- **Resilience / Failure isolation:** **GOOD** — `submitCandidateApplicationToFrappe()` catches errors and stores `crm_sync_status='failed'` *after* the PostgreSQL transaction commits, so CRM outages do **not** break candidate applications or job creation. However, synchronous calls add latency (up to `15s × 3` retries) on the public HTTP response!
- **Webhook authentication & replay protection:** **N/A** (no webhooks exist).
- **Path validation on private file fetch:** **GOOD** — `fetchFrappePrivateFile()` rejects URLs not starting with `/private/files/` or `/files/`.
- **Tenant isolation:** **N/A** (single-tenant SMRIKAAM Workforce deployment).

---

## 7. Critical Business Workflow Test Status

| Workflow | Status | Notes |
| :--- | :--- | :--- |
| A. Website client enquiry creates a CRM lead | **NOT IMPLEMENTED** | `enquiries.routes.ts` does not call Frappe |
| B. CRM lead updated without duplicates | **NOT IMPLEMENTED** | No lead upsert / idempotency key |
| C. Client organization & contacts linked | **NOT IMPLEMENTED** | No org/contact sync |
| D. Qualified sales lead → deal | **NOT IMPLEMENTED** | No deal workflow |
| E. CRM failure does not block Workforce enquiry | **IMPLEMENTED (by decoupling)** | Enquiry saves directly to PostgreSQL |
| F. Successful sync recorded (applications) | **IMPLEMENTED BUT NOT VERIFIED** | Verified only with mocked tests (`frappe.test.ts`) |
| G. Failed sync can be retried (applications) | **IMPLEMENTED BUT NOT VERIFIED** | `POST /api/admin/applications/:id/crm-sync` exists; no UI button |
| H. Unauthorized users blocked from CRM endpoints | **IMPLEMENTED AND VERIFIED** | `401` verified in `backend/tests/frappe.test.ts` |
| I. Job creation & applications independent of CRM | **IMPLEMENTED AND VERIFIED** | `FRAPPE_SYNC_ENABLED=false`; `integration-gaps.test.ts` passes |

---

## 8. Recommended Target Architecture & Ownership

Keep strict **single-writer ownership** per entity (no uncontrolled bidirectional sync):

| Entity | System of Record | Direction |
| :--- | :--- | :--- |
| Jobs, categories, publication status | **SMRIKAAM Workforce** | Stay in Workforce |
| Candidates, applications, recruitment pipeline, resumes | **SMRIKAAM Workforce** | **Do NOT sync PII/resumes to Frappe CRM** unless business explicitly requires it |
| Website client/company enquiries (`enquiries`) | Workforce (intake) → **Frappe CRM** (sales) | One-way outbox sync: Workforce → Frappe `CRM Lead` |
| Sales leads, client contacts, organizations, deals, calls, emails, follow-ups | **Frappe CRM** | Stay in Frappe CRM |

### Implementation Roadmap (For Future Approval)
1. **Phase 1 — Enquiry Sync Foundation:** Add additive migration for `crm_sync_*` columns on `enquiries` (and a reusable `crm_sync_outbox` table with idempotency key).
2. **Phase 2 — Client Enquiry → Frappe `CRM Lead`:** Add `submitEnquiryToFrappe()` to `frappeClient.ts` (enforce HTTPS in production, send `X-Idempotency-Key` or external reference ID).
3. **Phase 3 — Async Outbox Worker:** Move sync off the synchronous HTTP request path so public form submissions return immediately (`<200ms`).
4. **Phase 4 — Admin Visibility & Retry UI:** Add CRM status badges, error details, manual Retry button, and a `GET /api/admin/crm/health` connection check for authorized admins.
5. **Phase 5 — Retire Candidate Resume Mirroring (Optional):** Confirm with business whether candidate PII should remain exclusively in Workforce + private R2 storage.
6. **Phase 6 — Remove Dead Frontend Direct-to-Frappe Code:** Clean up unused `VITE_CRM_BASE_URL` / `src/crm.ts` helpers once server-side enquiry sync is live.
