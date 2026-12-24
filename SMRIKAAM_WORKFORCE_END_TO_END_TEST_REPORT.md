# SMRIKAAM WORKFORCE — End-to-End Test Report

**Date:** 2026-12-24  
**Environment:** Isolated Docker `postgres:17-alpine` (`127.0.0.1:5433/smrikaam_workforce_dev`) + local filesystem storage (`STORAGE_DRIVER=local`, `FRAPPE_SYNC_ENABLED=false`)

---

## 1. Isolated Full-Stack E2E Results (`full-recovery-e2e.mjs`)

| # | Scenario | Result | Evidence |
|---|---|---|---|
| 1 | Migration idempotency (`001`–`004`) | **PASS** | All 4 migrations recorded cleanly in `schema_migrations` |
| 2 | Health & PostgreSQL connectivity | **PASS** | `200`, `database: "connected"`, `30ms` |
| 3 | Admin login & CSRF token | **PASS** | `200`, `role=super_admin` |
| 4 | RBAC denial (`viewer` role) | **PASS** | `GET /api/admin/applications` → `403`, `POST /api/admin/jobs` → `403` |
| 5 | Dashboards | **PASS** | `GET /api/admin/dashboard` → `200`, `GET /api/admin/recruitment/dashboard` → `200` |
| 6 | Job create & public listing | **PASS** | `201`, published job visible in `GET /api/public/jobs` |
| 7 | Candidate application + PDF resume upload (Frappe isolated) | **PASS** | `201`, `crmSyncStatus: "not_applicable"` |
| 8 | Applications list, filter, CSV export & status update | **PASS** | `200` (`total=1`), CSV `200`, `PUT` → `"Selected"` |
| 9 | Private resume download | **PASS** | Unauth `401`, auth `200`, `private, no-store`, `nosniff`, exact PDF bytes matched |
| 10 | Enquiries submit, list, filter, CSV export & status update | **PASS** | `201`, `200` (`total=1`), CSV `200`, `PUT` → `"In Progress"` |
| 11 | Media upload, dual-key listing & delete | **PASS** | `201` → `200` (`media` & `assets` both populated) → `200` deleted |
| 12 | Users, Roles & Audit Logs | **PASS** | All returned `200` |
| 13 | Invalid payloads & server error log check | **PASS** | Job `400`, enquiry `400`, zero `level:"error"` logs |
| 14 | Test data cleanup | **PASS** | `jobs=0, applications=0, candidates=0, resumes=0, enquiries=0, media_assets=0, admin_users=0, audit_logs=0` |

---

## 2. Not Tested Against Live Production / External Services
- Live Cloudflare R2 upload/download (no dev/prod R2 credentials configured in this environment — mocked `S3Client` unit tests passed in `backend/tests/backend.test.ts`).
- Live Frappe CRM submission (mocked client unit tests passed in `backend/tests/frappe.test.ts`).
- Authenticated production admin endpoints (no production session cookie available).
- Interactive Chrome browser UI submission (Chrome remote debugging `DevToolsActivePort` unavailable).
