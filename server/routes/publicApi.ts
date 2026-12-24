import crypto from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { authenticateRequest, hasPermission } from '../auth.ts'
import type { PublicContentCache } from '../cache.ts'
import { getClientIp, readJsonBody, sendError, sendJson, setSecurityHeaders } from '../http.ts'
import { RateLimiter, isValidEmail } from '../security.ts'
import { mapBlogPostRow, mapPageRow, mapSectionRow, mapServiceRow, mapTestimonialRow } from './adminContent.ts'

function getSetting(db: DatabaseSync, key: string): Record<string, unknown> {
  const row = db.prepare('SELECT value_json FROM website_settings WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined
  if (!row) return {}
  try {
    return JSON.parse(row.value_json) as Record<string, unknown>
  } catch {
    return {}
  }
}

function promoteScheduledPosts(db: DatabaseSync, cache: PublicContentCache): void {
  const res = db.prepare(`
    UPDATE blog_posts
    SET status = 'published', published_at = COALESCE(published_at, scheduled_at, datetime('now')), updated_at = datetime('now')
    WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND datetime(scheduled_at) <= datetime('now')
  `).run()
  if (Number(res.changes) > 0) {
    cache.invalidate()
  }
}

function sendCachedResponse(
  req: IncomingMessage,
  res: ServerResponse,
  cache: PublicContentCache,
  cacheKey: string,
  contentType: string,
  compute: () => string
): void {
  let entry = cache.get(cacheKey)
  if (!entry) {
    entry = cache.set(cacheKey, compute(), contentType)
  }
  setSecurityHeaders(res)
  res.setHeader('ETag', entry.etag)
  res.setHeader('Cache-Control', 'public, max-age=30, must-revalidate')

  const ifNoneMatch = req.headers['if-none-match']
  if (ifNoneMatch && ifNoneMatch === entry.etag) {
    res.statusCode = 304
    res.end()
    return
  }

  res.statusCode = 200
  res.setHeader('Content-Type', entry.contentType)
  res.end(entry.body)
}

export async function handlePublicRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
  cache: PublicContentCache,
  publicLimiter: RateLimiter
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)

  // Dynamic /sitemap.xml
  if (pathname === '/sitemap.xml' && method === 'GET') {
    promoteScheduledPosts(db, cache)
    const siteUrl = (process.env.VITE_SITE_URL || `http://${req.headers.host || '127.0.0.1:4173'}`).replace(/\/$/, '')
    sendCachedResponse(req, res, cache, `sitemap:${siteUrl}`, 'application/xml; charset=utf-8', () => {
      const seoDefaults = getSetting(db, 'seo_defaults')
      const urls: Array<{ loc: string; lastmod: string }> = []
      const pages = db
        .prepare("SELECT slug, page_type, canonical_url, robots, updated_at FROM website_pages WHERE status = 'published'")
        .all() as Array<{ slug: string; page_type: string; canonical_url: string; robots: string; updated_at: string }>

      for (const p of pages) {
        if ((p.robots || '').toLowerCase().includes('noindex')) continue
        if (p.page_type === 'system_home') {
          urls.push({ loc: `${siteUrl}/`, lastmod: String(p.updated_at).slice(0, 10) })
        } else if (p.page_type === 'system_careers') {
          if (seoDefaults.includeCareersInSitemap !== false) {
            urls.push({ loc: `${siteUrl}/careers`, lastmod: String(p.updated_at).slice(0, 10) })
          }
        } else {
          urls.push({ loc: `${siteUrl}/${p.slug}`, lastmod: String(p.updated_at).slice(0, 10) })
        }
      }

      if (seoDefaults.includeBlogInSitemap !== false) {
        const posts = db
          .prepare("SELECT slug, robots, updated_at FROM blog_posts WHERE status = 'published'")
          .all() as Array<{ slug: string; robots: string; updated_at: string }>
        if (posts.length > 0) {
          urls.push({ loc: `${siteUrl}/blog`, lastmod: String(posts[0].updated_at).slice(0, 10) })
        }
        for (const post of posts) {
          if ((post.robots || '').toLowerCase().includes('noindex')) continue
          urls.push({ loc: `${siteUrl}/blog/${post.slug}`, lastmod: String(post.updated_at).slice(0, 10) })
        }
      }

      const publishedJobs = db
        .prepare("SELECT slug, updated_at FROM jobs WHERE status = 'published' AND deleted_at IS NULL")
        .all() as Array<{ slug: string; updated_at: string }>
      for (const job of publishedJobs) {
        urls.push({ loc: `${siteUrl}/careers/${job.slug}`, lastmod: String(job.updated_at).slice(0, 10) })
      }

      const itemsXml = urls
        .map((u) => `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n  </url>`)
        .join('\n')

      return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${itemsXml}\n</urlset>\n`
    })
    return true
  }

  // Dynamic /robots.txt
  if (pathname === '/robots.txt' && method === 'GET') {
    const siteUrl = (process.env.VITE_SITE_URL || `http://${req.headers.host || '127.0.0.1:4173'}`).replace(/\/$/, '')
    sendCachedResponse(req, res, cache, `robots:${siteUrl}`, 'text/plain; charset=utf-8', () => {
      return [
        '# robots.txt for SMRIKAAM WORKFORCE',
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /api/admin',
        '',
        `Sitemap: ${siteUrl}/sitemap.xml`,
        ''
      ].join('\n')
    })
    return true
  }

  // GET /api/public/bootstrap
  if (pathname === '/api/public/bootstrap' && method === 'GET') {
    promoteScheduledPosts(db, cache)
    sendCachedResponse(req, res, cache, 'bootstrap', 'application/json; charset=utf-8', () => {
      const headerFooter = getSetting(db, 'header_footer')
      const navigationMenus = getSetting(db, 'navigation_menus')
      const seoDefaults = getSetting(db, 'seo_defaults')
      const siteGeneral = getSetting(db, 'site_general')

      const homePageRow = db
        .prepare("SELECT * FROM website_pages WHERE page_type = 'system_home' LIMIT 1")
        .get() as Record<string, unknown> | undefined
      const homeSections =
        homePageRow && homePageRow.status === 'published'
          ? (
              db
                .prepare('SELECT * FROM page_sections WHERE page_id = ? AND is_visible = 1 ORDER BY sort_order ASC, id ASC')
                .all(Number(homePageRow.id)) as Array<Record<string, unknown>>
            ).map(mapSectionRow)
          : []

      const careersPageRow = db
        .prepare("SELECT * FROM website_pages WHERE page_type = 'system_careers' LIMIT 1")
        .get() as Record<string, unknown> | undefined

      const customPages = db
        .prepare("SELECT id, title, slug, description, banner_image_url FROM website_pages WHERE page_type = 'custom' AND status = 'published' ORDER BY id ASC")
        .all() as Array<Record<string, unknown>>

      const services = (
        db
          .prepare("SELECT * FROM services WHERE status = 'published' ORDER BY sort_order ASC, id ASC")
          .all() as Array<Record<string, unknown>>
      ).map(mapServiceRow)

      const testimonials = (
        db
          .prepare("SELECT * FROM testimonials WHERE status = 'published' ORDER BY sort_order ASC, id DESC")
          .all() as Array<Record<string, unknown>>
      ).map(mapTestimonialRow)

      const blogCategories = db.prepare('SELECT id, name, slug, description FROM blog_categories ORDER BY name ASC').all()

      const recentPosts = (
        db
          .prepare(`
            SELECT bp.*, bc.name AS category_name, bc.slug AS category_slug
            FROM blog_posts bp
            LEFT JOIN blog_categories bc ON bc.id = bp.category_id
            WHERE bp.status = 'published'
            ORDER BY COALESCE(bp.published_at, bp.created_at) DESC
            LIMIT 6
          `)
          .all() as Array<Record<string, unknown>>
      ).map(mapBlogPostRow)

      return JSON.stringify({
        version: cache.getVersion(),
        headerFooter,
        navigationMenus,
        seoDefaults,
        siteGeneral,
        homePage: homePageRow ? { ...mapPageRow(homePageRow), sections: homeSections } : null,
        careersPage: careersPageRow ? mapPageRow(careersPageRow) : null,
        customPages: customPages.map((p) => ({
          id: Number(p.id),
          title: String(p.title),
          slug: String(p.slug),
          description: String(p.description || ''),
          bannerImageUrl: String(p.banner_image_url || '')
        })),
        services,
        testimonials,
        blogCategories,
        recentPosts
      })
    })
    return true
  }

  // GET /api/public/pages/:slug (supports ?preview=1 ONLY when authenticated admin has pages.read)
  const pageSlugMatch = /^\/api\/public\/pages\/([a-zA-Z0-9_-]+)$/.exec(pathname)
  if (pageSlugMatch && method === 'GET') {
    const slug = pageSlugMatch[1].toLowerCase()
    const isPreview = url.searchParams.get('preview') === '1'
    if (isPreview) {
      const admin = authenticateRequest(db, req)
      if (!admin || !hasPermission(admin, 'pages.read')) {
        sendError(res, 403, 'Preview requires authenticated admin access.')
        return true
      }
      const row = db.prepare('SELECT * FROM website_pages WHERE slug = ?').get(slug) as
        | Record<string, unknown>
        | undefined
      if (!row) {
        sendError(res, 404, 'Page not found.')
        return true
      }
      const sections = (
        db
          .prepare('SELECT * FROM page_sections WHERE page_id = ? ORDER BY sort_order ASC, id ASC')
          .all(Number(row.id)) as Array<Record<string, unknown>>
      ).map(mapSectionRow)
      sendJson(res, 200, { page: mapPageRow(row), sections, isPreview: true })
      return true
    }

    sendCachedResponse(req, res, cache, `page:${slug}`, 'application/json; charset=utf-8', () => {
      const row = db
        .prepare("SELECT * FROM website_pages WHERE slug = ? AND status = 'published'")
        .get(slug) as Record<string, unknown> | undefined
      if (!row) {
        return JSON.stringify({ notFound: true })
      }
      const sections = (
        db
          .prepare('SELECT * FROM page_sections WHERE page_id = ? AND is_visible = 1 ORDER BY sort_order ASC, id ASC')
          .all(Number(row.id)) as Array<Record<string, unknown>>
      ).map(mapSectionRow)
      return JSON.stringify({ page: mapPageRow(row), sections, isPreview: false })
    })
    return true
  }

  // GET /api/public/blog
  if (pathname === '/api/public/blog' && method === 'GET') {
    promoteScheduledPosts(db, cache)
    const category = (url.searchParams.get('category') || '').trim().toLowerCase()
    const tag = (url.searchParams.get('tag') || '').trim().toLowerCase()
    const q = (url.searchParams.get('q') || '').trim().toLowerCase()

    const rows = (
      db
        .prepare(`
          SELECT bp.*, bc.name AS category_name, bc.slug AS category_slug
          FROM blog_posts bp
          LEFT JOIN blog_categories bc ON bc.id = bp.category_id
          WHERE bp.status = 'published'
          ORDER BY COALESCE(bp.published_at, bp.created_at) DESC
        `)
        .all() as Array<Record<string, unknown>>
    ).map(mapBlogPostRow)

    const filtered = rows.filter((p) => {
      if (category && (p.categorySlug || '').toLowerCase() !== category) return false
      if (tag && !p.tags.some((t) => t.toLowerCase() === tag)) return false
      if (q) {
        const hay = `${p.title} ${p.excerpt} ${p.tags.join(' ')} ${p.categoryName || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const categories = db.prepare('SELECT id, name, slug, description FROM blog_categories ORDER BY name ASC').all()
    sendJson(res, 200, { posts: filtered, categories })
    return true
  }

  // GET /api/public/blog/:slug
  const blogSlugMatch = /^\/api\/public\/blog\/([a-zA-Z0-9_-]+)$/.exec(pathname)
  if (blogSlugMatch && method === 'GET') {
    promoteScheduledPosts(db, cache)
    const slug = blogSlugMatch[1].toLowerCase()
    const isPreview = url.searchParams.get('preview') === '1'

    if (isPreview) {
      const admin = authenticateRequest(db, req)
      if (!admin || !hasPermission(admin, 'blog.read')) {
        sendError(res, 403, 'Preview requires authenticated admin access.')
        return true
      }
      const row = db
        .prepare(`
          SELECT bp.*, bc.name AS category_name, bc.slug AS category_slug
          FROM blog_posts bp
          LEFT JOIN blog_categories bc ON bc.id = bp.category_id
          WHERE bp.slug = ?
        `)
        .get(slug) as Record<string, unknown> | undefined
      if (!row) {
        sendError(res, 404, 'Article not found.')
        return true
      }
      sendJson(res, 200, { post: mapBlogPostRow(row), isPreview: true })
      return true
    }

    const row = db
      .prepare(`
        SELECT bp.*, bc.name AS category_name, bc.slug AS category_slug
        FROM blog_posts bp
        LEFT JOIN blog_categories bc ON bc.id = bp.category_id
        WHERE bp.slug = ? AND bp.status = 'published'
      `)
      .get(slug) as Record<string, unknown> | undefined
    if (!row) {
      sendError(res, 404, 'Article not found.')
      return true
    }
    sendJson(res, 200, { post: mapBlogPostRow(row), isPreview: false })
    return true
  }

  // POST /api/public/enquiries
  if (pathname === '/api/public/enquiries' && method === 'POST') {
    const limit = publicLimiter.check(`enquiry:${ip}`, 15, 15 * 60 * 1000)
    if (!limit.allowed) {
      sendError(res, 429, 'Too many enquiries submitted. Please try again later.', 'RATE_LIMITED', {
        'Retry-After': String(limit.retryAfterSec)
      })
      return true
    }

    const body = await readJsonBody<{
      fullName?: string
      companyName?: string
      email?: string
      phone?: string
      hiringModel?: string
      requiredSkills?: string
      positions?: string
      details?: string
      source?: string
    }>(req)

    const fullName = String(body.fullName || '').trim().slice(0, 120)
    const companyName = String(body.companyName || '').trim().slice(0, 150)
    const email = String(body.email || '').trim().toLowerCase().slice(0, 200)
    const phone = String(body.phone || '').trim().slice(0, 40)

    if (!fullName || !email || !phone) {
      sendError(res, 400, 'Full name, email, and phone number are required.')
      return true
    }
    if (!isValidEmail(email)) {
      sendError(res, 400, 'Please provide a valid email address.')
      return true
    }

    const referenceId = `ENQ-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`

    const source = ['shortlist_form', 'careers_form', 'contact_section'].includes(String(body.source || ''))
      ? String(body.source)
      : 'shortlist_form'

    db.prepare(`
      INSERT INTO contact_enquiries (
        reference_id, source, full_name, company_name, email, phone,
        hiring_model, required_skills, positions, details, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New')
    `).run(
      referenceId,
      source,
      fullName,
      companyName,
      email,
      phone,
      String(body.hiringModel || '').trim().slice(0, 120),
      String(body.requiredSkills || '').trim().slice(0, 500),
      String(body.positions || '').trim().slice(0, 50),
      String(body.details || '').trim().slice(0, 3000)
    )

    sendJson(res, 201, {
      status: 'success',
      referenceId,
      message: 'Your enquiry has been recorded by SMRIKAAM WORKFORCE.'
    })
    return true
  }

  return false
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
