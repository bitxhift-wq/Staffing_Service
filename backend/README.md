# SMRIKAAM WORKFORCE — Backend API (Neon PostgreSQL)

Clean, standalone Node.js 24 + TypeScript + Express.js backend for **SMRIKAAM WORKFORCE** using **Neon PostgreSQL**.

## Stack

- **Runtime:** Node.js 24 LTS + TypeScript (`NodeNext` ESM)
- **Framework:** Express.js
- **Database:** Neon PostgreSQL (`pg` connection pool, TLS/SSL enabled automatically)
- **Validation:** Zod
- **Security:** `scrypt` password hashing, hashed opaque sessions in PostgreSQL, `HttpOnly` + `SameSite` + `Secure` cookies, CSRF (`X-CSRF-Token`), strict CORS allowlist, Helmet headers, Express rate limiting, server-side RBAC, audit logging
- **Storage:** Adapter pattern separating public media from private candidate resumes (`local` for development; `s3_compatible` placeholder for production object storage such as Cloudflare R2 / AWS S3 / Backblaze B2)
- **Tests:** Vitest + Supertest

## Architecture

```text
backend/
  src/
    config/       env.ts, database.ts, cors.ts
    middleware/   auth, rbac, error, rate-limit
    modules/      auth, users, roles, jobs, applications, resumes, cms, media, audit
    utils/        crypto, errors, logger, slug, storage
    types/        index.ts
    app.ts
    server.ts
  database/
    migrations/   001_initial_schema.sql
    seeds/        roles_and_permissions.ts
    migrate.ts
    seed.ts
    bootstrap-admin.ts
  tests/          backend.test.ts
  Dockerfile
  render.yaml
  .env.example
```

## Database Tables (16 incl. `schema_migrations`)

`roles`, `permissions`, `admin_users`, `admin_user_roles`, `role_permissions`, `sessions`, `job_categories`, `jobs`, `candidates`, `resumes`, `applications`, `cms_pages`, `cms_sections`, `media_assets`, `audit_logs`, `schema_migrations`.

## Local Setup (Neon PostgreSQL)

1. Copy `backend/.env.example` → `backend/.env` and set `DATABASE_URL` (pooled Neon string with `?sslmode=verify-full`) and `SESSION_SECRET`.
2. Install dependencies, run migrations, and seed system roles & permissions:
   ```bash
   cd backend
   npm install
   npm run migrate
   npm run seed
   ```
3. Bootstrap the first `super_admin` (credentials read strictly from environment variables — never hardcoded):
   ```powershell
   # PowerShell
   $env:BOOTSTRAP_ADMIN_NAME="Your Name"
   $env:BOOTSTRAP_ADMIN_EMAIL="admin@smrikaamworkforce.com"
   $env:BOOTSTRAP_ADMIN_PASSWORD="<12+-char-strong-password>"
   npm run bootstrap:admin
   ```
4. Start the API:
   ```bash
   npm run dev          # development
   npm run build        # compile to dist/
   npm start            # production (binds 0.0.0.0:$PORT)
   ```

## Free Production Deployment (Render + Neon + Vercel)

> **Important:** Render's free web service has an **ephemeral filesystem** and sleeps after inactivity. For persistent production candidate resumes and CMS media, wire an S3-compatible bucket (e.g., Cloudflare R2 Free tier — 10 GB/month) into `S3CompatibleStorageAdapter` in `src/utils/storage.ts`.

1. **Create Web Service on Render (Blueprint):**
   - Go to https://dashboard.render.com → **New +** → **Blueprint**.
   - Select `bitxhift-wq/Staffing_Service`, branch `main`, using [backend/render.yaml](render.yaml).
   - Region: **Singapore** (matches your Neon AWS Singapore region for low latency).
2. **Set secrets in Render Environment Variables:**
   - `DATABASE_URL`: your Neon pooled connection string (`?sslmode=verify-full`).
   - `SESSION_SECRET`: generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
3. **Cookie note:**
   - If hosted on `*.onrender.com` (different domain from `smrikaamworkforce.com`), keep `COOKIE_SAME_SITE=None` (HTTPS `Secure` is automatic in production).
   - If using a custom API subdomain (`api.smrikaamworkforce.com`), set `COOKIE_SAME_SITE=Lax` for same-site cookies.
4. **Verify health check:**
   - `curl https://<your-service>.onrender.com/api/health`
   - Expected: `{"ok":true,"service":"smrikaam-workforce-backend","database":"connected",...}`
5. **Connect Vercel frontend:**
   - In Vercel (`staffing-service` → Settings → Environment Variables), set:
     `VITE_API_BASE_URL=https://<your-deployed-backend-domain>`
   - Redeploy Vercel production.
   - *(Note)* Align the remaining frontend/backend API path & response shape differences before switching production traffic over.

## Important Security Notes

- Never commit `backend/.env` or paste database credentials into chat or code.
- Never prefix backend secrets with `VITE_`.
- Always rotate any credential that was pasted into a prompt or terminal log.
