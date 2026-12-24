# SMRIKAAM WORKFORCE — Production Resume Persistence Verification

**Date:** 2026-12-24  
**Project:** `C:\staff\Staffing_Service`  
**Mode:** Strictly read-only (no files uploaded, deleted, moved, or modified; no credentials revealed).

---

## 1. Production Storage Configuration Inspection

Inspected from [render.yaml](file:///C:/staff/Staffing_Service/backend/render.yaml), [env.ts](file:///C:/staff/Staffing_Service/backend/src/config/env.ts), [storage.ts](file:///C:/staff/Staffing_Service/backend/src/utils/storage.ts), and [.env.example](file:///C:/staff/Staffing_Service/backend/.env.example):

| Variable / Setting | Repository Default (`render.yaml`) | Codebase Usage | Live Render Runtime Value | Classification |
|---|---|---|---|---|
| `STORAGE_DRIVER` | `local` | Selects `R2StorageAdapter` when `r2`/`s3_compatible` or all 4 `R2_*` vars are set; else `LocalStorageAdapter` | Cannot inspect Render Dashboard env vars here | **NOT CONFIGURED** (in blueprint — defaults to ephemeral `local`) |
| `R2_BUCKET_NAME` | *absent* | Bucket name passed to S3 client commands | Unknown in live Render env | **NOT CONFIGURED** (in blueprint) |
| `R2_ENDPOINT` | *not used by code* | **Note:** Backend does **not** read `R2_ENDPOINT`; it constructs `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` from `R2_ACCOUNT_ID` | N/A | **NOT CONFIGURED** (code uses `R2_ACCOUNT_ID`) |
| `R2_ACCOUNT_ID` | *absent* | Required to construct R2 endpoint | Unknown in live Render env | **NOT CONFIGURED** (in blueprint) |
| `R2_ACCESS_KEY_ID` | *absent* | Required for R2 auth (never logged) | Unknown in live Render env | **NOT CONFIGURED** (in blueprint) |
| `R2_SECRET_ACCESS_KEY` | *absent* | Required for R2 auth (never logged) | Unknown in live Render env | **NOT CONFIGURED** (in blueprint) |
| `R2_PUBLIC_BASE_URL` | *absent* | Optional custom CDN domain for public **media** only (never resumes) | Unknown in live Render env | **NOT CONFIGURED** (optional) |

---

## 2. Ephemeral vs Persistent Storage Assessment

- **Blueprint (`backend/render.yaml`):** **VERIFIED FAIL (for persistence)** — `plan: free` Docker service with `STORAGE_DRIVER: local`. On Render free Docker instances, `./storage/resumes` is on **ephemeral container disk** and is wiped on every restart, spin-down, or redeploy.
- **Live Render Dashboard overrides:** **BLOCKED** — Cannot confirm whether `STORAGE_DRIVER=r2` and `R2_*` secrets were manually added in the Render Dashboard.
- **How to verify in Neon SQL (read-only, zero PII):**
  ```sql
  SELECT storage_driver, COUNT(*) AS resume_count
  FROM public.resumes
  GROUP BY storage_driver
  ORDER BY storage_driver;
  ```
  - Rows with `storage_driver = 's3_compatible'` confirm R2 object storage was active at upload time.
  - Rows with `storage_driver = 'local'` confirm files were written to ephemeral local container disk.

---

## 3. Resume Upload & Private Download Flow Audit

Inspected from [applications.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/applications/applications.routes.ts), [resumes.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/resumes/resumes.routes.ts), and [media.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/media/media.routes.ts):

| Control | Implementation | Classification |
|---|---|---|
| File type validation | `.pdf`, `.doc`, `.docx` + matching MIME type (`validateResumeFile`) | **VERIFIED PASS** |
| File size validation | `multer.memoryStorage()` limited by `MAX_RESUME_BYTES` (default 4 MB); non-empty check | **VERIFIED PASS** |
| Rollback on DB failure | `storage.deletePrivateObject(storedResume.storageKey)` called if DB transaction fails | **VERIFIED PASS** |
| Unique safe object keys | `resumes/${Date.now()}-${crypto.randomUUID()}${ext}` with `assertSafeKey()` + `resolveContainedPath()` | **VERIFIED PASS** |
| Public exposure prevention | `GET /api/public/media/:filename` serves strictly from `LOCAL_MEDIA_DIR/media` — never touches `resumes` | **VERIFIED PASS** |
| Private download auth & RBAC | `GET /api/admin/resumes/:id/download` requires `requireAuth` + `requirePermission('resumes.download')` | **VERIFIED PASS** |
| Secure download headers | `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` | **VERIFIED PASS** |
| Audit logging | Records `resumes.download` in `audit_logs` on every download | **VERIFIED PASS** |
| Unauthenticated prod probe | `GET https://api.smrikaamworkforce.com/api/admin/resumes` → `401 UNAUTHORIZED` | **VERIFIED PASS** |
| Authenticated prod download | Live download of an existing production resume | **BLOCKED** (no authorized admin session available) |

---

## 4. Safety Confirmation

- No production files uploaded, moved, downloaded, or deleted.
- No production environment variables changed.
- No credentials, secrets, or candidate PII exposed.
- No deployment or migration executed.
