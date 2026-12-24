FROM node:24-alpine

WORKDIR /app

# Install dependencies using the lockfile
COPY package.json package-lock.json ./
RUN npm ci

# Copy application source and build static frontend + SSR prerendered pages
COPY . .
RUN npm run build

# Persistent data volume for SQLite DB, public media uploads, private resumes, and backups
RUN mkdir -p /app/data/uploads /app/data/resumes /app/data/backups

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000
ENV CMS_DB_PATH=/app/data/cms.sqlite
ENV CMS_UPLOADS_DIR=/app/data/uploads
ENV CMS_RESUMES_DIR=/app/data/resumes

VOLUME ["/app/data"]
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
