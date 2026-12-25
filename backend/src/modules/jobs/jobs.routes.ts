import { Router } from 'express'
import { query } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { badRequest, notFound } from '../../utils/errors.js'
import { slugify } from '../../utils/slug.js'
import { recordAuditLog } from '../audit/audit.service.js'
import { CreateJobSchema, JobPublishSchema, UpdateJobSchema } from './jobs.schema.js'

export const publicJobsRouter = Router()
export const adminJobsRouter = Router()

const JOB_SELECT = `
  j.id,
  COALESCE(NULLIF(j.job_ref_id, ''), UPPER(SUBSTRING(j.id::text FROM 1 FOR 8))) AS "jobRefId",
  j.category_id AS "categoryId",
  c.name AS "categoryName",
  j.title,
  j.slug,
  j.department,
  j.department AS "jobFunction",
  COALESCE(NULLIF(j.industry, ''), c.name, j.department) AS "industry",
  j.location,
  j.country,
  j.employment_type AS "employmentType",
  j.work_mode AS "workMode",
  j.shift_timing AS "shift",
  j.experience,
  j.experience AS "experienceLabel",
  j.experience_min::float8 AS "experienceMin",
  j.experience_max::float8 AS "experienceMax",
  j.salary_min AS "salaryMin",
  j.salary_max AS "salaryMax",
  j.salary_currency AS "salaryCurrency",
  j.description,
  COALESCE(NULLIF(j.summary, ''), j.description) AS "summary",
  j.description_html AS "descriptionHtml",
  j.responsibilities,
  j.requirements,
  j.requirements AS "skills",
  j.qualifications,
  j.benefits,
  j.openings_count AS "openingsCount",
  j.application_deadline AS "applicationDeadline",
  j.application_deadline AS "deadline",
  j.client_name AS "clientName",
  j.is_client_confidential AS "isClientConfidential",
  j.is_featured AS "isFeatured",
  j.seo_title AS "seoTitle",
  j.seo_description AS "seoDescription",
  j.status,
  j.published_at AS "publishedAt",
  (SELECT COUNT(*)::int FROM applications a WHERE a.job_id = j.id) AS "applicationsCount",
  j.created_at AS "createdAt",
  j.updated_at AS "updatedAt"
`

