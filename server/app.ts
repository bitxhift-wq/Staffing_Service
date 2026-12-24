import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DbContext } from './db.ts'
import { PublicContentCache } from './cache.ts'
import { applyCorsHeaders, getClientIp, sendError, sendJson, setSecurityHeaders } from './http.ts'
import { RateLimiter } from './security.ts'
import { handleAdminAuthRoutes } from './routes/adminAuth.ts'
import { handleAdminDashboardRoutes } from './routes/adminDashboard.ts'
import { handleAdminContentRoutes } from './routes/adminContent.ts'
import { handleAdminMediaRoutes } from './routes/adminMedia.ts'
import { handleAdminEnquiryRoutes } from './routes/adminEnquiries.ts'
import { handleAdminUserAndRoleRoutes } from './routes/adminUsers.ts'
import { handleAdminSettingsRoutes } from './routes/adminSettings.ts'
import { handlePublicRoutes } from './routes/publicApi.ts'
import { handleRecruitmentRoutes } from './routes/recruitment.ts'

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
}

export function createCmsHandler(
  ctx: DbContext,
  opts: { distDir?: string; serveStatic?: boolean } = {}
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const { db, uploadsDir, resumesDir } = ctx
  const cache = new PublicContentCache(60_000)
  const authLimiter = new RateLimiter()
  const adminLimiter = new RateLimiter()
  const publicLimiter = new RateLimiter()
  const distDir = path.resolve(opts.distDir || path.resolve(process.cwd(), 'dist'))
  const serveStatic = opts.serveStatic !== false

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const host = req.headers.host || '127.0.0.1'
      const url = new URL(req.url || '/', `http://${host}`)
      const pathname = decodeURIComponent(url.pathname)

      if (pathname.startsWith('/api/')) {
        const cors = applyCorsHeaders(req, res)
        if ((req.method || 'GET').toUpperCase() === 'OPTIONS') {
          setSecurityHeaders(res)
          if (!cors.allowed) {
            sendError(res, 403, 'CORS origin not allowed.', 'CORS_FORBIDDEN')
            return
          }
          res.statusCode = 204
          res.end()
          return
        }
      }

      if (pathname === '/api/health' && (req.method || 'GET').toUpperCase() === 'GET') {
        sendJson(res, 200, { ok: true, cacheVersion: cache.getVersion() })
        return
      }

      if (pathname.startsWith('/api/admin/') && req.method !== 'GET' && req.method !== 'HEAD') {
        const ip = getClientIp(req)
        const limit = adminLimiter.check(`admin:${ip}`, 180, 60 * 1000)
        if (!limit.allowed) {
          sendError(res, 429, 'Too many admin requests.', 'RATE_LIMITED', {
            'Retry-After': String(limit.retryAfterSec)
          })
          return
        }
      }

      if (await handleAdminAuthRoutes(db, req, res, pathname, authLimiter)) return
      if (await handleRecruitmentRoutes(db, req, res, pathname, url, resumesDir, cache, publicLimiter)) return
      if (await handleAdminDashboardRoutes(db, req, res, pathname, url)) return
      if (await handleAdminContentRoutes(db, req, res, pathname, cache)) return
      if (await handleAdminMediaRoutes(db, req, res, pathname, url, uploadsDir, cache)) return
      if (await handleAdminEnquiryRoutes(db, req, res, pathname, url)) return
      if (await handleAdminUserAndRoleRoutes(db, req, res, pathname)) return
      if (await handleAdminSettingsRoutes(db, req, res, pathname, cache)) return
      if (await handlePublicRoutes(db, req, res, pathname, url, cache, publicLimiter)) return

      if (pathname.startsWith('/api/')) {
        sendError(res, 404, 'API endpoint not found.')
        return
      }

      if (serveStatic && fs.existsSync(distDir)) {
        if (tryServeStaticFile(distDir, pathname, res)) return
        const fallbackIndex = path.join(distDir, 'index.html')
        if (fs.existsSync(fallbackIndex)) {
          const isValidRoute = isKnownSpaRoute(db, pathname, url)
          const html = fs.readFileSync(fallbackIndex)
          setSecurityHeaders(res)
          res.statusCode = isValidRoute ? 200 : 404
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache')
          res.end(html)
          return
        }
      }

      sendError(res, 404, 'Not found.')
    } catch (err) {
      const e = err as Error & { statusCode?: number }
      const status = e.statusCode && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500
      if (status >= 500) {
        console.error('[CMS Server Error]', e)
      }
      if (!res.headersSent) {
        sendError(res, status, status >= 500 ? 'Internal server error.' : e.message)
      }
    }
  }
}

