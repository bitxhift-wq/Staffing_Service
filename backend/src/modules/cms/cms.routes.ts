import { Router } from 'express'
import { z } from 'zod'
import { query, withTransaction } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { notFound } from '../../utils/errors.js'
import { slugify } from '../../utils/slug.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const publicCmsRouter = Router()
export const adminCmsRouter = Router()

const SectionInputSchema = z.object({
  sectionKey: z.string().trim().min(1).max(120),
  sectionType: z.string().trim().max(60).optional().default('rich_text'),
  title: z.string().max(240).optional().default(''),
  subtitle: z.string().optional().default(''),
  content: z.record(z.unknown()).optional().default({}),
  sortOrder: z.number().int().optional().default(0),
  isVisible: z.boolean().optional().default(true)
})

const CreatePageSchema = z.object({
  title: z.string().trim().min(1).max(200),
  slug: z.string().trim().max(160).optional(),
  pageType: z.string().trim().max(40).optional().default('custom'),
  description: z.string().optional().default(''),
  status: z.enum(['draft', 'published', 'archived']).optional().default('draft'),
  metaTitle: z.string().max(200).optional().default(''),
  metaDescription: z.string().optional().default(''),
  metaKeywords: z.string().optional().default(''),
  canonicalUrl: z.string().optional().default(''),
  ogTitle: z.string().max(200).optional().default(''),
  ogDescription: z.string().optional().default(''),
  ogImage: z.string().optional().default(''),
  robots: z.string().max(64).optional().default('index,follow'),
  sections: z.array(SectionInputSchema).optional()
})

const UpdatePageSchema = CreatePageSchema.partial()

