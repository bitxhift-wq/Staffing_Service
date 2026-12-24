import { Router } from 'express'
import { z } from 'zod'
import { query } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { notFound } from '../../utils/errors.js'
import { slugify } from '../../utils/slug.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const adminCompatRouter = Router()
export const publicCompatRouter = Router()

// GET /api/public/bootstrap
publicCompatRouter.get('/bootstrap', async (_req, res, next) => {
  try {
    const pagesRes = await query(
      `SELECT id, title, slug, page_type AS "pageType", meta_title AS "metaTitle", meta_description AS "metaDescription"
       FROM cms_pages WHERE status = 'published' ORDER BY updated_at DESC`
    )
    res.json({
      pages: pagesRes.rows,
      services: [],
      testimonials: [],
      settings: {}
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/public/blog (returns empty real list until blog table migration is added)
publicCompatRouter.get('/blog', (_req, res) => {
  res.json({ posts: [], categories: [] })
})

// GET /api/admin/dashboard (real Neon DB counts + recent audit logs)
adminCompatRouter.get('/dashboard', requireAuth, requirePermission('dashboard.read'), async (_req, res, next) => {
  try {
    const [jobsRes, appsRes, usersRes, pagesRes, mediaRes, logsRes] = await Promise.all([
      query<{ total: string; published: string; draft: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'published')::text AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::text AS draft
        FROM jobs WHERE deleted_at IS NULL
      `),
      query<{ total: string; new_count: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'new')::text AS new_count
        FROM applications
      `),
      query<{ total: string }>('SELECT COUNT(*)::text AS total FROM admin_users WHERE is_active = TRUE'),
      query<{ total: string }>('SELECT COUNT(*)::text AS total FROM cms_pages'),
      query<{ total: string }>('SELECT COUNT(*)::text AS total FROM media_assets'),
      query(`
        SELECT id, actor_email AS "actorEmail", action, resource_type AS "resourceType",
               resource_id AS "resourceId", created_at AS "createdAt"
        FROM audit_logs ORDER BY created_at DESC LIMIT 10
      `)
    ])

    res.json({
      stats: {
        totalJobs: Number(jobsRes.rows[0]?.total || 0),
        publishedJobs: Number(jobsRes.rows[0]?.published || 0),
        draftJobs: Number(jobsRes.rows[0]?.draft || 0),
        totalApplications: Number(appsRes.rows[0]?.total || 0),
        newApplications: Number(appsRes.rows[0]?.new_count || 0),
        activeUsers: Number(usersRes.rows[0]?.total || 0),
        totalPages: Number(pagesRes.rows[0]?.total || 0),
        totalMedia: Number(mediaRes.rows[0]?.total || 0)
      },
      recentActivities: logsRes.rows
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/recruitment/dashboard
adminCompatRouter.get('/recruitment/dashboard', requireAuth, requirePermission('jobs.read'), async (_req, res, next) => {
  try {
    const [jobsRes, appsRes, resumesRes] = await Promise.all([
      query<{ total: string; published: string; draft: string; closed: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'published')::text AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::text AS draft,
          COUNT(*) FILTER (WHERE status = 'closed')::text AS closed
        FROM jobs WHERE deleted_at IS NULL
      `),
      query<{ total: string; new_count: string; shortlisted: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'new')::text AS new_count,
          COUNT(*) FILTER (WHERE status = 'shortlisted')::text AS shortlisted
        FROM applications
      `),
      query<{ total: string }>('SELECT COUNT(*)::text AS total FROM resumes')
    ])

    res.json({
      counts: {
        totalJobs: Number(jobsRes.rows[0]?.total || 0),
        publishedJobs: Number(jobsRes.rows[0]?.published || 0),
        draftJobs: Number(jobsRes.rows[0]?.draft || 0),
        closedJobs: Number(jobsRes.rows[0]?.closed || 0),
        totalApplications: Number(appsRes.rows[0]?.total || 0),
        newApplications: Number(appsRes.rows[0]?.new_count || 0),
        shortlistedApplications: Number(appsRes.rows[0]?.shortlisted || 0),
        totalResumes: Number(resumesRes.rows[0]?.total || 0)
      }
    })
  } catch (err) {
    next(err)
  }
})

// Job categories CRUD (/api/admin/job-categories)
adminCompatRouter.get('/job-categories', requireAuth, requirePermission('jobs.read'), async (_req, res, next) => {
  try {
    const result = await query(`
      SELECT jc.id, jc.name, jc.slug, jc.description,
             (SELECT COUNT(*)::int FROM jobs j WHERE j.category_id = jc.id AND j.deleted_at IS NULL) AS "jobCount"
      FROM job_categories jc ORDER BY jc.name ASC
    `)
    res.json({ categories: result.rows })
  } catch (err) {
    next(err)
  }
})

adminCompatRouter.post('/job-categories', requireAuth, requireCsrf, requirePermission('jobs.write'), async (req, res, next) => {
  try {
    const input = z.object({ name: z.string().trim().min(2).max(120), description: z.string().max(500).optional().default('') }).parse(req.body)
    const slug = slugify(input.name)
    const result = await query(
      `INSERT INTO job_categories (name, slug, description) VALUES ($1, $2, $3) RETURNING id, name, slug, description`,
      [input.name, slug, input.description]
    )
    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'job_categories.create',
      resourceType: 'job_category',
      resourceId: String(result.rows[0].id),
      details: { name: input.name },
      ipAddress: req.ip || ''
    })
    res.status(201).json({ category: result.rows[0] })
  } catch (err) {
    next(err)
  }
})

adminCompatRouter.delete('/job-categories/:id', requireAuth, requireCsrf, requirePermission('jobs.write'), async (req, res, next) => {
  try {
    const result = await query('DELETE FROM job_categories WHERE id = $1 RETURNING id', [req.params.id])
    if (result.rows.length === 0) throw notFound('Job category not found.')
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// Profile sessions (/api/admin/profile/sessions)
adminCompatRouter.get('/profile/sessions', requireAuth, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, ip_address AS "ipAddress", user_agent AS "userAgent",
              last_seen_at AS "lastSeenAt", expires_at AS "expiresAt", created_at AS "createdAt"
       FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
       ORDER BY last_seen_at DESC`,
      [req.admin!.id]
    )
    res.json({ sessions: result.rows, currentSessionId: req.admin!.sessionId })
  } catch (err) {
    next(err)
  }
})

adminCompatRouter.delete('/profile/sessions/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const result = await query(
      'UPDATE sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id',
      [req.params.id, req.admin!.id]
    )
    if (result.rows.length === 0) throw notFound('Session not found.')
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

// Safe empty-state read handlers for optional CMS modules not yet in the v1 PostgreSQL schema
adminCompatRouter.get('/blog/posts', requireAuth, requirePermission('cms.read'), (_req, res) => res.json({ posts: [] }))
adminCompatRouter.get('/blog/categories', requireAuth, requirePermission('cms.read'), (_req, res) => res.json({ categories: [] }))
adminCompatRouter.get('/services', requireAuth, requirePermission('cms.read'), (_req, res) => res.json({ services: [] }))
adminCompatRouter.get('/testimonials', requireAuth, requirePermission('cms.read'), (_req, res) => res.json({ testimonials: [] }))
adminCompatRouter.get('/enquiries', requireAuth, requirePermission('dashboard.read'), (_req, res) => res.json({ enquiries: [] }))
adminCompatRouter.get('/settings', requireAuth, requirePermission('dashboard.read'), (_req, res) =>
  res.json({ siteGeneral: {}, headerFooter: {}, seoDefaults: {}, navigationMenus: { headerItems: [] } })
)
