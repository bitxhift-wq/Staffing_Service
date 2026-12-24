# SMRIKAAM WORKFORCE × Frappe CRM — Data Flow & Field Mapping

Date: 2026-12-24  
Workspace: `C:\staff\Staffing_Service`  
Mode: **Read-only architectural documentation**

---

## 1. Current Data Flow (As Actually Implemented Today)

### A. Public Client / Talent Shortlist Enquiry Flow
**Frappe CRM is NOT called on this path in the active backend.**

```
Website Shortlist Form (src/main.tsx:2945)
  │  POST /api/public/enquiries (JSON)
  ▼
Workforce Backend (backend/src/modules/enquiries/enquiries.routes.ts)
  │  Zod validation (SubmitEnquirySchema)
  ▼
Neon PostgreSQL — enquiries table (Migration 003)
  │  (NO crm_sync_status column, NO Frappe call)
  ▼
HTTP 201 { enquiryId, status: "new", submittedAt, message }
```

### B. Candidate Application Flow (Optional Frappe Sync — Currently DISABLED)

```
Careers Page (src/CareersPage.tsx:311) / Job Detail Page (src/cms/JobDetailPage.tsx)
  │  POST /api/public/jobs/apply (multipart/form-data + optional PDF/DOC/DOCX resume)
  ▼
Workforce Backend (backend/src/modules/applications/applications.routes.ts)
  │  1. Validate payload (SubmitApplicationSchema) & resume file (MIME/ext/size)
  │  2. Save resume binary to private storage (local disk or Cloudflare R2)
  │  3. PostgreSQL transaction:
  │       - UPSERT candidates (unique LOWER(email))
  │       - Duplicate guard (same candidate + job within 24h -> 409)
  │       - INSERT resumes (metadata only)
  │       - INSERT applications (crm_sync_status = 'pending' ONLY if FRAPPE_SYNC_ENABLED=true & creds set; else 'not_applicable')
  ▼
[Conditional Synchronous Call — currently skipped because FRAPPE_SYNC_ENABLED=false]
frappeClient.ts -> POST {FRAPPE_CRM_BASE_URL}/api/method/crm.api.candidate_application.submit_application
  │  Auth: Authorization: token <FRAPPE_API_KEY>:<FRAPPE_API_SECRET>
  │  Retries: up to 2 retries on network error / 5xx (150ms, 300ms backoff); NO retry on 4xx
  ├──► Success: UPDATE applications SET crm_sync_status='synced', crm_reference_id=..., crm_synced_at=NOW()
  │             UPDATE resumes SET frappe_file_url=... (if returned)
  └──► Failure: UPDATE applications SET crm_sync_status='failed', crm_sync_error=... (redacted)
  ▼
HTTP 201 { applicationId, applicationRef, status, submittedAt, crmSyncStatus }
```

### C. Manual Admin Retry Flow (Applications Only)

```
Authorized Admin (applications.write + CSRF)
  │  POST /api/admin/applications/:id/crm-sync
  ▼
If crm_sync_status === 'synced' -> return { ok: true, skipped: true } (duplicate guard)
Else read resume from private storage -> call submitCandidateApplicationToFrappe()
  -> UPDATE applications (status / reference / error / retry_count + 1)
  -> Record audit_logs entry ('applications.crm_sync_retry')
```

### D. Inbound Sync (Frappe CRM → Workforce)
- **Data sync:** **None.** No webhooks, polling jobs, or inbound API endpoints exist.
- **File download proxy only:** `GET /api/admin/resumes/:id/download` uses `fetchFrappePrivateFile(resume.frappe_file_url)` if `resumes.frappe_file_url` is non-empty.

---

## 2. Database Sync Schema (`002_frappe_crm_sync.sql`)

| Table | Column | Type | Purpose |
| :--- | :--- | :--- | :--- |
| `applications` | `crm_sync_status` | `VARCHAR(24)` CHECK (`not_applicable`, `pending`, `synced`, `failed`) | Tracks sync state |
| `applications` | `crm_reference_id` | `VARCHAR(160)` | Stores Frappe `application_id` / `booking_reference` / `name` |
| `applications` | `crm_sync_error` | `TEXT` | Stores redacted last error message |
| `applications` | `crm_synced_at` | `TIMESTAMPTZ` | Timestamp of successful sync |
| `applications` | `crm_retry_count` | `INT` | Number of attempts / retries |
| `resumes` | `frappe_file_url` | `TEXT` | Frappe private attachment path (`/private/files/...`) |

Index: `idx_applications_crm_sync_status` (partial index on `crm_sync_status IN ('pending', 'failed')`).  
Note: `enquiries` table currently has **none** of these columns.

---

## 3. Existing Field Mappings

### A. Candidate Application (`frappeClient.ts` → Frappe `submit_application`)
| Workforce Field | Frappe FormData Field | Transformation |
| :--- | :--- | :--- |
| `fullName` | `applicant_name` | Trimmed |
| `email` | `email` | Trimmed, lowercased |
| `phone` | `phone` | Trimmed |
| `location` | `current_location` | Trimmed |
| `preferredFunction` | `preferred_job_function` | Trimmed |
| `preferredIndustry` | `preferred_industry` | Trimmed |
| `experience` | `experience` | Trimmed |
| `env.FRONTEND_URL` | `source_website` | Default frontend origin |
| `applyingJob` + `coverNote` | `additional_information` | Joined with `\n\n`, max 2000 chars |
| `resume` file buffer | `resume` | Multipart `Blob` with sanitized filename |

### B. Legacy Talent Shortlist Payload (`src/crm.ts` — Unused by Active Backend)
| Workforce Field | Frappe JSON Field | Notes |
| :--- | :--- | :--- |
| `fullName` | `customer_name` | Trimmed |
| `companyName` | `company_name` | Trimmed |
| `email` | `email` | Trimmed |
| `phone` | `phone` | Trimmed |
| `hiringModel` | `hiring_requirement` | Trimmed |
| `requiredSkills` | `skills` | Trimmed |
| `positions` | `positions` | Trimmed |
| `details` | `message` | Trimmed |
| `context.sourceWebsite` | `source_website` | Page origin |
| `context.pageUrl` | `page_url` | Full URL |
| Constant | `source_id` | `'src_smrikaam_workforce_d0d29a'` |

---

## 4. Recommended Target Data Flow (Enquiry → Frappe CRM)

```
Website Client Enquiry Form
  │  POST /api/public/enquiries
  ▼
Workforce API -> PostgreSQL (enquiries + crm_sync_outbox row) -> HTTP 201 immediately
  │
  ▼ (Async Outbox Worker with exponential backoff & idempotency key)
Frappe CRM API (HTTPS + server-only token auth)
  │  Upsert CRM Organization / Contact / CRM Lead using Workforce enquiryId
  ▼
Update crm_sync_outbox & enquiries.crm_sync_status ('synced' / 'failed')
  + Audit log entry + Admin Retry UI for failed records
```

Candidate data, resumes, jobs, and recruitment pipeline stages remain strictly inside **SMRIKAAM Workforce**.