// GET /api/public/cms/pages/:slug
publicCmsRouter.get('/pages/:slug', async (req, res, next) => {
  try {
    const pageRes = await query(
      `
      SELECT
        id, title, slug, page_type AS "pageType", description, status,
        meta_title AS "metaTitle", meta_description AS "metaDescription",
        meta_keywords AS "metaKeywords", canonical_url AS "canonicalUrl",
        og_title AS "ogTitle", og_description AS "ogDescription", og_image AS "ogImage",
        robots, published_at AS "publishedAt", updated_at AS "updatedAt"
      FROM cms_pages
      WHERE slug = $1 AND status = 'published'
      LIMIT 1
      `,
      [req.params.slug]
    )
    if (pageRes.rows.length === 0) throw notFound('CMS page not found.')
    const page = pageRes.rows[0]

    const sectionsRes = await query(
      `
      SELECT
        id, section_key AS "sectionKey", section_type AS "sectionType",
        title, subtitle, content, sort_order AS "sortOrder", is_visible AS "isVisible"
      FROM cms_sections
      WHERE page_id = $1 AND is_visible = TRUE
      ORDER BY sort_order ASC, created_at ASC
      `,
      [page.id]
    )

    res.json({ page: { ...page, sections: sectionsRes.rows } })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/cms/pages
adminCmsRouter.get('/pages', requireAuth, requirePermission('cms.read'), async (_req, res, next) => {
  try {
    const result = await query(
      `
      SELECT
        p.id, p.title, p.slug, p.page_type AS "pageType", p.status,
        p.meta_title AS "metaTitle", p.published_at AS "publishedAt",
        p.created_at AS "createdAt", p.updated_at AS "updatedAt",
        (SELECT COUNT(*)::int FROM cms_sections s WHERE s.page_id = p.id) AS "sectionCount"
      FROM cms_pages p
      ORDER BY p.updated_at DESC
      `
    )
    res.json({ pages: result.rows })
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/cms/pages
adminCmsRouter.post('/pages', requireAuth, requireCsrf, requirePermission('cms.write'), async (req, res, next) => {
  try {
    const input = CreatePageSchema.parse(req.body)
    const slug = slugify(input.slug || input.title) || `page-${Date.now()}`

    const created = await withTransaction(async (client) => {
      const pageRes = await client.query(
        `
        INSERT INTO cms_pages (
          title, slug, page_type, description, status,
          meta_title, meta_description, meta_keywords, canonical_url,
          og_title, og_description, og_image, robots, published_at, updated_by
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        RETURNING id, title, slug, status
        `,
        [
          input.title,
          slug,
          input.pageType,
          input.description,
          input.status,
          input.metaTitle,
          input.metaDescription,
          input.metaKeywords,
          input.canonicalUrl,
          input.ogTitle,
          input.ogDescription,
          input.ogImage,
          input.robots,
          input.status === 'published' ? new Date() : null,
          req.admin!.id
        ]
      )
      const page = pageRes.rows[0]

      if (input.sections && input.sections.length > 0) {
        for (const s of input.sections) {
          await client.query(
            `
            INSERT INTO cms_sections (page_id, section_key, section_type, title, subtitle, content, sort_order, is_visible)
            VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
            `,
            [page.id, s.sectionKey, s.sectionType, s.title, s.subtitle, JSON.stringify(s.content), s.sortOrder, s.isVisible]
          )
        }
      }
      return page
    })

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'cms.page_create',
      resourceType: 'cms_page',
      resourceId: String(created.id),
      details: { slug: created.slug, status: created.status },
      ipAddress: req.ip || ''
    })

    res.status(201).json({ page: created })
  } catch (err) {
    next(err)
  }
})

// PUT /api/admin/cms/pages/:id
adminCmsRouter.put('/pages/:id', requireAuth, requireCsrf, requirePermission('cms.write'), async (req, res, next) => {
  try {
    const input = UpdatePageSchema.parse(req.body)
    const pageId = req.params.id

    await withTransaction(async (client) => {
      const existing = await client.query('SELECT id FROM cms_pages WHERE id = $1', [pageId])
      if (existing.rows.length === 0) throw notFound('CMS page not found.')

      const sets: string[] = []
      const values: unknown[] = []
      const add = (col: string, val: unknown) => {
        values.push(val)
        sets.push(`${col} = $${values.length}`)
      }
      if (input.title !== undefined) add('title', input.title)
      if (input.slug !== undefined) add('slug', slugify(input.slug))
      if (input.description !== undefined) add('description', input.description)
      if (input.metaTitle !== undefined) add('meta_title', input.metaTitle)
      if (input.metaDescription !== undefined) add('meta_description', input.metaDescription)
      if (input.metaKeywords !== undefined) add('meta_keywords', input.metaKeywords)
      if (input.canonicalUrl !== undefined) add('canonical_url', input.canonicalUrl)
      if (input.ogTitle !== undefined) add('og_title', input.ogTitle)
      if (input.ogDescription !== undefined) add('og_description', input.ogDescription)
      if (input.ogImage !== undefined) add('og_image', input.ogImage)
      if (input.robots !== undefined) add('robots', input.robots)
      if (input.status !== undefined) {
        add('status', input.status)
        if (input.status === 'published') sets.push('published_at = COALESCE(published_at, NOW())')
      }
      add('updated_by', req.admin!.id)

      values.push(pageId)
      await client.query(`UPDATE cms_pages SET ${sets.join(', ')} WHERE id = $${values.length}`, values)

      if (input.sections) {
        await client.query('DELETE FROM cms_sections WHERE page_id = $1', [pageId])
        for (const s of input.sections) {
          await client.query(
            `
            INSERT INTO cms_sections (page_id, section_key, section_type, title, subtitle, content, sort_order, is_visible)
            VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
            `,
            [pageId, s.sectionKey, s.sectionType, s.title, s.subtitle, JSON.stringify(s.content), s.sortOrder, s.isVisible]
          )
        }
      }
    })

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'cms.page_update',
      resourceType: 'cms_page',
      resourceId: pageId,
      details: { fields: Object.keys(input) },
      ipAddress: req.ip || ''
    })

    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// PATCH /api/admin/cms/pages/:id/publish
adminCmsRouter.patch(
  '/pages/:id/publish',
  requireAuth,
  requireCsrf,
  requirePermission('cms.publish'),
  async (req, res, next) => {
    try {
      const { status } = z.object({ status: z.enum(['draft', 'published', 'archived']) }).parse(req.body)
      const result = await query(
        `
        UPDATE cms_pages
        SET status = $1,
            published_at = CASE WHEN $1 = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END,
            updated_by = $2
        WHERE id = $3
        RETURNING id, status, published_at AS "publishedAt"
        `,
        [status, req.admin!.id, req.params.id]
      )
      if (result.rows.length === 0) throw notFound('CMS page not found.')

      await recordAuditLog({
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        action: 'cms.page_publish',
        resourceType: 'cms_page',
        resourceId: req.params.id,
        details: { status },
        ipAddress: req.ip || ''
      })

      res.json({ page: result.rows[0] })
    } catch (err) {
      next(err)
    }
  }
)