function tryServeStaticFile(distDir: string, pathname: string, res: ServerResponse): boolean {
  const cleanRel = pathname.replace(/^\/+/, '')
  const candidate = path.resolve(distDir, cleanRel)
  if (!candidate.startsWith(distDir)) return false

  let targetFile: string | null = null
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    targetFile = candidate
  } else if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
    const idx = path.join(candidate, 'index.html')
    if (fs.existsSync(idx) && fs.statSync(idx).isFile()) {
      targetFile = idx
    }
  }

  if (!targetFile) return false
  const ext = path.extname(targetFile).toLowerCase()
  const mime = MIME_BY_EXT[ext] || 'application/octet-stream'
  const buf = fs.readFileSync(targetFile)

  setSecurityHeaders(res)
  res.statusCode = 200
  res.setHeader('Content-Type', mime)
  if (targetFile.includes(`${path.sep}assets${path.sep}`)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  } else if (ext === '.html') {
    res.setHeader('Cache-Control', 'no-cache')
  }
  res.end(buf)
  return true
}

const KNOWN_LEGACY_HOME_ROUTES = new Set([
  '/',
  '/it-staffing-services-in-coimbatore',
  '/staffing-models',
  '/models',
  '/permanent-placement',
  '/executive-search',
  '/practice-areas',
  '/key-job-functions',
  '/job-functions',
  '/offshore-teams',
  '/payroll',
  '/payroll-compliance',
  '/locations',
  '/where-we-work',
  '/faq',
  '/contact',
  '/request-shortlist'
])

function isKnownSpaRoute(db: DbContext['db'], pathname: string, url: URL): boolean {
  const norm = pathname.replace(/\/+$/, '').toLowerCase() || '/'
  if (KNOWN_LEGACY_HOME_ROUTES.has(norm)) return true
  if (norm === '/careers' || norm === '/blog') return true
  if (norm === '/admin' || norm.startsWith('/admin/')) return true
  if (norm.startsWith('/preview/')) return true

  const isPreview = url.searchParams.get('preview') === '1'

  const jobMatch = /^\/careers\/([a-z0-9_-]+)$/.exec(norm)
  if (jobMatch) {
    const slug = jobMatch[1]
    const row = isPreview
      ? db.prepare('SELECT 1 FROM jobs WHERE slug = ? AND deleted_at IS NULL').get(slug)
      : db.prepare("SELECT 1 FROM jobs WHERE slug = ? AND status = 'published' AND deleted_at IS NULL").get(slug)
    return Boolean(row)
  }

  const blogMatch = /^\/blog\/([a-z0-9_-]+)$/.exec(norm)
  if (blogMatch) {
    const slug = blogMatch[1]
    const row = isPreview
      ? db.prepare('SELECT 1 FROM blog_posts WHERE slug = ?').get(slug)
      : db.prepare("SELECT 1 FROM blog_posts WHERE slug = ? AND status = 'published'").get(slug)
    return Boolean(row)
  }

  const pagePrefixMatch = /^\/pages\/([a-z0-9_-]+)$/.exec(norm)
  const customSlugMatch = pagePrefixMatch || /^\/([a-z0-9_-]+)$/.exec(norm)
  if (customSlugMatch) {
    const slug = customSlugMatch[1]
    const row = isPreview
      ? db.prepare('SELECT 1 FROM website_pages WHERE slug = ?').get(slug)
      : db.prepare("SELECT 1 FROM website_pages WHERE slug = ? AND status = 'published'").get(slug)
    return Boolean(row)
  }

  return false
}
