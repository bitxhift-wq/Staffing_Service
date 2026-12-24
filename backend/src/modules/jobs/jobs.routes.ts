import { Router } from 'express'
import { query } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { notFound } from '../../utils/errors.js'
import { slugify } from '../../utils/slug.js'
import { recordAuditLog } from '../audit/audit.service.js'
import { CreateJobSchema, JobPublishSchema, UpdateJobSchema } from './jobs.schema.js'

export const publicJobsRouter = Router()
export const adminJobsRouter = Router()

const JOB_SELECT = `
  j.id,
  SUBSTRING(j.id::text FROM 1 FOR 8) AS "jobRefId",
  j.category_id AS "categoryId",
  c.name AS "categoryName",
  j.title,
  j.slug,
  j.department,
  j.department AS "jobFunction",
  COALESCE(c.name, j.department) AS "industry",
  j.location,
  j.employment_type AS "employmentType",
  j.experience,
  j.experience AS "experienceLabel",
  j.description,
  j.description AS "summary",
  j.responsibilities,
  j.requirements,
  j.requirements AS "skills",
  j.benefits,
  j.application_deadline AS "applicationDeadline",
  j.status,
  j.published_at AS "publishedAt",
  j.created_at AS "createdAt",
  j.updated_at AS "updatedAt"
`

// GET /api/public/jobs
publicJobsRouter.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1))
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize || 20)))
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : ''
    const location = typeof req.query.location === 'string' ? req.query.location.trim() : ''
    const department = typeof req.query.department === 'string' ? req.query.department.trim() : ''

    const conditions: string[] = ["j.status = 'published'", 'j.deleted_at IS NULL']
    const values: unknown[] = []

    if (search) {
      values.push(`%${search}%`)
      conditions.push(`(j.title ILIKE $${values.length} OR j.description ILIKE $${values.length} OR j.department ILIKE $${values.length})`)
    }
    if (location) {
      values.push(`%${location}%`)
      conditions.push(`j.location ILIKE $${values.length}`)
    }
    if (department) {
      values.push(department)
      conditions.push(`LOWER(j.department) = LOWER($${values.length})`)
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
      ORDER BY j.published_at DESC NULLS LAST, j.created_at DESC
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}
      `,
      [...values, pageSize, offset]
    )

    res.json({ jobs: rowsRes.rows, total, page, pageSize })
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
    res.json({ job: result.rows[0] })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/jobs
adminJobsRouter.get('/', requireAuth, requirePermission('jobs.read'), async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : ''
    const conditions: string[] = ['j.deleted_at IS NULL']
    const values: unknown[] = []

    if (status) {
      values.push(status)
      conditions.push(`j.status = $${values.length}`)
    }

    const result = await query(
      `
      SELECT ${JOB_SELECT}
      FROM jobs j
      LEFT JOIN job_categories c ON c.id = j.category_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY j.created_at DESC
      `,
      values
    )
    res.json({ jobs: result.rows })
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/jobs
adminJobsRouter.post('/', requireAuth, requireCsrf, requirePermission('jobs.write'), async (req, res, next) => {
  try {
    const input = CreateJobSchema.parse(req.body)
    const slug = slugify(input.slug || input.title) || `job-${Date.now()}`
    const publishedAt = input.status === 'published' ? new Date() : null

    const result = await query(
      `
      INSERT INTO jobs (
        category_id, title, slug, department, location, employment_type, experience,
        description, responsibilities, requirements, benefits, application_deadline,
        status, published_at, created_by, updated_by
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$15)
      RETURNING id, slug, status
      `,
      [
        input.categoryId ?? null,
        input.title,
        slug,
        input.department,
        input.location,
        input.employmentType,
        input.experience,
        input.description,
        JSON.stringify(input.responsibilities),
        JSON.stringify(input.requirements),
        JSON.stringify(input.benefits),
        input.applicationDeadline ?? null,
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
      details: { title: input.title, slug: jobRow.slug, status: jobRow.status },
      ipAddress: req.ip || ''
    })

    const fullRes = await query(
      `SELECT ${JOB_SELECT} FROM jobs j LEFT JOIN job_categories c ON c.id = j.category_id WHERE j.id = $1`,
      [jobRow.id]
    )
    res.status(201).json({ job: fullRes.rows[0] })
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
    const input = UpdateJobSchema.parse(req.body)
    const jobId = req.params.id

    const existing = await query('SELECT id, status FROM jobs WHERE id = $1 AND deleted_at IS NULL', [jobId])
    if (existing.rows.length === 0) throw notFound('Job posting not found.')

    const sets: string[] = []
    const values: unknown[] = []
    const add = (col: string, val: unknown, cast = '') => {
      values.push(val)
      sets.push(`${col} = $${values.length}${cast}`)
    }

    if (input.title !== undefined) add('title', input.title)
    if (input.slug !== undefined) add('slug', slugify(input.slug))
    if (input.categoryId !== undefined) add('category_id', input.categoryId)
    if (input.department !== undefined) add('department', input.department)
    if (input.location !== undefined) add('location', input.location)
    if (input.employmentType !== undefined) add('employment_type', input.employmentType)
    if (input.experience !== undefined) add('experience', input.experience)
    if (input.description !== undefined) add('description', input.description)
    if (input.responsibilities !== undefined) add('responsibilities', JSON.stringify(input.responsibilities), '::jsonb')
    if (input.requirements !== undefined) add('requirements', JSON.stringify(input.requirements), '::jsonb')
    if (input.benefits !== undefined) add('benefits', JSON.stringify(input.benefits), '::jsonb')
    if (input.applicationDeadline !== undefined) add('application_deadline', input.applicationDeadline)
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
const handleJobStatusChange = async (req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
  try {
    const { status } = JobPublishSchema.parse(req.body)
    const jobId = req.params.id

    const result = await query(
      `
      UPDATE jobs
      SET status = $1,
          published_at = CASE WHEN $1 = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END,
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
    const ins = await query(
      `
      INSERT INTO jobs (
        category_id, title, slug, department, location, employment_type, experience,
        description, responsibilities, requirements, benefits, application_deadline,
        status, created_by, updated_by
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,'draft',$13,$13)
      RETURNING id, slug, SUBSTRING(id::text FROM 1 FOR 8) AS "jobRefId"
      `,
      [
        o.category_id,
        `${o.title} (Copy)`,
        copySlug,
        o.department,
        o.location,
        o.employment_type,
        o.experience,
        o.description,
        JSON.stringify(o.responsibilities || []),
        JSON.stringify(o.requirements || []),
        JSON.stringify(o.benefits || []),
        o.application_deadline,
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
