import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { query, withTransaction } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { publicWriteRateLimiter } from '../../middleware/rate-limit.middleware.js'
import { badRequest, conflict, notFound } from '../../utils/errors.js'
import { getStorageAdapter, validateResumeFile } from '../../utils/storage.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const publicApplicationsRouter = Router()
export const adminApplicationsRouter = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_RESUME_BYTES }
})

const SubmitApplicationSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email(),
  phone: z.string().trim().max(40).optional().default(''),
  location: z.string().trim().max(160).optional().default(''),
  experience: z.string().trim().max(80).optional().default(''),
  linkedinUrl: z.string().trim().max(300).optional().default(''),
  coverNote: z.string().trim().max(4000).optional().default(''),
  jobId: z.string().uuid().optional(),
  jobSlug: z.string().trim().max(160).optional()
})

const UpdateApplicationStatusSchema = z.object({
  status: z.enum(['new', 'screening', 'shortlisted', 'interview', 'offered', 'rejected', 'withdrawn']),
  internalNotes: z.string().max(4000).optional()
})

// POST /api/public/applications
publicApplicationsRouter.post('/', publicWriteRateLimiter, upload.single('resume'), async (req, res, next) => {
  try {
    const input = SubmitApplicationSchema.parse(req.body)

    if (req.file) {
      validateResumeFile(req.file)
    }

    let resolvedJobId: string | null = null
    if (input.jobId) {
      const jobRes = await query<{ id: string }>(
        "SELECT id FROM jobs WHERE id = $1 AND status = 'published' AND deleted_at IS NULL LIMIT 1",
        [input.jobId]
      )
      if (jobRes.rows.length === 0) throw badRequest('Referenced job posting is not open for applications.', 'JOB_NOT_OPEN')
      resolvedJobId = jobRes.rows[0].id
    } else if (input.jobSlug) {
      const jobRes = await query<{ id: string }>(
        "SELECT id FROM jobs WHERE slug = $1 AND status = 'published' AND deleted_at IS NULL LIMIT 1",
        [input.jobSlug]
      )
      if (jobRes.rows.length === 0) throw badRequest('Referenced job posting is not open for applications.', 'JOB_NOT_OPEN')
      resolvedJobId = jobRes.rows[0].id
    }

    // Store resume privately before DB transaction; clean up on DB failure
    const storage = getStorageAdapter()
    const storedResume = req.file
      ? await storage.putPrivateObject({
          originalFilename: req.file.originalname,
          mimeType: req.file.mimetype,
          data: req.file.buffer
        })
      : null

    try {
      const created = await withTransaction(async (client) => {
        const candRes = await client.query<{ id: string }>(
          `
          INSERT INTO candidates (full_name, email, phone, location, experience, linkedin_url)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT ((LOWER(email))) DO UPDATE
            SET full_name = EXCLUDED.full_name,
                phone = CASE WHEN EXCLUDED.phone <> '' THEN EXCLUDED.phone ELSE candidates.phone END,
                location = CASE WHEN EXCLUDED.location <> '' THEN EXCLUDED.location ELSE candidates.location END,
                experience = CASE WHEN EXCLUDED.experience <> '' THEN EXCLUDED.experience ELSE candidates.experience END,
                linkedin_url = CASE WHEN EXCLUDED.linkedin_url <> '' THEN EXCLUDED.linkedin_url ELSE candidates.linkedin_url END
          RETURNING id
          `,
          [input.fullName, input.email.toLowerCase(), input.phone, input.location, input.experience, input.linkedinUrl]
        )
        const candidateId = candRes.rows[0].id

        // Prevent duplicate application to the same job within 24h
        if (resolvedJobId) {
          const dup = await client.query(
            `
            SELECT id FROM applications
            WHERE candidate_id = $1 AND job_id = $2 AND created_at > NOW() - INTERVAL '24 hours'
            LIMIT 1
            `,
            [candidateId, resolvedJobId]
          )
          if (dup.rows.length > 0) {
            throw conflict('You have already applied for this role recently.', 'DUPLICATE_APPLICATION')
          }
        }

        let resumeId: string | null = null
        if (storedResume) {
          const resumeRes = await client.query<{ id: string }>(
            `
            INSERT INTO resumes (candidate_id, storage_driver, storage_key, original_filename, mime_type, size_bytes, sha256)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id
            `,
            [
              candidateId,
              storedResume.storageDriver,
              storedResume.storageKey,
              storedResume.originalFilename,
              storedResume.mimeType,
              storedResume.sizeBytes,
              storedResume.sha256
            ]
          )
          resumeId = resumeRes.rows[0].id
        }

        const appRes = await client.query<{ id: string; status: string; created_at: Date }>(
          `
          INSERT INTO applications (job_id, candidate_id, resume_id, experience, cover_note, status, submitted_ip)
          VALUES ($1, $2, $3, $4, $5, 'new', $6)
          RETURNING id, status, created_at
          `,
          [resolvedJobId, candidateId, resumeId, input.experience, input.coverNote, (req.ip || '').slice(0, 64)]
        )

        return appRes.rows[0]
      })

      res.status(201).json({
        applicationId: created.id,
        status: created.status,
        submittedAt: created.created_at
      })
    } catch (err) {
      if (storedResume) {
        await storage.deletePrivateObject(storedResume.storageKey).catch(() => {})
      }
      throw err
    }
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/applications/export (authenticated CSV export)
adminApplicationsRouter.get('/export', requireAuth, requirePermission('applications.read'), async (_req, res, next) => {
  try {
    const result = await query(
      `
      SELECT a.id, a.status, a.experience, a.created_at,
             j.title AS job_title, c.full_name, c.email, c.phone
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      LEFT JOIN jobs j ON j.id = a.job_id
      ORDER BY a.created_at DESC
      `
    )
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [
      'Application ID,Status,Job Title,Candidate Name,Email,Phone,Experience,Submitted At',
      ...result.rows.map((r) =>
        [r.id, r.status, r.job_title, r.full_name, r.email, r.phone, r.experience, r.created_at].map(esc).join(',')
      )
    ]
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="smrikaam-applications-export.csv"')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.send(lines.join('\n'))
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/applications
adminApplicationsRouter.get('/', requireAuth, requirePermission('applications.read'), async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : ''
    const jobId = typeof req.query.jobId === 'string' && req.query.jobId.trim() ? req.query.jobId.trim() : ''
    const conditions: string[] = []
    const values: unknown[] = []

    if (status) {
      values.push(status)
      conditions.push(`a.status = $${values.length}`)
    }
    if (jobId) {
      values.push(jobId)
      conditions.push(`a.job_id = $${values.length}`)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const result = await query(
      `
      SELECT
        a.id,
        a.status,
        a.experience,
        a.created_at AS "submittedAt",
        a.updated_at AS "updatedAt",
        j.id AS "jobId",
        j.title AS "jobTitle",
        j.slug AS "jobSlug",
        c.id AS "candidateId",
        c.full_name AS "candidateName",
        c.email AS "candidateEmail",
        c.phone AS "candidatePhone",
        r.id AS "resumeId",
        r.original_filename AS "resumeFilename"
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      LEFT JOIN jobs j ON j.id = a.job_id
      LEFT JOIN resumes r ON r.id = a.resume_id
      ${where}
      ORDER BY a.created_at DESC
      `,
      values
    )

    res.json({ applications: result.rows })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/applications/:id
adminApplicationsRouter.get('/:id', requireAuth, requirePermission('applications.read'), async (req, res, next) => {
  try {
    const result = await query(
      `
      SELECT
        a.id,
        a.status,
        a.experience,
        a.cover_note AS "coverNote",
        a.internal_notes AS "internalNotes",
        a.created_at AS "submittedAt",
        a.updated_at AS "updatedAt",
        j.id AS "jobId",
        j.title AS "jobTitle",
        j.slug AS "jobSlug",
        c.id AS "candidateId",
        c.full_name AS "candidateName",
        c.email AS "candidateEmail",
        c.phone AS "candidatePhone",
        c.location AS "candidateLocation",
        c.linkedin_url AS "candidateLinkedin",
        r.id AS "resumeId",
        r.original_filename AS "resumeFilename",
        r.mime_type AS "resumeMimeType",
        r.size_bytes AS "resumeSizeBytes"
      FROM applications a
      JOIN candidates c ON c.id = a.candidate_id
      LEFT JOIN jobs j ON j.id = a.job_id
      LEFT JOIN resumes r ON r.id = a.resume_id
      WHERE a.id = $1
      LIMIT 1
      `,
      [req.params.id]
    )
    if (result.rows.length === 0) throw notFound('Application not found.')
    res.json({ application: result.rows[0] })
  } catch (err) {
    next(err)
  }
})

// PATCH /api/admin/applications/:id/status & PUT /api/admin/applications/:id
const handleUpdateApplicationStatus: import('express').RequestHandler = async (req, res, next) => {
  try {
    const input = UpdateApplicationStatusSchema.parse(req.body)
    const appId = req.params.id

    const sets = ['status = $1']
    const values: unknown[] = [input.status]
    if (input.internalNotes !== undefined) {
      values.push(input.internalNotes)
      sets.push(`internal_notes = $${values.length}`)
    }
    values.push(appId)

    const result = await query(
      `
      UPDATE applications
      SET ${sets.join(', ')}
      WHERE id = $${values.length}
      RETURNING id, status, internal_notes AS "internalNotes", updated_at AS "updatedAt"
      `,
      values
    )
    if (result.rows.length === 0) throw notFound('Application not found.')

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'applications.status_change',
      resourceType: 'application',
      resourceId: appId,
      details: { status: input.status },
      ipAddress: req.ip || ''
    })

    res.json({ application: result.rows[0] })
  } catch (err) {
    next(err)
  }
}

adminApplicationsRouter.patch('/:id/status', requireAuth, requireCsrf, requirePermission('applications.write'), handleUpdateApplicationStatus)
adminApplicationsRouter.put('/:id', requireAuth, requireCsrf, requirePermission('applications.write'), handleUpdateApplicationStatus)
