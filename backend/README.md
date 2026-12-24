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
  .env.example
```

## Database Tables (15)

`roles`, `permissions`, `admin_users`, `admin_user_roles`, `role_permissions`, `sessions`, `job_categories`, `jobs`, `candidates`, `resumes`, `applications`, `cms_pages`, `cms_sections`, `media_assets`, `audit_logs` (plus `schema_migrations`).

## Setup (Neon PostgreSQL)

1. Create a free project at https://neon.tech and copy the pooled connection string (`?sslmode=require`).
2. Copy `backend/.env.example` → `backend/.env` and set `DATABASE_URL` and `SESSION_SECRET`.
3. Install dependencies, run migrations, and seed system roles & permissions:
   ```bash
   cd backend
   npm install
   npm run migrate
   npm run seed
   ```
4. Bootstrap the first `super_admin` (never hardcoded):
   ```bash
   BOOTSTRAP_ADMIN_NAME="Your Name" \
   BOOTSTRAP_ADMIN_EMAIL="admin@smrikaamworkforce.com" \
   BOOTSTRAP_ADMIN_PASSWORD="<12+-char-strong-password>" \
   npm run bootstrap:admin
   ```
5. Start the API:
   ```bash
   npm run dev          # development
   npm run build        # compile to dist/
   npm start            # production (binds 0.0.0.0:$PORT)
   ```

## Frontend Integration (Vercel)

Set on Vercel (`staffing-service` → Settings → Environment Variables):
- `VITE_API_BASE_URL=https://<your-deployed-backend-domain>`

Ensure `CORS_ALLOWED_ORIGINS` on the backend includes `https://smrikaamworkforce.com,https://www.smrikaamworkforce.com`.
