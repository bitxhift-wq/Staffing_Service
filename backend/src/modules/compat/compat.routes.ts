import { Router } from 'express'
import { z } from 'zod'
import { query } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { notFound } from '../../utils/errors.js'
import { logger } from '../../utils/logger.js'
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

// GET /api/admin/dashboard (real Neon DB counts + recent audit logs matching DashboardData contract)
adminCompatRouter.get('/dashboard', requireAuth, requirePermission('dashboard.read'), async (_req, res, next) => {
  try {
    const [jobsRes, appsRes, usersRes, pagesRes, recentPagesRes, mediaRes, logsRes, enquiriesRes] = await Promise.all([
      query<{ total: string; published: string; draft: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'published')::text AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::text AS draft
        FROM jobs WHERE deleted_at IS NULL
      `),
      query<{ total: string; new_count: string; in_progress: string; completed: string; closed: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'new')::text AS new_count,
          COUNT(*) FILTER (WHERE status IN ('screening', 'shortlisted', 'interview'))::text AS in_progress,
          COUNT(*) FILTER (WHERE status = 'offered')::text AS completed,
          COUNT(*) FILTER (WHERE status IN ('rejected', 'withdrawn'))::text AS closed
        FROM applications
      `),
      query<{ total: string; active: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE is_active = TRUE)::text AS active
        FROM admin_users
      `),
      query<{ total: string; published: string; draft: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'published')::text AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::text AS draft
        FROM cms_pages
      `),
      query(`
        SELECT
          p.id,
          p.title,
          p.slug,
          p.page_type AS "pageType",
          p.status,
          p.updated_at AS "updatedAt",
          COALESCE(u.full_name, 'System') AS "updatedByName"
        FROM cms_pages p
        LEFT JOIN admin_users u ON u.id = p.updated_by
        ORDER BY p.updated_at DESC
        LIMIT 8
      `),
      query<{ total: string }>('SELECT COUNT(*)::text AS total FROM media_assets'),
      query(`
        SELECT
          a.id,
          COALESCE(u.full_name, a.actor_email, 'System') AS "actorName",
          a.actor_email AS "actorEmail",
          a.action,
          a.resource_type AS "resourceType",
          a.resource_id AS "resourceId",
          a.details,
          a.ip_address AS "ipAddress",
          a.created_at AS "createdAt"
        FROM audit_logs a
        LEFT JOIN admin_users u ON u.id = a.actor_id
        ORDER BY a.created_at DESC
        LIMIT 10
      `),
      query<{ total: string; pending: string }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status IN ('new', 'reviewing'))::text AS pending
        FROM enquiries
      `).catch((err: Error & { code?: string }) => {
        logger.warn('Dashboard enquiries query failed (migration 003 may be pending)', {
          pgCode: err?.code,
          error: err?.message || String(err)
        })
        return { rows: [{ total: '0', pending: '0' }] }
      })
    ])

    const totalPages = Number(pagesRes.rows[0]?.total || 0)
    const publishedPages = Number(pagesRes.rows[0]?.published || 0)
    const draftPages = Number(pagesRes.rows[0]?.draft || 0)
    const totalJobs = Number(jobsRes.rows[0]?.total || 0)
    const publishedJobs = Number(jobsRes.rows[0]?.published || 0)
    const draftJobs = Number(jobsRes.rows[0]?.draft || 0)
    const totalApps = Number(appsRes.rows[0]?.total || 0)
    const newApps = Number(appsRes.rows[0]?.new_count || 0)
    const inProgressApps = Number(appsRes.rows[0]?.in_progress || 0)
    const completedApps = Number(appsRes.rows[0]?.completed || 0)
    const closedApps = Number(appsRes.rows[0]?.closed || 0)
    const totalAdmins = Number(usersRes.rows[0]?.total || 0)
    const activeAdmins = Number(usersRes.rows[0]?.active || 0)
    const totalMedia = Number(mediaRes.rows[0]?.total || 0)
    const totalEnquiries = Number(enquiriesRes.rows[0]?.total || 0)
    const pendingEnquiries = Number(enquiriesRes.rows[0]?.pending || 0)

    const recentActivities = logsRes.rows.map((r) => ({
      ...r,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || '')
    }))
    const recentlyUpdatedPages = recentPagesRes.rows.map((p) => ({
      ...p,
      updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : String(p.updatedAt || '')
    }))

    res.json({
      kpis: {
        totalPages,
        publishedPages,
        draftPages,
        totalBlogPosts: 0,
        publishedBlogPosts: 0,
        totalServices: 0,
        publishedServices: 0,
        totalEnquiries,
        pendingEnquiries,
        totalAdmins,
        activeAdmins,
        totalMedia,
        publishedTestimonials: 0
      },
      publishingStats: {
        contentBreakdown: [
          { label: 'Pages', published: publishedPages, draft: draftPages, scheduled: 0 },
          { label: 'Jobs', published: publishedJobs, draft: draftJobs, scheduled: 0 },
          { label: 'Blog', published: 0, draft: 0, scheduled: 0 }
        ],
        enquiryBreakdown: [
          { status: 'New', count: newApps },
          { status: 'In Progress', count: inProgressApps },
          { status: 'Completed', count: completedApps },
          { status: 'Closed', count: closedApps }
        ]
      },
      stats: {
        totalJobs,
        publishedJobs,
        draftJobs,
        totalApplications: totalApps,
        newApplications: newApps,
        activeUsers: activeAdmins,
        totalPages,
        totalMedia,
        totalEnquiries,
        pendingEnquiries
      },
      recentActivities,
      recentlyUpdatedPages
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/recruitment/dashboard (returns full contract expected by JobsManagementView & RecruitmentDashboardView)
adminCompatRouter.get('/recruitment/dashboard', requireAuth, requirePermission('jobs.read'), async (_req, res, next) => {
  try {
    const [jobsRes, appsRes, resumesRes, topJobsRes, byIndustryRes, recentAppsRes] = await Promise.all([
      query<{
        total: string
        published: string
        draft: string
        pending_approval: string
        closed: string
        archived: string
      }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'published')::text AS published,
          COUNT(*) FILTER (WHERE status = 'draft')::text AS draft,
          COUNT(*) FILTER (WHERE status = 'pending_approval')::text AS pending_approval,
          COUNT(*) FILTER (WHERE status = 'closed')::text AS closed,
          COUNT(*) FILTER (WHERE status = 'archived')::text AS archived
        FROM jobs WHERE deleted_at IS NULL
      `),
      query<{
        total: string
        new_count: string
        screening: string
        shortlisted: string
        interview: string
        offered: string
        rejected: string
        withdrawn: string
      }>(`
        SELECT
          COUNT(*)::text AS total,
          COUNT(*) FILTER (WHERE status = 'new')::text AS new_count,
          COUNT(*) FILTER (WHERE status = 'screening')::text AS screening,
          COUNT(*) FILTER (WHERE status = 'shortlisted')::text AS shortlisted,
          COUNT(*) FILTER (WHERE status = 'interview')::text AS interview,
          COUNT(*) FILTER (WHERE status = 'offered')::text AS offered,
          COUNT(*) FILTER (WHERE status = 'rejected')::text AS rejected,
          COUNT(*) FILTER (WHERE status = 'withdrawn')::text AS withdrawn
        FROM applications
      `),
      query<{ total: string }>('SELECT COUNT(*)::text AS total FROM resumes'),
      query(`
        SELECT j.id,
               COALESCE(NULLIF(j.job_ref_id, ''), UPPER(SUBSTRING(j.id::text FROM 1 FOR 8))) AS job_ref_id,
               j.title, j.location, j.status,
               COUNT(a.id)::int AS applications_count
        FROM jobs j
        LEFT JOIN applications a ON a.job_id = j.id
        WHERE j.deleted_at IS NULL
        GROUP BY j.id
        ORDER BY applications_count DESC, j.created_at DESC
        LIMIT 6
      `),
      query(`
        SELECT COALESCE(NULLIF(j.industry, ''), NULLIF(j.department, ''), 'Unspecified') AS industry,
               COUNT(*)::int AS count
        FROM jobs j
        WHERE j.deleted_at IS NULL
        GROUP BY 1
        ORDER BY count DESC
        LIMIT 8
      `),
      query(`
        SELECT a.id,
               UPPER(SUBSTRING(a.id::text FROM 1 FOR 8)) AS application_ref,
               a.status, a.created_at,
               c.full_name, c.email, a.experience AS total_experience,
               j.title AS job_title
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        LEFT JOIN jobs j ON j.id = a.job_id
        ORDER BY a.created_at DESC
        LIMIT 6
      `)
    ])

    const j = jobsRes.rows[0]
    const a = appsRes.rows[0]
    const totalResumes = Number(resumesRes.rows[0]?.total || 0)

    const kpis = {
      totalJobs: Number(j?.total || 0),
      publishedJobs: Number(j?.published || 0),
      draftJobs: Number(j?.draft || 0),
      pendingApprovalJobs: Number(j?.pending_approval || 0),
      closedJobs: Number(j?.closed || 0),
      archivedJobs: Number(j?.archived || 0),
      totalApplications: Number(a?.total || 0),
      newApplications: Number(a?.new_count || 0),
      shortlistedCount: Number(a?.shortlisted || 0),
      interviewCount: Number(a?.interview || 0),
      selectedCount: Number(a?.offered || 0),
      totalResumes
    }

    res.json({
      kpis,
      counts: {
        totalJobs: kpis.totalJobs,
        publishedJobs: kpis.publishedJobs,
        draftJobs: kpis.draftJobs,
        closedJobs: kpis.closedJobs,
        totalApplications: kpis.totalApplications,
        newApplications: kpis.newApplications,
        shortlistedApplications: kpis.shortlistedCount,
        totalResumes
      },
      applicationFunnel: [
        { status: 'New', count: Number(a?.new_count || 0) },
        { status: 'Screening', count: Number(a?.screening || 0) },
        { status: 'Shortlisted', count: Number(a?.shortlisted || 0) },
        { status: 'Interview', count: Number(a?.interview || 0) },
        { status: 'Selected', count: Number(a?.offered || 0) },
        { status: 'Rejected', count: Number(a?.rejected || 0) },
        { status: 'Withdrawn', count: Number(a?.withdrawn || 0) }
      ],
      topJobs: topJobsRes.rows,
      byIndustry: byIndustryRes.rows,
      recentApplications: recentAppsRes.rows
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
adminCompatRouter.get('/settings', requireAuth, requirePermission('dashboard.read'), (_req, res) =>
  res.json({ siteGeneral: {}, headerFooter: {}, seoDefaults: {}, navigationMenus: { headerItems: [] } })
)
