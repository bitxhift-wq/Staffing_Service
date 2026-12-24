# SMRIKAAM WORKFORCE — Resume Storage Migration Plan

**Date:** 2026-12-24  
**Target Storage:** Private Cloudflare R2 bucket via `R2StorageAdapter` (`storage_driver = 's3_compatible'`)

---

## Required Render Environment Variables (Never Commit Secrets)

```env
STORAGE_DRIVER=r2
R2_ACCOUNT_ID=<cloudflare-account-id>
R2_BUCKET_NAME=<private-bucket-name>
R2_ACCESS_KEY_ID=<r2-api-token-access-key>
R2_SECRET_ACCESS_KEY=<r2-api-token-secret-key>
# Optional — public CDN domain for public media ONLY (never bind to resumes/)
R2_PUBLIC_BASE_URL=
```

> **Important:** The backend reads `R2_ACCOUNT_ID` (not `R2_ENDPOINT`) and constructs `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`.

---

## Existing Resume Preservation & Resumable Migration Steps

1. **Inventory (read-only SQL, zero PII):**
   ```sql
   SELECT storage_driver, COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS total_bytes
   FROM public.resumes
   GROUP BY storage_driver;
   ```
2. **Identify physical locations:**
   - `storage_driver = 's3_compatible'`: Already in object storage.
   - `storage_driver = 'local'`: Located under `LOCAL_RESUMES_DIR` (`./storage/resumes/<storage_key>`) on the container disk. **Back up immediately before any redeploy.**
3. **Resumable copy & checksum verification:**
   - For each `local` row where the physical file exists, upload to R2 under the **exact same `storage_key`** (`resumes/...`) with `Cache-Control: private, no-store`.
   - Re-read the object SHA-256 checksum and verify it matches `resumes.sha256` before updating `storage_driver = 's3_compatible'`.
   - Log missing local files separately without deleting their DB metadata rows.
4. **Never delete originals** until every migrated file count and checksum matches and explicit approval is given.
5. **Security verification:** Confirm the R2 bucket has **public access disabled**, and verify `GET /api/admin/resumes/:id/download` returns `401` unauthenticated and `200` with `Cache-Control: private, no-store` for authorized `resumes.download` admins.
