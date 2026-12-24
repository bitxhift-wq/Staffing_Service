# SMRIKAAM WORKFORCE — Production Readiness & Release Gate

**Date:** 2026-12-24  
**Release Decision:** **HOLD — DO NOT DEPLOY**

---

## 1. Canonical Production API Domain & Frontend Reference Audit

| Source | Configured Value | Live Probe |
|---|---|---|
| `.env.production` (`VITE_API_BASE_URL`) | `https://smrikaam-workforce-backend.onrender.com` | `200`, `database: "connected"`, `latencyMs: 2` |
| Custom API subdomain (`apiUrl.ts` doc & `.env.example`) | `https://api.smrikaamworkforce.com` | `200`, `database: "connected"`, `latencyMs: 2`, CORS `204` (`ACAO: https://www.smrikaamworkforce.com`, `ACAC: true`) |
| Frontend domain (`vercel.json`) | `https://www.smrikaamworkforce.com` | `/api/*` returns `404` (expected — Vercel serves SPA only) |
| All `src/**` API calls | Read `import.meta.env.VITE_API_BASE_URL` via `src/cms/apiUrl.ts` | Zero hardcoded backend hostnames in `src/` |

- **Recommended canonical production API domain:** **`https://api.smrikaamworkforce.com`**.
  - Same-site with `https://www.smrikaamworkforce.com` (same eTLD+1), allowing `COOKIE_SAME_SITE=Lax` instead of cross-site third-party cookies (`COOKIE_SAME_SITE=None`).
  - Avoids vendor-hostname coupling when changing hosting providers.
  - Note: **Currently `.env.production` points to `https://smrikaam-workforce-backend.onrender.com`**, so `COOKIE_SAME_SITE` must remain `None` on Render until `VITE_API_BASE_URL` is switched to `https://api.smrikaamworkforce.com` and Vercel is rebuilt.

---

## 2. R2 Configuration Contract Validation

Verified against [storage.ts](file:///C:/staff/Staffing_Service/backend/src/utils/storage.ts) and [env.ts](file:///C:/staff/Staffing_Service/backend/src/config/env.ts):

| Env Variable | Required for `r2` | Notes |
|---|---|---|
| `STORAGE_DRIVER` | Yes (`r2`) | Blueprint `backend/render.yaml` sets `r2` |
| `R2_ACCOUNT_ID` | Yes | **Backend builds `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` — it does NOT read `R2_ENDPOINT`.** |
| `R2_BUCKET_NAME` | Yes | Private R2 bucket (disable public bucket access) |
| `R2_ACCESS_KEY_ID` | Yes | Secret — never commit |
| `R2_SECRET_ACCESS_KEY` | Yes | Secret — never commit |
| `R2_PUBLIC_BASE_URL` | Optional | Public CDN domain for **media only** (never resumes) |

### Render Blueprint Behavior When R2 Variables Are Absent
- **Startup & `/api/health`:** Will **NOT** crash (lazy initialization in `getStorageAdapter()`).
- **Resume upload/download & media upload:** **WILL fail with HTTP `500 R2_NOT_CONFIGURED`** until all 4 required `R2_*` vars are populated in Render Dashboard.
- **Pre-deployment check script:** Run [check-prod-env.mjs](file:///C:/staff/Staffing_Service/backend/scripts/check-prod-env.mjs) inside Render Shell (never prints secrets):
  ```bash
  node scripts/check-prod-env.mjs
  ```

---

## 3. Release Gate Checklist & Exact Blockers

| Gate | Status | Notes |
|---|---|---|
| Backend typecheck, 35/35 Vitest, build | **FIXED AND VERIFIED** | Exit `0` |
| Root `typecheck:server`, 7/7 tests, SSR build | **FIXED AND VERIFIED** | Exit `0` |
| Isolated PG 17 E2E (13/13 checks) | **FIXED AND VERIFIED** | Full CRUD, RBAC, resume byte check, cleanup to `0` rows |
| Prod `/api/health`, CORS & unauth `401` | **PRODUCTION VERIFIED** | Both Render & custom domain healthy |
| Neon `schema_migrations` (`001`–`004`) read-only check | **BLOCKED — ACCESS REQUIRED** | Run SQL checklist below |
| Prod `applications`, `enquiries`, `resumes` schemas & counts | **BLOCKED — ACCESS REQUIRED** | Run SQL checklist below |
| Render `R2_*` env var presence check | **NOT CONFIGURED / BLOCKED** | Run `node scripts/check-prod-env.mjs` in Render Shell |
| Backup & SHA-256 migration of existing `local` resumes | **BLOCKED — ACCESS REQUIRED** | Inventory first before any redeploy |
| Authenticated prod smoke test | **BLOCKED — ACCESS REQUIRED** | After approval & deployment |

---

## 4. Operator Checklist — Neon Read-Only SQL Verification

Run **only these `SELECT` queries** in Neon SQL console (zero mutations, zero PII):

```sql
-- 1. Applied migrations
SELECT id, applied_at FROM public.schema_migrations ORDER BY id;

-- 2. Applications & enquiries presence + row counts
SELECT
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='applications') AS applications_col_count,
  to_regclass('public.enquiries') AS enquiries_table,
  (SELECT COUNT(*) FROM public.jobs WHERE deleted_at IS NULL) AS active_jobs,
  (SELECT COUNT(*) FROM public.applications) AS total_applications,
  (SELECT COUNT(*) FROM public.resumes) AS total_resumes;

-- 3. Resume storage driver inventory
SELECT storage_driver, COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS total_bytes
FROM public.resumes
GROUP BY storage_driver
ORDER BY storage_driver;
```

*(Full column-by-column queries are in [PRODUCTION_DB_MIGRATION_VERIFICATION.md](file:///C:/staff/Staffing_Service/PRODUCTION_DB_MIGRATION_VERIFICATION.md).)*

---

## 5. Backup & Rollback Sequence

### Database Migrations (`001`–`004`)
1. Record pre-migration `schema_migrations` and row counts (Step 4 above).
2. Create a named Neon branch / snapshot backup.
3. Dry-run `npm --prefix backend run migrate` against the branch first.
4. On approval, apply additive migrations (`002`–`004` only if missing). Each file runs in its own `BEGIN`/`COMMIT` transaction.
5. **Rollback:** Failing migration auto-rolls back; for post-migration issues, restore the Neon branch/snapshot. Never run `DROP TABLE` or `TRUNCATE`.

### Existing Resume Files
1. If any `resumes` rows have `storage_driver = 'local'`, back up `./storage/resumes/` from Render **before** any redeploy.
2. Upload each file to the private R2 bucket using the **exact same `storage_key`**.
3. Verify `SHA-256` checksum matches `resumes.sha256` before updating `storage_driver = 's3_compatible'`.
4. **Rollback:** Keep original files and DB references untouched until all checksums match and explicit deletion approval is given.
