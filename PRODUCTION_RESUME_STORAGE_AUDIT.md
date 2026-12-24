# SMRIKAAM WORKFORCE — Production Resume Storage Audit

**Date:** 2026-12-24

---

## Summary of Storage Architecture

Inspected from [storage.ts](file:///C:/staff/Staffing_Service/backend/src/utils/storage.ts), [resumes.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/resumes/resumes.routes.ts), [media.routes.ts](file:///C:/staff/Staffing_Service/backend/src/modules/media/media.routes.ts), and [render.yaml](file:///C:/staff/Staffing_Service/backend/render.yaml):

| Property | Finding | Status |
|---|---|---|
| Storage adapter selection | Uses `R2StorageAdapter` (`s3_compatible`) when `STORAGE_DRIVER=r2`/`s3_compatible` **or** all 4 `R2_*` vars are present; otherwise falls back to `LocalStorageAdapter` | Verified in code |
| Default `backend/render.yaml` config | `STORAGE_DRIVER: local` on Render **free** Docker web service | **HIGH RISK — Ephemeral disk** |
| Persistence across deployments | If `R2_*` env vars are **not** configured in Render Dashboard, `LocalStorageAdapter` writes resumes to `./storage/resumes` inside the container filesystem — **all uploaded files are wiped on every restart, spin-down, or redeploy** | **Action Required** |
| Resume metadata table | Stored in PostgreSQL `resumes` table (`storage_driver`, `storage_key`, `original_filename`, `mime_type`, `size_bytes`, `sha256`, `frappe_file_url`) | Verified in schema |
| Privacy & access control | `GET /api/public/media/:filename` serves **only** `LOCAL_MEDIA_DIR/media` (never resumes). Resumes are served exclusively via `GET /api/admin/resumes/:id/download` behind `requireAuth` + `requirePermission('resumes.download')` with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`, and audit logging (`resumes.download`) | **PASS** |
| Path traversal protection | Both `LocalStorageAdapter` and `R2StorageAdapter` call `assertSafeKey()` (blocks `..`, leading `/`, `\`) and `resolveContainedPath()` | **PASS** |
| File type / size validation | `validateResumeFile()` allows only `.pdf`, `.doc`, `.docx` with matching MIME types, non-empty, up to `MAX_RESUME_BYTES` (default 4 MB) | **PASS** |
| Frappe CRM resume copy | When `FRAPPE_SYNC_ENABLED=true` and sync succeeds, `resumes.frappe_file_url` stores the Frappe private file URL; download route proxies via `fetchFrappePrivateFile()` | Verified in code |

---

## Production Data Presence & Safety

- Live production `resumes` row count and physical file existence **could not be read** without authorized Render/Neon/R2 dashboard access.
- **No PII, resume contents, or storage credentials were accessed or exposed.**
- **No files or metadata were modified or deleted.**

## Recommended Production Hardening (Requires Explicit Approval)

1. Provision a **private** Cloudflare R2 bucket (no public bucket access).
2. Set `STORAGE_DRIVER=r2`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` in the Render Dashboard environment variables (never commit secrets).
3. If any candidate resumes currently exist in PostgreSQL with `storage_driver = 'local'`, check the Render container before redeploying so existing files are backed up first.