// GET /api/public/jobs
publicJobsRouter.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1))
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize || 20)))
    const search = typeof req.query.search === 'string'
      ? req.query.search.trim()
      : typeof req.query.q === 'string'
        ? req.query.q.trim()
        : ''
    const location = typeof req.query.location === 'string' ? req.query.location.trim() : ''
    const department = typeof req.query.department === 'string' ? req.query.department.trim() : ''
    const employmentType = typeof req.query.employmentType === 'string' ? req.query.employmentType.trim() : ''

    const conditions: string[] = ["j.status = 'published'", 'j.deleted_at IS NULL']
    const values: unknown[] = []

    if (search) {
      values.push(`%${search}%`)
      conditions.push(
        `(j.title ILIKE $${values.length} OR j.description ILIKE $${values.length} OR j.summary ILIKE $${values.length} OR j.department ILIKE $${values.length} OR j.industry ILIKE $${values.length})`
      )
    }
    if (location) {
      values.push(`%${location}%`)
      conditions.push(`j.location ILIKE $${values.length}`)
    }
    if (department) {
      values.push(department)
      conditions.push(`LOWER(j.department) = LOWER($${values.length})`)
    }
    if (employmentType) {
      values.push(employmentType)
      conditions.push(`LOWER(j.employment_type) = LOWER($${values.length})`)
    }

    const where = `WHERE ${conditions.join(' AND ')}`
    const countRes = await query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM jobs j ${where}`, values)
    const total = Number(countRes.rows[0]?.total || 0)

    const offset = (page - 1) * pageSize
    const rowsRes = await query(
      `
      SELECT ${JOB_SELECT}
      FROM jobs j
      LEFT JOIN job_categories c ON c.id = j.category_id
      ${where}
      ORDER BY j.is_featured DESC, j.published_at DESC NULLS LAST, j.created_at DESC
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}
      `,
      [...values, pageSize, offset]
    )

    res.json({
      jobs: rowsRes.rows.map((r) => ({
        ...r,
        clientName: r.isClientConfidential ? 'Confidential Client' : r.clientName || 'Confidential Client'
      })),
      total,
      page,
      pageSize
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/public/jobs/:slug
publicJobsRouter.get('/:slug', async (req, res, next) => {
  try {
    const result = await query(
      `
      SELECT ${JOB_SELECT}
      FROM jobs j
      LEFT JOIN job_categories c ON c.id = j.category_id
      WHERE j.slug = $1 AND j.status = 'published' AND j.deleted_at IS NULL
      LIMIT 1
      `,
      [req.params.slug]
    )
    if (result.rows.length === 0) throw notFound('Job posting not found.')
    const row = result.rows[0]
    res.json({
      job: {
        ...row,
        clientName: row.isClientConfidential ? 'Confidential Client' : row.clientName || 'Confidential Client'
      }
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/jobs
adminJobsRouter.get('/', requireAuth, requirePermission('jobs.read'), async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : ''
    const search = typeof req.query.q === 'string'
      ? req.query.q.trim()
      : typeof req.query.search === 'string'
        ? req.query.search.trim()
        : ''
    const employmentType = typeof req.query.employmentType === 'string' ? req.query.employmentType.trim() : ''

    const conditions: string[] = ['j.deleted_at IS NULL']
    const values: unknown[] = []

    if (status) {
      values.push(status)
      conditions.push(`j.status = $${values.length}`)
    }
    if (employmentType) {
      values.push(employmentType)
      conditions.push(`LOWER(j.employment_type) = LOWER($${values.length})`)
    }
    if (search) {
      values.push(`%${search}%`)
      conditions.push(
        `(j.title ILIKE $${values.length} OR j.job_ref_id ILIKE $${values.length} OR j.location ILIKE $${values.length} OR j.department ILIKE $${values.length} OR j.industry ILIKE $${values.length} OR j.requirements::text ILIKE $${values.length})`
      )
    }

    const [result, adminsRes] = await Promise.all([
      query(
        `
        SELECT ${JOB_SELECT}
        FROM jobs j
        LEFT JOIN job_categories c ON c.id = j.category_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY j.created_at DESC
        `,
        values
      ),
      query('SELECT id, full_name AS "fullName", email FROM admin_users WHERE is_active = TRUE ORDER BY full_name ASC')
    ])

    res.json({ jobs: result.rows, admins: adminsRes.rows })
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/jobs
adminJobsRouter.post('/', requireAuth, requireCsrf, requirePermission('jobs.write'), async (req, res, next) => {
  try {
    const input = CreateJobSchema.parse(req.body)
    const baseSlug = slugify(input.slug || input.title) || `job-${Date.now()}`
    let slug = baseSlug
    const slugCheck = await query('SELECT id FROM jobs WHERE slug = $1 LIMIT 1', [slug])
    if (slugCheck.rows.length > 0) {
      slug = `${baseSlug}-${Date.now().toString(36)}`
    }

    const year = new Date().getFullYear()
    const jobRefId = input.jobRefId || `SW-${year}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const publishedAt = input.status === 'published' ? new Date() : null

    const result = await query(
      `
      INSERT INTO jobs (
        category_id, job_ref_id, title, slug, department, industry, location, country,
        employment_type, work_mode, shift_timing, experience, experience_min, experience_max,
        salary_min, salary_max, salary_currency, description, summary, description_html,
        responsibilities, requirements, qualifications, benefits, openings_count,
        application_deadline, client_name, is_client_confidential, is_featured,
        seo_title, seo_description, status, published_at, created_by, updated_by
      )
      VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,
        $9,$10,$11,$12,$13,$14,
        $15,$16,$17,$18,$19,$20,
        $21::jsonb,$22::jsonb,$23,$24::jsonb,$25,
        $26,$27,$28,$29,
        $30,$31,$32,$33,$34,$34
      )
      RETURNING id, slug, status, job_ref_id AS "jobRefId"
      `,
      [
        input.categoryId ?? null,
        jobRefId,
        input.title,
        slug,
        input.department,
        input.industry,
        input.location,
        input.country,
        input.employmentType,
        input.workMode,
        input.shift,
        input.experience,
        input.experienceMin,
        input.experienceMax,
        input.salaryMin,
        input.salaryMax,
        input.salaryCurrency,
        input.description,
        input.summary,
        input.descriptionHtml,
        JSON.stringify(input.responsibilities),
        JSON.stringify(input.requirements),
        input.qualifications,
        JSON.stringify(input.benefits),
        input.openingsCount,
        input.applicationDeadline ?? null,
        input.clientName,
        input.isClientConfidential,
        input.isFeatured,
        input.seoTitle,
        input.seoDescription,
        input.status,
        publishedAt,
        req.admin!.id
      ]
    )

    const jobRow = result.rows[0]
    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'jobs.create',
      resourceType: 'job',
      resourceId: String(jobRow.id),
      details: { title: input.title, slug: jobRow.slug, status: jobRow.status, jobRefId: jobRow.jobRefId },
      ipAddress: req.ip || ''
    })

    const fullRes = await query(
      `SELECT ${JOB_SELECT} FROM jobs j LEFT JOIN job_categories c ON c.id = j.category_id WHERE j.id = $1`,
      [jobRow.id]
    )
    res.status(201).json({ job: fullRes.rows[0], jobRefId: jobRow.jobRefId })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/jobs/:id
