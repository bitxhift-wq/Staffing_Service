import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { hasPermission, logActivity, requirePermission } from '../auth.ts'
import type { PublicContentCache } from '../cache.ts'
import { getClientIp, readJsonBody, sendError, sendJson } from '../http.ts'
import { isSafeUrl, sanitizeRichHtml, slugify } from '../security.ts'

const RESERVED_SLUGS = new Set(['admin', 'api', 'blog', 'assets', 'images', 'media'])

const ALLOWED_SECTION_TYPES = new Set([
  'hero',
  'heading',
  'rich_text',
  'image',
  'gallery',
  'cta_banner',
  'two_column',
  'testimonials',
  'contact',
  'services_grid',
  'faq'
])

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function sanitizeSectionContent(content: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...content }
  if (typeof out.richText === 'string') out.richText = sanitizeRichHtml(out.richText)
  if (typeof out.leftRichText === 'string') out.leftRichText = sanitizeRichHtml(out.leftRichText)
  if (typeof out.rightRichText === 'string') out.rightRichText = sanitizeRichHtml(out.rightRichText)
  if (typeof out.imageUrl === 'string' && !isSafeUrl(out.imageUrl)) out.imageUrl = ''
  if (typeof out.bannerImageUrl === 'string' && !isSafeUrl(out.bannerImageUrl)) out.bannerImageUrl = ''
  if (typeof out.ctaHref === 'string' && !isSafeUrl(out.ctaHref)) out.ctaHref = '#'
  if (typeof out.secondaryCtaHref === 'string' && !isSafeUrl(out.secondaryCtaHref)) out.secondaryCtaHref = '#'
  if (Array.isArray(out.gallery)) {
    out.gallery = out.gallery
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        url: typeof item.url === 'string' && isSafeUrl(item.url) ? item.url : '',
        alt: typeof item.alt === 'string' ? item.alt.slice(0, 200) : '',
        caption: typeof item.caption === 'string' ? item.caption.slice(0, 300) : ''
      }))
      .filter((item) => item.url)
  }
  return out
}

