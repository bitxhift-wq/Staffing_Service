# SMRIKAAM WORKFORCE — Production Deployment & Operations Guide

Target Production URL: `https://smrikaamworkforce.com`  
Admin Portal URL: `https://smrikaamworkforce.com/admin`  
Careers Portal URL: `https://smrikaamworkforce.com/careers`

> **Important Hosting Note**: The existing `.env.production` / `.vercelignore` files indicate that the old public site was built for static hosting (e.g., Vercel) with external Frappe CRM forms. A static host **cannot** run the Node 24 CMS backend or persist SQLite (`data/cms.sqlite`) and private candidate resumes (`data/resumes/`). To run the full CMS + Recruitment System in production, deploy this unified Node container (Docker / VPS / Railway / Render / Fly.io with a persistent volume).

## 1. Environment Variables (Server-Only — Never Commit Secrets)

Configure these on the production host (do **not** prefix secrets with `VITE_`):

- `NODE_ENV=production`
- `HOST=0.0.0.0`
- `PORT=4000`
- `VITE_SITE_URL=https://smrikaamworkforce.com` (build-time & sitemap URL)
- `CMS_DB_PATH=/app/data/cms.sqlite`
- `CMS_UPLOADS_DIR=/app/data/uploads`
- `CMS_RESUMES_DIR=/app/data/resumes` (private directory; never exposed as static assets)
- `CMS_SETUP_TOKEN=<strong-random-token>` (optional extra protection for one-time `/admin` setup)
- `ADMIN_INITIAL_NAME`, `ADMIN_INITIAL_EMAIL`, `ADMIN_INITIAL_PASSWORD` (optional; only used if `admin_users` is empty on first boot)

## 2. Deploy with Docker Compose

```bash
# 1. Pull tested code
git pull origin main

# 2. Build & start (persists ./data across rebuilds and restarts)
docker compose up -d --build

# 3. Verify health endpoint
curl http://127.0.0.1:4000/api/health
```

## 3. Reverse Proxy & HTTPS (Nginx Example)

Forward `https://smrikaamworkforce.com` to `http://127.0.0.1:4000` with `X-Forwarded-Proto: https` so `Secure` session cookies are enabled automatically:

```nginx
server {
    listen 443 ssl http2;
    server_name smrikaamworkforce.com www.smrikaamworkforce.com;

    ssl_certificate     /etc/letsencrypt/live/smrikaamworkforce.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/smrikaamworkforce.com/privkey.pem;

    client_max_body_size 15M;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

## 4. Backups, Migrations & Rollback

- **Automatic Pre-Migration Backups**: Every time `server/db.ts` detects a pending schema migration, it copies `cms.sqlite` to `data/backups/cms-pre-migration-<timestamp>.sqlite` before running additive SQL migrations.
- **Manual / Scheduled Backup**:
  ```bash
  npm run backup
  ```
  Schedule daily backups of `/app/data/` (`cms.sqlite`, `uploads/`, `resumes/`) to encrypted off-host object storage (e.g., S3 / GCS / R2).
- **Rollback**:
  1. Stop the container: `docker compose down`
  2. Restore the chosen backup file from `data/backups/` over `data/cms.sqlite`
  3. Checkout the previous Git tag/commit and run `docker compose up -d --build`

## 5. Production Data Safety

- Never run `git clean -fd` or delete `data/`.
- Never copy a local development database over a live production database.
- Verify `/api/health`, `/admin`, `/careers`, `/sitemap.xml`, and a draft→publish→apply test cycle immediately after each deployment.