adminJobsRouter.get('/:id', requireAuth, requirePermission('jobs.read'), async (req, res, next) => {
  try {
    const result = await query(
      `
      SELECT ${JOB_SELECT}
      FROM jobs j
      LEFT JOIN job_categories c ON c.id = j.category_id
      WHERE j.id = $1 AND j.deleted_at IS NULL
      LIMIT 1
      `,
      [req.params.id]
    )
    if (result.rows.length === 0) throw notFound('Job posting not found.')
    res.json({ job: result.rows[0] })
  } catch (err) {
    next(err)
  }
})

// PUT /api/admin/jobs/:id
adminJobsRouter.put('/:id', requireAuth, requireCsrf, requirePermission('jobs.write'), async (req, res, next) => {
  try {
    const input = UpdateJobSchema.parse(req.body) as Record<string, unknown>
    const jobId = req.params.id

    const existing = await query<{
      id: string
      status: string
      experienceMin?: number | string | null
      experienceMax?: number | string | null
    }>(
      'SELECT id, status, experience_min::float8 AS "experienceMin", experience_max::float8 AS "experienceMax" FROM jobs WHERE id = $1 AND deleted_at IS NULL',
      [jobId]
    )
    if (existing.rows.length === 0) throw notFound('Job posting not found.')

    if (input.experienceMin !== undefined || input.experienceMax !== undefined) {
      const nextMin =
        input.experienceMin !== undefined ? Number(input.experienceMin) : Number(existing.rows[0].experienceMin ?? 0)
      const nextMax =
        input.experienceMax !== undefined ? Number(input.experienceMax) : Number(existing.rows[0].experienceMax ?? 0)
      if (!Number.isFinite(nextMin) || nextMin < 0) {
        throw badRequest('Minimum experience must be 0 or greater.')
      }
      if (!Number.isFinite(nextMax) || nextMax < 0) {
        throw badRequest('Maximum experience must be 0 or greater.')
      }
      if (nextMax < nextMin) {
        throw badRequest('Maximum experience cannot be less than minimum experience.')
      }
    }

    const sets: string[] = []
    const values: unknown[] = []
    const add = (col: string, val: unknown, cast = '') => {
      values.push(val)
      sets.push(`${col} = $${values.length}${cast}`)
    }

    if (input.title !== undefined) add('title', input.title)
    if (input.slug !== undefined) add('slug', slugify(String(input.slug)))
    if (input.jobRefId !== undefined && String(input.jobRefId).trim()) add('job_ref_id', input.jobRefId)
    if (input.categoryId !== undefined) add('category_id', input.categoryId)
    if (input.department !== undefined) add('department', input.department)
    if (input.industry !== undefined) add('industry', input.industry)
    if (input.location !== undefined) add('location', input.location)
    if (input.country !== undefined) add('country', input.country)
    if (input.employmentType !== undefined) add('employment_type', input.employmentType)
    if (input.workMode !== undefined) add('work_mode', input.workMode)
    if (input.shift !== undefined) add('shift_timing', input.shift)
    if (input.experience !== undefined) add('experience', input.experience)
    if (input.experienceMin !== undefined) add('experience_min', input.experienceMin)
    if (input.experienceMax !== undefined) add('experience_max', input.experienceMax)
    if (input.salaryMin !== undefined) add('salary_min', input.salaryMin)
    if (input.salaryMax !== undefined) add('salary_max', input.salaryMax)
    if (input.salaryCurrency !== undefined) add('salary_currency', input.salaryCurrency)
    if (input.description !== undefined) add('description', input.description)
    if (input.summary !== undefined) add('summary', input.summary)
    if (input.descriptionHtml !== undefined) add('description_html', input.descriptionHtml)
    if (input.responsibilities !== undefined) add('responsibilities', JSON.stringify(input.responsibilities), '::jsonb')
    if (input.requirements !== undefined) add('requirements', JSON.stringify(input.requirements), '::jsonb')
    if (input.qualifications !== undefined) add('qualifications', input.qualifications)
    if (input.benefits !== undefined) add('benefits', JSON.stringify(input.benefits), '::jsonb')
    if (input.openingsCount !== undefined) add('openings_count', input.openingsCount)
    if (input.applicationDeadline !== undefined) add('application_deadline', input.applicationDeadline)
    if (input.clientName !== undefined) add('client_name', input.clientName)
    if (input.isClientConfidential !== undefined) add('is_client_confidential', input.isClientConfidential)
    if (input.isFeatured !== undefined) add('is_featured', input.isFeatured)
    if (input.seoTitle !== undefined) add('seo_title', input.seoTitle)
    if (input.seoDescription !== undefined) add('seo_description', input.seoDescription)
    if (input.status !== undefined) {
      add('status', input.status)
      if (input.status === 'published') sets.push('published_at = COALESCE(published_at, NOW())')
    }
    add('updated_by', req.admin!.id)

    values.push(jobId)
    await query(`UPDATE jobs SET ${sets.join(', ')} WHERE id = $${values.length}`, values)

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'jobs.update',
      resourceType: 'job',
      resourceId: jobId,
      details: { fields: Object.keys(input) },
      ipAddress: req.ip || ''
    })

    const fullRes = await query(
      `SELECT ${JOB_SELECT} FROM jobs j LEFT JOIN job_categories c ON c.id = j.category_id WHERE j.id = $1`,
      [jobId]
    )
    res.json({ job: fullRes.rows[0] })
  } catch (err) {
    next(err)
  }
})