export async function handleAdminContentRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  cache: PublicContentCache
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)

  // =========================================================================
  // WEBSITE PAGES & PAGE BUILDER
  // =========================================================================
  if (pathname === '/api/admin/pages' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'pages.read', false)
    if (!admin) return true

    const rows = db.prepare(`
      SELECT
        p.*,
        u.full_name AS updated_by_name,
        (SELECT COUNT(*) FROM page_sections ps WHERE ps.page_id = p.id) AS section_count
      FROM website_pages p
      LEFT JOIN admin_users u ON u.id = p.updated_by
      ORDER BY CASE WHEN p.page_type = 'system_home' THEN 0 WHEN p.page_type = 'system_careers' THEN 1 ELSE 2 END, p.updated_at DESC
    `).all() as Array<Record<string, unknown>>

    sendJson(res, 200, {
      pages: rows.map(mapPageRow)
    })
    return true
  }

  const pageIdMatch = /^\/api\/admin\/pages\/(\d+)$/.exec(pathname)
  if (pageIdMatch && method === 'GET') {
    const admin = requirePermission(db, req, res, 'pages.read', false)
    if (!admin) return true

    const pageId = Number(pageIdMatch[1])
    const page = db.prepare('SELECT * FROM website_pages WHERE id = ?').get(pageId) as Record<string, unknown> | undefined
    if (!page) {
      sendError(res, 404, 'Page not found.')
      return true
    }
    const sections = db
      .prepare('SELECT * FROM page_sections WHERE page_id = ? ORDER BY sort_order ASC, id ASC')
      .all(pageId) as Array<Record<string, unknown>>

    sendJson(res, 200, {
      page: mapPageRow(page),
      sections: sections.map(mapSectionRow)
    })
    return true
  }

  if (pathname === '/api/admin/pages' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'pages.write')
    if (!admin) return true

    const body = await readJsonBody<{
      title?: string
      slug?: string
      description?: string
      bannerImageUrl?: string
      status?: string
      metaTitle?: string
      metaDescription?: string
      metaKeywords?: string
      canonicalUrl?: string
      ogTitle?: string
      ogDescription?: string
      ogImage?: string
      robots?: string
      sections?: Array<{
        sectionKey?: string
        sectionType?: string
        title?: string
        subtitle?: string
        content?: Record<string, unknown>
        isVisible?: boolean
      }>
    }>(req)

    const title = String(body.title || '').trim()
    if (!title) {
      sendError(res, 400, 'Page title is required.')
      return true
    }

    const rawSlug = String(body.slug || title)
    const slug = slugify(rawSlug)
    if (!slug || RESERVED_SLUGS.has(slug)) {
      sendError(res, 400, 'Invalid or reserved page slug.')
      return true
    }

    const existing = db.prepare('SELECT id FROM website_pages WHERE slug = ?').get(slug)
    if (existing) {
      sendError(res, 409, `A page with slug "${slug}" already exists.`)
      return true
    }

    const bannerImageUrl = String(body.bannerImageUrl || '').trim()
    const canonicalUrl = String(body.canonicalUrl || '').trim()
    const ogImage = String(body.ogImage || '').trim()
    if (!isSafeUrl(bannerImageUrl) || !isSafeUrl(canonicalUrl) || !isSafeUrl(ogImage)) {
      sendError(res, 400, 'Invalid URL provided in banner, canonical, or OG image.')
      return true
    }

    const requestedStatus = body.status === 'published' && hasPermission(admin, 'pages.publish') ? 'published' : 'draft'
    const publishedAt = requestedStatus === 'published' ? new Date().toISOString() : null

    const result = db.prepare(`
      INSERT INTO website_pages (
        title, slug, page_type, description, banner_image_url, status,
        meta_title, meta_description, meta_keywords, canonical_url,
        og_title, og_description, og_image, robots, published_at, created_by, updated_by
      ) VALUES (?, ?, 'custom', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      title,
      slug,
      String(body.description || '').trim(),
      bannerImageUrl,
      requestedStatus,
      String(body.metaTitle || title).trim(),
      String(body.metaDescription || body.description || '').trim(),
      String(body.metaKeywords || '').trim(),
      canonicalUrl || `/${slug}`,
      String(body.ogTitle || body.metaTitle || title).trim(),
      String(body.ogDescription || body.metaDescription || body.description || '').trim(),
      ogImage,
      String(body.robots || 'index, follow').trim(),
      publishedAt,
      admin.id,
      admin.id
    )

    const newPageId = Number(result.lastInsertRowid)
    if (Array.isArray(body.sections)) {
      const ins = db.prepare(`
        INSERT INTO page_sections (page_id, section_key, section_type, title, subtitle, content_json, sort_order, is_visible)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      body.sections.forEach((s, idx) => {
        const sType = ALLOWED_SECTION_TYPES.has(String(s.sectionType || '')) ? String(s.sectionType) : 'rich_text'
        const sanitized = sanitizeSectionContent(
          s.content && typeof s.content === 'object' ? s.content : {}
        )
        ins.run(
          newPageId,
          slugify(s.sectionKey || `${sType}-${idx + 1}`),
          sType,
          String(s.title || '').trim(),
          String(s.subtitle || '').trim(),
          JSON.stringify(sanitized),
          idx + 1,
          s.isVisible === false ? 0 : 1
        )
      })
    }

    if (requestedStatus === 'published') cache.invalidate()

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'page.created',
      resourceType: 'website_page',
      resourceId: newPageId,
      details: { title, slug, status: requestedStatus },
      ipAddress: ip
    })

    sendJson(res, 201, { id: newPageId, slug, status: requestedStatus })
    return true
  }

  if (pageIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'pages.write')
    if (!admin) return true

    const pageId = Number(pageIdMatch[1])
    const existing = db.prepare('SELECT * FROM website_pages WHERE id = ?').get(pageId) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Page not found.')
      return true
    }

    const body = await readJsonBody<Record<string, unknown>>(req)
    const title = body.title !== undefined ? String(body.title).trim() : String(existing.title)
    if (!title) {
      sendError(res, 400, 'Page title cannot be empty.')
      return true
    }

    let slug = String(existing.slug)
    if (existing.page_type === 'custom' && body.slug !== undefined) {
      const nextSlug = slugify(String(body.slug))
      if (!nextSlug || RESERVED_SLUGS.has(nextSlug)) {
        sendError(res, 400, 'Invalid or reserved page slug.')
        return true
      }
      const conflict = db.prepare('SELECT id FROM website_pages WHERE slug = ? AND id != ?').get(nextSlug, pageId)
      if (conflict) {
        sendError(res, 409, `Slug "${nextSlug}" is already in use.`)
        return true
      }
      slug = nextSlug
    }

    const bannerImageUrl =
      body.bannerImageUrl !== undefined ? String(body.bannerImageUrl).trim() : String(existing.banner_image_url)
    const canonicalUrl =
      body.canonicalUrl !== undefined ? String(body.canonicalUrl).trim() : String(existing.canonical_url)
    const ogImage = body.ogImage !== undefined ? String(body.ogImage).trim() : String(existing.og_image)

    if (!isSafeUrl(bannerImageUrl) || !isSafeUrl(canonicalUrl) || !isSafeUrl(ogImage)) {
      sendError(res, 400, 'Invalid URL in banner, canonical, or OG image.')
      return true
    }

    let status = String(existing.status)
    let publishedAt = existing.published_at as string | null
    if (body.status === 'published' || body.status === 'draft') {
      if (body.status !== status) {
        if (!hasPermission(admin, 'pages.publish')) {
          sendError(res, 403, 'Forbidden: missing permission "pages.publish".')
          return true
        }
        status = body.status
        if (status === 'published' && !publishedAt) publishedAt = new Date().toISOString()
      }
    }

    db.prepare(`
      UPDATE website_pages SET
        title = ?, slug = ?, description = ?, banner_image_url = ?, status = ?,
        meta_title = ?, meta_description = ?, meta_keywords = ?, canonical_url = ?,
        og_title = ?, og_description = ?, og_image = ?, robots = ?,
        published_at = ?, updated_by = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      title,
      slug,
      body.description !== undefined ? String(body.description).trim() : String(existing.description),
      bannerImageUrl,
      status,
      body.metaTitle !== undefined ? String(body.metaTitle).trim() : String(existing.meta_title),
      body.metaDescription !== undefined ? String(body.metaDescription).trim() : String(existing.meta_description),
      body.metaKeywords !== undefined ? String(body.metaKeywords).trim() : String(existing.meta_keywords),
      canonicalUrl,
      body.ogTitle !== undefined ? String(body.ogTitle).trim() : String(existing.og_title),
      body.ogDescription !== undefined ? String(body.ogDescription).trim() : String(existing.og_description),
      ogImage,
      body.robots !== undefined ? String(body.robots).trim() : String(existing.robots),
      publishedAt,
      admin.id,
      pageId
    )

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'page.updated',
      resourceType: 'website_page',
      resourceId: pageId,
      details: { title, slug, status },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  const pagePublishMatch = /^\/api\/admin\/pages\/(\d+)\/(publish|unpublish)$/.exec(pathname)
  if (pagePublishMatch && method === 'POST') {
    const admin = requirePermission(db, req, res, 'pages.publish')
    if (!admin) return true

    const pageId = Number(pagePublishMatch[1])
    const action = pagePublishMatch[2]
    const nextStatus = action === 'publish' ? 'published' : 'draft'

    const existing = db.prepare('SELECT id, title, slug FROM website_pages WHERE id = ?').get(pageId) as
      | { id: number; title: string; slug: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Page not found.')
      return true
    }

    db.prepare(`
      UPDATE website_pages
      SET status = ?, published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, datetime('now')) ELSE published_at END,
          updated_by = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, nextStatus, admin.id, pageId)

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: `page.${action}ed`,
      resourceType: 'website_page',
      resourceId: pageId,
      details: { title: existing.title, slug: existing.slug },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true, status: nextStatus })
    return true
  }

  if (pageIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'pages.delete')
    if (!admin) return true

    const pageId = Number(pageIdMatch[1])
    const existing = db.prepare('SELECT id, title, slug, page_type FROM website_pages WHERE id = ?').get(pageId) as
      | { id: number; title: string; slug: string; page_type: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Page not found.')
      return true
    }
    if (existing.page_type !== 'custom') {
      sendError(res, 400, 'System pages (Home and Careers) cannot be deleted.')
      return true
    }

    db.prepare('DELETE FROM website_pages WHERE id = ?').run(pageId)
    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'page.deleted',
      resourceType: 'website_page',
      resourceId: pageId,
      details: { title: existing.title, slug: existing.slug },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  const pageSectionsMatch = /^\/api\/admin\/pages\/(\d+)\/sections$/.exec(pathname)
  if (pageSectionsMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'pages.write')
    if (!admin) return true

    const pageId = Number(pageSectionsMatch[1])
    const existing = db.prepare('SELECT id, slug, title FROM website_pages WHERE id = ?').get(pageId) as
      | { id: number; slug: string; title: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Page not found.')
      return true
    }

    const body = await readJsonBody<{
      sections?: Array<{
        id?: number
        sectionKey?: string
        sectionType?: string
        title?: string
        subtitle?: string
        content?: Record<string, unknown>
        isVisible?: boolean
      }>
    }>(req)

    if (!Array.isArray(body.sections)) {
      sendError(res, 400, 'Sections array is required.')
      return true
    }

    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM page_sections WHERE page_id = ?').run(pageId)
      const ins = db.prepare(`
        INSERT INTO page_sections (page_id, section_key, section_type, title, subtitle, content_json, sort_order, is_visible)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      body.sections.forEach((s, idx) => {
        const sType = ALLOWED_SECTION_TYPES.has(String(s.sectionType || '')) ? String(s.sectionType) : 'rich_text'
        const content = sanitizeSectionContent(s.content && typeof s.content === 'object' ? s.content : {})
        ins.run(
          pageId,
          slugify(s.sectionKey || `${sType}-${idx + 1}`) || `section-${idx + 1}`,
          sType,
          String(s.title || '').trim(),
          String(s.subtitle || '').trim(),
          JSON.stringify(content),
          idx + 1,
          s.isVisible === false ? 0 : 1
        )
      })
      db.prepare("UPDATE website_pages SET updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
        admin.id,
        pageId
      )
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'page.sections_updated',
      resourceType: 'website_page',
      resourceId: pageId,
      details: { slug: existing.slug, sectionCount: body.sections.length },
      ipAddress: ip
    })

    const updatedSections = db
      .prepare('SELECT * FROM page_sections WHERE page_id = ? ORDER BY sort_order ASC, id ASC')
      .all(pageId) as Array<Record<string, unknown>>

    sendJson(res, 200, { ok: true, sections: updatedSections.map(mapSectionRow) })
    return true
  }

  // =========================================================================
  // SERVICES MANAGEMENT
  // =========================================================================
  if (pathname === '/api/admin/services' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'services.read', false)
    if (!admin) return true

    const rows = db.prepare('SELECT * FROM services ORDER BY sort_order ASC, id ASC').all() as Array<Record<string, unknown>>
    sendJson(res, 200, { services: rows.map(mapServiceRow) })
    return true
  }

  if (pathname === '/api/admin/services' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'services.write')
    if (!admin) return true

    const body = await readJsonBody<{
      title?: string
      slug?: string
      serviceType?: string
      shortDescription?: string
      fullDescription?: string
      imageUrl?: string
      targetUrl?: string
      features?: string[]
      status?: string
    }>(req)

    const title = String(body.title || '').trim()
    if (!title) {
      sendError(res, 400, 'Service title is required.')
      return true
    }

    const slug = slugify(String(body.slug || title))
    if (!slug) {
      sendError(res, 400, 'Valid service slug is required.')
      return true
    }
    if (db.prepare('SELECT id FROM services WHERE slug = ?').get(slug)) {
      sendError(res, 409, `Service slug "${slug}" already exists.`)
      return true
    }

    const imageUrl = String(body.imageUrl || '').trim()
    const targetUrl = String(body.targetUrl || '').trim()
    if (!isSafeUrl(imageUrl) || !isSafeUrl(targetUrl)) {
      sendError(res, 400, 'Invalid image or target URL.')
      return true
    }

    const maxOrderRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM services').get() as { m: number }
    const status = body.status === 'draft' ? 'draft' : 'published'
    const features = Array.isArray(body.features)
      ? body.features.map((f) => String(f).trim()).filter(Boolean)
      : []

    const resInsert = db.prepare(`
      INSERT INTO services (title, slug, service_type, short_description, full_description, image_url, target_url, features_json, status, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      title,
      slug,
      String(body.serviceType || '').trim(),
      String(body.shortDescription || '').trim(),
      String(body.fullDescription || '').trim(),
      imageUrl,
      targetUrl,
      JSON.stringify(features),
      status,
      maxOrderRow.m + 1
    )

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'service.created',
      resourceType: 'service',
      resourceId: Number(resInsert.lastInsertRowid),
      details: { title, slug, status },
      ipAddress: ip
    })

    sendJson(res, 201, { id: Number(resInsert.lastInsertRowid), slug })
    return true
  }

  if (pathname === '/api/admin/services/reorder' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'services.write')
    if (!admin) return true

    const body = await readJsonBody<{ orderedIds?: number[] }>(req)
    if (!Array.isArray(body.orderedIds)) {
      sendError(res, 400, 'orderedIds array is required.')
      return true
    }
    const upd = db.prepare("UPDATE services SET sort_order = ?, updated_at = datetime('now') WHERE id = ?")
    db.exec('BEGIN IMMEDIATE')
    try {
      body.orderedIds.forEach((id, idx) => upd.run(idx + 1, Number(id)))
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'service.reordered',
      resourceType: 'service',
      details: { count: body.orderedIds.length },
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  const serviceIdMatch = /^\/api\/admin\/services\/(\d+)$/.exec(pathname)
  if (serviceIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'services.write')
    if (!admin) return true

    const serviceId = Number(serviceIdMatch[1])
    const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(serviceId) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Service not found.')
      return true
    }

    const body = await readJsonBody<Record<string, unknown>>(req)
    const title = body.title !== undefined ? String(body.title).trim() : String(existing.title)
    if (!title) {
      sendError(res, 400, 'Service title is required.')
      return true
    }
    const slug = body.slug !== undefined ? slugify(String(body.slug)) : String(existing.slug)
    if (!slug) {
      sendError(res, 400, 'Invalid slug.')
      return true
    }
    if (db.prepare('SELECT id FROM services WHERE slug = ? AND id != ?').get(slug, serviceId)) {
      sendError(res, 409, `Slug "${slug}" already exists.`)
      return true
    }

    const imageUrl = body.imageUrl !== undefined ? String(body.imageUrl).trim() : String(existing.image_url)
    const targetUrl = body.targetUrl !== undefined ? String(body.targetUrl).trim() : String(existing.target_url)
    if (!isSafeUrl(imageUrl) || !isSafeUrl(targetUrl)) {
      sendError(res, 400, 'Invalid image or target URL.')
      return true
    }

    const featuresJson = Array.isArray(body.features)
      ? JSON.stringify(body.features.map((f) => String(f).trim()).filter(Boolean))
      : String(existing.features_json)
    const status = body.status === 'draft' || body.status === 'published' ? body.status : String(existing.status)

    db.prepare(`
      UPDATE services SET
        title = ?, slug = ?, service_type = ?, short_description = ?, full_description = ?,
        image_url = ?, target_url = ?, features_json = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      title,
      slug,
      body.serviceType !== undefined ? String(body.serviceType).trim() : String(existing.service_type),
      body.shortDescription !== undefined ? String(body.shortDescription).trim() : String(existing.short_description),
      body.fullDescription !== undefined ? String(body.fullDescription).trim() : String(existing.full_description),
      imageUrl,
      targetUrl,
      featuresJson,
      status,
      serviceId
    )

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'service.updated',
      resourceType: 'service',
      resourceId: serviceId,
      details: { title, status },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  if (serviceIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'services.write')
    if (!admin) return true
    const serviceId = Number(serviceIdMatch[1])
    const existing = db.prepare('SELECT id, title FROM services WHERE id = ?').get(serviceId) as
      | { id: number; title: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Service not found.')
      return true
    }
    db.prepare('DELETE FROM services WHERE id = ?').run(serviceId)
    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'service.deleted',
      resourceType: 'service',
      resourceId: serviceId,
      details: { title: existing.title },
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  // =========================================================================
  // BLOG CATEGORIES & POSTS
  // =========================================================================
  if (pathname === '/api/admin/blog/categories' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'blog.read', false)
    if (!admin) return true
    const rows = db.prepare('SELECT * FROM blog_categories ORDER BY name ASC').all()
    sendJson(res, 200, { categories: rows })
    return true
  }

  if (pathname === '/api/admin/blog/categories' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'blog.write')
    if (!admin) return true
    const body = await readJsonBody<{ name?: string; description?: string }>(req)
    const name = String(body.name || '').trim()
    const slug = slugify(name)
    if (!name || !slug) {
      sendError(res, 400, 'Category name is required.')
      return true
    }
    if (db.prepare('SELECT id FROM blog_categories WHERE slug = ?').get(slug)) {
      sendError(res, 409, 'Category already exists.')
      return true
    }
    const r = db
      .prepare('INSERT INTO blog_categories (name, slug, description) VALUES (?, ?, ?)')
      .run(name, slug, String(body.description || '').trim())
    cache.invalidate()
    sendJson(res, 201, { id: Number(r.lastInsertRowid), name, slug })
    return true
  }

  const catDelMatch = /^\/api\/admin\/blog\/categories\/(\d+)$/.exec(pathname)
  if (catDelMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'blog.write')
    if (!admin) return true
    db.prepare('DELETE FROM blog_categories WHERE id = ?').run(Number(catDelMatch[1]))
    cache.invalidate()
    sendJson(res, 200, { ok: true })
    return true
  }

  if (pathname === '/api/admin/blog/posts' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'blog.read', false)
    if (!admin) return true

    db.prepare(`
      UPDATE blog_posts
      SET status = 'published', published_at = COALESCE(published_at, scheduled_at, datetime('now')), updated_at = datetime('now')
      WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND datetime(scheduled_at) <= datetime('now')
    `).run()

    const rows = db.prepare(`
      SELECT bp.*, bc.name AS category_name, bc.slug AS category_slug
      FROM blog_posts bp
      LEFT JOIN blog_categories bc ON bc.id = bp.category_id
      ORDER BY bp.updated_at DESC, bp.id DESC
    `).all() as Array<Record<string, unknown>>

    sendJson(res, 200, { posts: rows.map(mapBlogPostRow) })
    return true
  }

  const blogPostMatch = /^\/api\/admin\/blog\/posts\/(\d+)$/.exec(pathname)
  if (blogPostMatch && method === 'GET') {
    const admin = requirePermission(db, req, res, 'blog.read', false)
    if (!admin) return true
    const row = db.prepare(`
      SELECT bp.*, bc.name AS category_name, bc.slug AS category_slug
      FROM blog_posts bp
      LEFT JOIN blog_categories bc ON bc.id = bp.category_id
      WHERE bp.id = ?
    `).get(Number(blogPostMatch[1])) as Record<string, unknown> | undefined
    if (!row) {
      sendError(res, 404, 'Article not found.')
      return true
    }
    sendJson(res, 200, { post: mapBlogPostRow(row) })
    return true
  }

  if (pathname === '/api/admin/blog/posts' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'blog.write')
    if (!admin) return true

    const body = await readJsonBody<{
      title?: string
      slug?: string
      excerpt?: string
      contentHtml?: string
      featuredImageUrl?: string
      categoryId?: number | null
      tags?: string[]
      authorName?: string
      authorRole?: string
      status?: string
      scheduledAt?: string | null
      metaTitle?: string
      metaDescription?: string
      metaKeywords?: string
      canonicalUrl?: string
      ogTitle?: string
      ogDescription?: string
      ogImage?: string
      robots?: string
    }>(req)

    const title = String(body.title || '').trim()
    if (!title) {
      sendError(res, 400, 'Article title is required.')
      return true
    }
    const slug = slugify(String(body.slug || title))
    if (!slug) {
      sendError(res, 400, 'Valid article slug is required.')
      return true
    }
    if (db.prepare('SELECT id FROM blog_posts WHERE slug = ?').get(slug)) {
      sendError(res, 409, `An article with slug "${slug}" already exists.`)
      return true
    }

    const featuredImageUrl = String(body.featuredImageUrl || '').trim()
    const canonicalUrl = String(body.canonicalUrl || '').trim()
    const ogImage = String(body.ogImage || '').trim()
    if (!isSafeUrl(featuredImageUrl) || !isSafeUrl(canonicalUrl) || !isSafeUrl(ogImage)) {
      sendError(res, 400, 'Invalid image or canonical URL.')
      return true
    }

    let status: 'draft' | 'scheduled' | 'published' = 'draft'
    if (body.status === 'published' || body.status === 'scheduled') {
      if (!hasPermission(admin, 'blog.publish')) {
        sendError(res, 403, 'Forbidden: missing permission "blog.publish".')
        return true
      }
      status = body.status
    }

    const scheduledAt = status === 'scheduled' && body.scheduledAt ? new Date(body.scheduledAt).toISOString() : null
    if (status === 'scheduled' && (!scheduledAt || Number.isNaN(Date.parse(scheduledAt)))) {
      sendError(res, 400, 'Valid scheduled publish date/time is required.')
      return true
    }
    const publishedAt = status === 'published' ? new Date().toISOString() : null
    const cleanHtml = sanitizeRichHtml(String(body.contentHtml || ''))
    const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : []

    const ins = db.prepare(`
      INSERT INTO blog_posts (
        title, slug, excerpt, content_html, featured_image_url, category_id, tags_json,
        author_name, author_role, author_id, status, scheduled_at, published_at,
        meta_title, meta_description, meta_keywords, canonical_url, og_title, og_description, og_image, robots
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      title,
      slug,
      String(body.excerpt || '').trim(),
      cleanHtml,
      featuredImageUrl,
      body.categoryId ? Number(body.categoryId) : null,
      JSON.stringify(tags),
      String(body.authorName || admin.fullName).trim(),
      String(body.authorRole || admin.jobTitle).trim(),
      admin.id,
      status,
      scheduledAt,
      publishedAt,
      String(body.metaTitle || title).trim(),
      String(body.metaDescription || body.excerpt || '').trim(),
      String(body.metaKeywords || tags.join(', ')).trim(),
      canonicalUrl || `/blog/${slug}`,
      String(body.ogTitle || body.metaTitle || title).trim(),
      String(body.ogDescription || body.metaDescription || body.excerpt || '').trim(),
      ogImage || featuredImageUrl,
      String(body.robots || 'index, follow').trim()
    )

    if (status === 'published') cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'blog.created',
      resourceType: 'blog_post',
      resourceId: Number(ins.lastInsertRowid),
      details: { title, slug, status },
      ipAddress: ip
    })

    sendJson(res, 201, { id: Number(ins.lastInsertRowid), slug, status })
    return true
  }

  if (blogPostMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'blog.write')
    if (!admin) return true

    const postId = Number(blogPostMatch[1])
    const existing = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(postId) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Article not found.')
      return true
    }

    const body = await readJsonBody<Record<string, unknown>>(req)
    const title = body.title !== undefined ? String(body.title).trim() : String(existing.title)
    if (!title) {
      sendError(res, 400, 'Title is required.')
      return true
    }
    const slug = body.slug !== undefined ? slugify(String(body.slug)) : String(existing.slug)
    if (!slug) {
      sendError(res, 400, 'Invalid slug.')
      return true
    }
    if (db.prepare('SELECT id FROM blog_posts WHERE slug = ? AND id != ?').get(slug, postId)) {
      sendError(res, 409, `Slug "${slug}" already exists.`)
      return true
    }

    const featuredImageUrl =
      body.featuredImageUrl !== undefined ? String(body.featuredImageUrl).trim() : String(existing.featured_image_url)
    const canonicalUrl =
      body.canonicalUrl !== undefined ? String(body.canonicalUrl).trim() : String(existing.canonical_url)
    const ogImage = body.ogImage !== undefined ? String(body.ogImage).trim() : String(existing.og_image)
    if (!isSafeUrl(featuredImageUrl) || !isSafeUrl(canonicalUrl) || !isSafeUrl(ogImage)) {
      sendError(res, 400, 'Invalid URL.')
      return true
    }

    let status = String(existing.status)
    let publishedAt = existing.published_at as string | null
    let scheduledAt = existing.scheduled_at as string | null

    if (body.status === 'draft' || body.status === 'scheduled' || body.status === 'published') {
      if (body.status !== status && (body.status === 'published' || body.status === 'scheduled')) {
        if (!hasPermission(admin, 'blog.publish')) {
          sendError(res, 403, 'Forbidden: missing permission "blog.publish".')
          return true
        }
      }
      status = body.status
      if (status === 'published' && !publishedAt) publishedAt = new Date().toISOString()
      if (status === 'scheduled') {
        const rawSched = body.scheduledAt ? String(body.scheduledAt) : scheduledAt
        if (!rawSched || Number.isNaN(Date.parse(rawSched))) {
          sendError(res, 400, 'Valid scheduled publish date/time is required.')
          return true
        }
        scheduledAt = new Date(rawSched).toISOString()
      } else {
        scheduledAt = null
      }
    }

    const cleanHtml =
      body.contentHtml !== undefined ? sanitizeRichHtml(String(body.contentHtml)) : String(existing.content_html)
    const tagsJson = Array.isArray(body.tags)
      ? JSON.stringify(body.tags.map((t) => String(t).trim()).filter(Boolean))
      : String(existing.tags_json)

    db.prepare(`
      UPDATE blog_posts SET
        title = ?, slug = ?, excerpt = ?, content_html = ?, featured_image_url = ?, category_id = ?, tags_json = ?,
        author_name = ?, author_role = ?, status = ?, scheduled_at = ?, published_at = ?,
        meta_title = ?, meta_description = ?, meta_keywords = ?, canonical_url = ?,
        og_title = ?, og_description = ?, og_image = ?, robots = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      title,
      slug,
      body.excerpt !== undefined ? String(body.excerpt).trim() : String(existing.excerpt),
      cleanHtml,
      featuredImageUrl,
      body.categoryId !== undefined
        ? body.categoryId
          ? Number(body.categoryId)
          : null
        : existing.category_id
          ? Number(existing.category_id)
          : null,
      tagsJson,
      body.authorName !== undefined ? String(body.authorName).trim() : String(existing.author_name),
      body.authorRole !== undefined ? String(body.authorRole).trim() : String(existing.author_role),
      status,
      scheduledAt,
      publishedAt,
      body.metaTitle !== undefined ? String(body.metaTitle).trim() : String(existing.meta_title),
      body.metaDescription !== undefined ? String(body.metaDescription).trim() : String(existing.meta_description),
      body.metaKeywords !== undefined ? String(body.metaKeywords).trim() : String(existing.meta_keywords),
      canonicalUrl,
      body.ogTitle !== undefined ? String(body.ogTitle).trim() : String(existing.og_title),
      body.ogDescription !== undefined ? String(body.ogDescription).trim() : String(existing.og_description),
      ogImage,
      body.robots !== undefined ? String(body.robots).trim() : String(existing.robots),
      postId
    )

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'blog.updated',
      resourceType: 'blog_post',
      resourceId: postId,
      details: { title, slug, status },
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  if (blogPostMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'blog.write')
    if (!admin) return true
    const postId = Number(blogPostMatch[1])
    const existing = db.prepare('SELECT id, title FROM blog_posts WHERE id = ?').get(postId) as
      | { id: number; title: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Article not found.')
      return true
    }
    db.prepare('DELETE FROM blog_posts WHERE id = ?').run(postId)
    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'blog.deleted',
      resourceType: 'blog_post',
      resourceId: postId,
      details: { title: existing.title },
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  // =========================================================================
  // TESTIMONIALS
  // =========================================================================
  if (pathname === '/api/admin/testimonials' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'testimonials.read', false)
    if (!admin) return true
    const rows = db.prepare('SELECT * FROM testimonials ORDER BY sort_order ASC, id DESC').all() as Array<
      Record<string, unknown>
    >
    sendJson(res, 200, { testimonials: rows.map(mapTestimonialRow) })
    return true
  }

  if (pathname === '/api/admin/testimonials' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'testimonials.write')
    if (!admin) return true
    const body = await readJsonBody<{
      clientName?: string
      clientRole?: string
      companyName?: string
      quote?: string
      rating?: number
      avatarUrl?: string
      status?: string
    }>(req)
    const clientName = String(body.clientName || '').trim()
    const quote = String(body.quote || '').trim()
    if (!clientName || !quote) {
      sendError(res, 400, 'Client name and quote are required.')
      return true
    }
    const avatarUrl = String(body.avatarUrl || '').trim()
    if (!isSafeUrl(avatarUrl)) {
      sendError(res, 400, 'Invalid avatar URL.')
      return true
    }
    const rating = Math.min(5, Math.max(1, Number(body.rating || 5)))
    const status = body.status === 'draft' ? 'draft' : 'published'
    const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM testimonials').get() as { m: number }).m

    const ins = db.prepare(`
      INSERT INTO testimonials (client_name, client_role, company_name, quote, rating, avatar_url, status, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      clientName,
      String(body.clientRole || '').trim(),
      String(body.companyName || '').trim(),
      quote,
      rating,
      avatarUrl,
      status,
      maxOrder + 1
    )

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'testimonial.created',
      resourceType: 'testimonial',
      resourceId: Number(ins.lastInsertRowid),
      details: { clientName, status },
      ipAddress: ip
    })
    sendJson(res, 201, { id: Number(ins.lastInsertRowid) })
    return true
  }

  const testIdMatch = /^\/api\/admin\/testimonials\/(\d+)$/.exec(pathname)
  if (testIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'testimonials.write')
    if (!admin) return true
    const id = Number(testIdMatch[1])
    const existing = db.prepare('SELECT * FROM testimonials WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Testimonial not found.')
      return true
    }
    const body = await readJsonBody<Record<string, unknown>>(req)
    const clientName = body.clientName !== undefined ? String(body.clientName).trim() : String(existing.client_name)
    const quote = body.quote !== undefined ? String(body.quote).trim() : String(existing.quote)
    const avatarUrl = body.avatarUrl !== undefined ? String(body.avatarUrl).trim() : String(existing.avatar_url)
    if (!clientName || !quote) {
      sendError(res, 400, 'Client name and quote are required.')
      return true
    }
    if (!isSafeUrl(avatarUrl)) {
      sendError(res, 400, 'Invalid avatar URL.')
      return true
    }
    const rating = body.rating !== undefined ? Math.min(5, Math.max(1, Number(body.rating))) : Number(existing.rating)
    const status = body.status === 'draft' || body.status === 'published' ? body.status : String(existing.status)

    db.prepare(`
      UPDATE testimonials SET
        client_name = ?, client_role = ?, company_name = ?, quote = ?, rating = ?, avatar_url = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      clientName,
      body.clientRole !== undefined ? String(body.clientRole).trim() : String(existing.client_role),
      body.companyName !== undefined ? String(body.companyName).trim() : String(existing.company_name),
      quote,
      rating,
      avatarUrl,
      status,
      id
    )
    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'testimonial.updated',
      resourceType: 'testimonial',
      resourceId: id,
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  if (testIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'testimonials.write')
    if (!admin) return true
    db.prepare('DELETE FROM testimonials WHERE id = ?').run(Number(testIdMatch[1]))
    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'testimonial.deleted',
      resourceType: 'testimonial',
      resourceId: Number(testIdMatch[1]),
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  return false
}

export function mapPageRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    title: String(row.title),
    slug: String(row.slug),
    pageType: String(row.page_type),
    description: String(row.description || ''),
    bannerImageUrl: String(row.banner_image_url || ''),
    status: String(row.status),
    metaTitle: String(row.meta_title || ''),
    metaDescription: String(row.meta_description || ''),
    metaKeywords: String(row.meta_keywords || ''),
    canonicalUrl: String(row.canonical_url || ''),
    ogTitle: String(row.og_title || ''),
    ogDescription: String(row.og_description || ''),
    ogImage: String(row.og_image || ''),
    robots: String(row.robots || 'index, follow'),
    publishedAt: row.published_at || null,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    updatedByName: row.updated_by_name ? String(row.updated_by_name) : null,
    sectionCount: row.section_count !== undefined ? Number(row.section_count) : undefined
  }
}

export function mapSectionRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    pageId: Number(row.page_id),
    sectionKey: String(row.section_key || ''),
    sectionType: String(row.section_type),
    title: String(row.title || ''),
    subtitle: String(row.subtitle || ''),
    content: safeParseJson<Record<string, unknown>>(String(row.content_json || '{}'), {}),
    sortOrder: Number(row.sort_order),
    isVisible: Number(row.is_visible) === 1
  }
}

export function mapServiceRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    title: String(row.title),
    slug: String(row.slug),
    serviceType: String(row.service_type || ''),
    shortDescription: String(row.short_description || ''),
    fullDescription: String(row.full_description || ''),
    imageUrl: String(row.image_url || ''),
    targetUrl: String(row.target_url || ''),
    features: safeParseJson<string[]>(String(row.features_json || '[]'), []),
    status: String(row.status),
    sortOrder: Number(row.sort_order),
    updatedAt: row.updated_at
  }
}

export function mapBlogPostRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    title: String(row.title),
    slug: String(row.slug),
    excerpt: String(row.excerpt || ''),
    contentHtml: String(row.content_html || ''),
    featuredImageUrl: String(row.featured_image_url || ''),
    categoryId: row.category_id ? Number(row.category_id) : null,
    categoryName: row.category_name ? String(row.category_name) : null,
    categorySlug: row.category_slug ? String(row.category_slug) : null,
    tags: safeParseJson<string[]>(String(row.tags_json || '[]'), []),
    authorName: String(row.author_name || ''),
    authorRole: String(row.author_role || ''),
    status: String(row.status),
    scheduledAt: row.scheduled_at || null,
    publishedAt: row.published_at || null,
    metaTitle: String(row.meta_title || ''),
    metaDescription: String(row.meta_description || ''),
    metaKeywords: String(row.meta_keywords || ''),
    canonicalUrl: String(row.canonical_url || ''),
    ogTitle: String(row.og_title || ''),
    ogDescription: String(row.og_description || ''),
    ogImage: String(row.og_image || ''),
    robots: String(row.robots || 'index, follow'),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function mapTestimonialRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    clientName: String(row.client_name),
    clientRole: String(row.client_role || ''),
    companyName: String(row.company_name || ''),
    quote: String(row.quote),
    rating: Number(row.rating || 5),
    avatarUrl: String(row.avatar_url || ''),
    status: String(row.status),
    sortOrder: Number(row.sort_order),
    updatedAt: row.updated_at
  }
}