// PATCH & POST /api/admin/jobs/:id/status (publish / unpublish / close / archive)
const handleJobStatusChange = async (
  req: import('express').Request,
  res: import('express').Response,
  next: import('express').NextFunction
) => {
  try {
    const { status } = JobPublishSchema.parse(req.body)
    const jobId = req.params.id

    const result = await query(
      `
      UPDATE jobs
      SET status = $1::varchar,
          published_at = CASE WHEN $1::text = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END,
          updated_by = $2
      WHERE id = $3 AND deleted_at IS NULL
      RETURNING id, status, published_at AS "publishedAt"
      `,
      [status, req.admin!.id, jobId]
    )
    if (result.rows.length === 0) throw notFound('Job posting not found.')

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'jobs.status_change',
      resourceType: 'job',
      resourceId: jobId,
      details: { status },
      ipAddress: req.ip || ''
    })

    res.json({ job: result.rows[0] })
  } catch (err) {
    next(err)
  }
}

adminJobsRouter.patch('/:id/status', requireAuth, requireCsrf, requirePermission('jobs.publish'), handleJobStatusChange)
adminJobsRouter.post('/:id/status', requireAuth, requireCsrf, requirePermission('jobs.publish'), handleJobStatusChange)

// POST /api/admin/jobs/:id/duplicate
adminJobsRouter.post('/:id/duplicate', requireAuth, requireCsrf, requirePermission('jobs.write'), async (req, res, next) => {
  try {
    const origRes = await query('SELECT * FROM jobs WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [req.params.id])
    if (origRes.rows.length === 0) throw notFound('Job posting not found.')
    const o = origRes.rows[0]
    const copySlug = slugify(`${o.slug}-copy-${Date.now().toString(36)}`)
    const copyRef = `SW-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const ins = await query(
      `
      INSERT INTO jobs (
        category_id, job_ref_id, title, slug, department, industry, location, country,
        employment_type, work_mode, shift_timing, experience, experience_min, experience_max,
        salary_min, salary_max, salary_currency, description, summary, description_html,
        responsibilities, requirements, qualifications, benefits, openings_count,
        application_deadline, client_name, is_client_confidential, is_featured,
        seo_title, seo_description, status, created_by, updated_by
      )
      VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,
        $9,$10,$11,$12,$13,$14,
        $15,$16,$17,$18,$19,$20,
        $21::jsonb,$22::jsonb,$23,$24::jsonb,$25,
        $26,$27,$28,$29,
        $30,$31,'draft',$32,$32
      )
      RETURNING id, slug, job_ref_id AS "jobRefId"
      `,
      [
        o.category_id,
        copyRef,
        `${o.title} (Copy)`,
        copySlug,
        o.department || '',
        o.industry || '',
        o.location || '',
        o.country || 'India',
        o.employment_type || 'Full-time',
        o.work_mode || '',
        o.shift_timing || '',
        o.experience || '',
        Number(o.experience_min ?? 0),
        Number(o.experience_max ?? 0),
        o.salary_min ?? null,
        o.salary_max ?? null,
        o.salary_currency || 'INR',
        o.description || '',
        o.summary || '',
        o.description_html || '',
        JSON.stringify(o.responsibilities || []),
        JSON.stringify(o.requirements || []),
        o.qualifications || '',
        JSON.stringify(o.benefits || []),
        o.openings_count || 1,
        o.application_deadline ?? null,
        o.client_name || '',
        o.is_client_confidential ?? true,
        false,
        o.seo_title || '',
        o.seo_description || '',
        req.admin!.id
      ]
    )
    const row = ins.rows[0]
    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'jobs.duplicate',
      resourceType: 'job',
      resourceId: String(row.id),
      details: { sourceJobId: req.params.id },
      ipAddress: req.ip || ''
    })
    res.status(201).json({ id: row.id, jobRefId: row.jobRefId, slug: row.slug })
  } catch (err) {
    next(err)
  }
})

// DELETE /api/admin/jobs/:id (soft-delete)
adminJobsRouter.delete('/:id', requireAuth, requireCsrf, requirePermission('jobs.delete'), async (req, res, next) => {
  try {
    const jobId = req.params.id
    const result = await query(
      `
      UPDATE jobs
      SET deleted_at = NOW(), status = 'archived', updated_by = $1
      WHERE id = $2 AND deleted_at IS NULL
      RETURNING id
      `,
      [req.admin!.id, jobId]
    )
    if (result.rows.length === 0) throw notFound('Job posting not found.')

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'jobs.delete',
      resourceType: 'job',
      resourceId: jobId,
      ipAddress: req.ip || ''
    })

    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})
