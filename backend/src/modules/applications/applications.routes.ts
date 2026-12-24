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
import { isFrappeConfigured, submitCandidateApplicationToFrappe } from '../../utils/frappeClient.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const publicApplicationsRouter = Router()
export const adminApplicationsRouter = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_RESUME_BYTES }
})

export const SubmitApplicationSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160),
    email: z.string().trim().email().max(255),
    phone: z.string().trim().max(40).optional().default(''),
    location: z.string().trim().max(160).optional(),
    currentLocation: z.string().trim().max(160).optional(),
    experience: z.string().trim().max(80).optional(),
    totalExperience: z.string().trim().max(80).optional(),
    preferredFunction: z.string().trim().max(160).optional().default(''),
    preferredIndustry: z.string().trim().max(160).optional().default(''),
    currentEmployer: z.string().trim().max(160).optional().default(''),
    currentCtc: z.string().trim().max(80).optional().default(''),
    expectedCtc: z.string().trim().max(80).optional().default(''),
    noticePeriod: z.string().trim().max(80).optional().default(''),
    linkedinUrl: z
      .string()
      .trim()
      .max(300)
      .optional()
      .default('')
      .refine((v) => !v || /^https?:\/\/.+/i.test(v), 'LinkedIn URL must start with http:// or https://'),
    coverNote: z.string().trim().max(4000).optional(),
    coverLetter: z.string().trim().max(4000).optional(),
    consentPrivacy: z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((v) => v === true || v === 'true' || v === '1' || v === 'on'),
    jobId: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? undefined : v), z.string().uuid().optional()),
    jobSlug: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? undefined : v), z.string().trim().max(160).optional())
  })
  .transform(({ currentLocation, totalExperience, coverLetter, location, experience, coverNote, ...rest }) => ({
    ...rest,
    location: (location || currentLocation || '').trim(),
    experience: (experience || totalExperience || '').trim(),
    coverNote: (coverNote || coverLetter || '').trim()
  }))

const normalizeAppStatusInput = (v: unknown) => {
  if (typeof v !== 'string') return v
  const low = v.trim().toLowerCase()
  if (low === 'selected') return 'offered'
  return low
}

const formatAppStatusLabel = (status: string): string => {
  switch ((status || '').toLowerCase()) {
    case 'new':
      return 'New'
    case 'screening':
      return 'Screening'
    case 'shortlisted':
      return 'Shortlisted'
    case 'interview':
      return 'Interview'
    case 'offered':
      return 'Selected'
    case 'rejected':
      return 'Rejected'
    case 'withdrawn':
      return 'Withdrawn'
    default:
      return status
  }
}

const UpdateApplicationStatusSchema = z.object({
  status: z
    .preprocess(
      normalizeAppStatusInput,
      z.enum(['new', 'screening', 'shortlisted', 'interview', 'offered', 'rejected', 'withdrawn'])
    )
    .optional(),
  internalNotes: z.string().max(4000).optional(),
  appendNote: z.string().trim().max(2000).optional()
})

// POST /api/public/applications
publicApplicationsRouter.post('/', publicWriteRateLimiter, upload.single('resume'), async (req, res, next) => {
  try {
    const input = SubmitApplicationSchema.parse(req.body)

    if (req.file) {
      validateResumeFile(req.file)
    }

    let resolvedJobId: string | null = null
    let resolvedJobTitle = ''
    if (input.jobId) {
      const jobRes = await query<{ id: string; title: string }>(
        "SELECT id, title FROM jobs WHERE id = $1 AND status = 'published' AND deleted_at IS NULL LIMIT 1",
        [input.jobId]
      )
      if (jobRes.rows.length === 0) throw badRequest('Referenced job posting is not open for applications.', 'JOB_NOT_OPEN')
      resolvedJobId = jobRes.rows[0].id
      resolvedJobTitle = jobRes.rows[0].title
    } else if (input.jobSlug) {
      const jobRes = await query<{ id: string; title: string }>(
        "SELECT id, title FROM jobs WHERE slug = $1 AND status = 'published' AND deleted_at IS NULL LIMIT 1",
        [input.jobSlug]
      )
      if (jobRes.rows.length === 0) throw badRequest('Referenced job posting is not open for applications.', 'JOB_NOT_OPEN')
      resolvedJobId = jobRes.rows[0].id
      resolvedJobTitle = jobRes.rows[0].title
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

        const initialSyncStatus = env.FRAPPE_SYNC_ENABLED && isFrappeConfigured() ? 'pending' : 'not_applicable'
        const appRes = await client.query<{ id: string; status: string; created_at: Date }>(
          `
          INSERT INTO applications (
            job_id, candidate_id, resume_id, experience, cover_note, status, submitted_ip, crm_sync_status,
            current_location, preferred_function, preferred_industry, current_employer,
            current_ctc, expected_ctc, notice_period, consent_privacy
          )
          VALUES ($1, $2, $3, $4, $5, 'new', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
          RETURNING id, status, created_at
          `,
          [
            resolvedJobId,
            candidateId,
            resumeId,
            input.experience,
            input.coverNote,
            (req.ip || '').slice(0, 64),
            initialSyncStatus,
            input.location,
            input.preferredFunction,
            input.preferredIndustry,
            input.currentEmployer,
            input.currentCtc,
            input.expectedCtc,
            input.noticePeriod,
            input.consentPrivacy
          ]
        )

        return { ...appRes.rows[0], resumeId, initialSyncStatus }
      })

      let crmSyncStatus = created.initialSyncStatus
      let crmReferenceId = ''

      if (created.initialSyncStatus === 'pending') {
        const sync = await submitCandidateApplicationToFrappe(
          {
            fullName: input.fullName,
            email: input.email,
            phone: input.phone,
            currentLocation: input.location,
            preferredFunction: input.preferredFunction,
            preferredIndustry: input.preferredIndustry,
            experience: input.experience,
            applyingJob: resolvedJobTitle || input.jobSlug || '',
            additionalInfo: input.coverNote
          },
          req.file
            ? {
                originalFilename: req.file.originalname,
                mimeType: req.file.mimetype,
                data: req.file.buffer
              }
            : null
        )

        if (sync.ok) {
          crmSyncStatus = 'synced'
          crmReferenceId = sync.referenceId || ''
          await query(
            `
            UPDATE applications
            SET crm_sync_status = 'synced', crm_reference_id = $1, crm_sync_error = '', crm_synced_at = NOW(), crm_retry_count = crm_retry_count + $2
            WHERE id = $3
            `,
            [crmReferenceId, Math.max(0, sync.attempts - 1), created.id]
          )
          if (sync.fileUrl && created.resumeId) {
            await query('UPDATE resumes SET frappe_file_url = $1 WHERE id = $2', [sync.fileUrl, created.resumeId])
          }
        } else {
          crmSyncStatus = 'failed'
          await query(
            `
            UPDATE applications
            SET crm_sync_status = 'failed', crm_sync_error = $1, crm_retry_count = crm_retry_count + $2
            WHERE id = $3
            `,
            [sync.message, Math.max(1, sync.attempts), created.id]
          )
        }
      }

      res.status(201).json({
        applicationId: created.id,
        applicationRef: created.id,
        status: created.status,
        submittedAt: created.created_at,
        crmSyncStatus,
        ...(crmReferenceId ? { crmReferenceId } : {})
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
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : ''
    const status = rawStatus ? String(normalizeAppStatusInput(rawStatus)) : ''
    const jobId = typeof req.query.jobId === 'string' && req.query.jobId.trim() ? req.query.jobId.trim() : ''
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const conditions: string[] = []
    const values: unknown[] = []

    if (status && ['new', 'screening', 'shortlisted', 'interview', 'offered', 'rejected', 'withdrawn'].includes(status)) {
      values.push(status)
      conditions.push(`a.status = $${values.length}`)
    }
    if (jobId === 'general') {
      conditions.push('a.job_id IS NULL')
    } else if (jobId) {
      values.push(jobId)
      conditions.push(`a.job_id = $${values.length}`)
    }
    if (q) {
      values.push(`%${q}%`)
      conditions.push(
        `(c.full_name ILIKE $${values.length} OR c.email ILIKE $${values.length} OR a.id::text ILIKE $${values.length} OR COALESCE(j.title, '') ILIKE $${values.length})`
      )
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const [result, jobsRes, adminsRes] = await Promise.all([
      query(
        `
        SELECT
          a.id,
          UPPER(SUBSTRING(a.id::text FROM 1 FOR 8)) AS "applicationRef",
          a.status,
          a.experience,
          a.experience AS "totalExperience",
          a.cover_note AS "coverLetter",
          a.internal_notes AS "internalNotes",
          a.current_location AS "currentLocation",
          a.preferred_function AS "preferredFunction",
          a.preferred_industry AS "preferredIndustry",
          a.current_employer AS "currentEmployer",
          a.current_ctc AS "currentCtc",
          a.expected_ctc AS "expectedCtc",
          a.notice_period AS "noticePeriod",
          a.consent_privacy AS "consentPrivacy",
          a.crm_sync_status AS "crmSyncStatus",
          a.crm_reference_id AS "crmReferenceId",
          a.crm_sync_error AS "crmSyncError",
          a.crm_synced_at AS "crmSyncedAt",
          a.crm_retry_count AS "crmRetryCount",
          a.created_at AS "submittedAt",
          a.created_at AS "createdAt",
          a.updated_at AS "updatedAt",
          j.id AS "jobId",
          UPPER(SUBSTRING(j.id::text FROM 1 FOR 8)) AS "jobRefId",
          COALESCE(j.title, 'General Resume Pool') AS "jobTitle",
          j.slug AS "jobSlug",
          c.id AS "candidateId",
          c.full_name AS "candidateName",
          c.full_name AS "fullName",
          c.email AS "candidateEmail",
          c.email AS "email",
          c.phone AS "candidatePhone",
          c.phone AS "phone",
          c.linkedin_url AS "linkedinUrl",
          r.id AS "resumeId",
          r.id AS "resumePublicId",
          r.original_filename AS "resumeFilename",
          r.original_filename AS "resumeName",
          COALESCE(r.size_bytes, 0) AS "resumeSize",
          (COALESCE(r.frappe_file_url, '') <> '') AS "hasCrmResume"
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        LEFT JOIN jobs j ON j.id = a.job_id
        LEFT JOIN resumes r ON r.id = a.resume_id
        ${where}
        ORDER BY a.created_at DESC
        `,
        values
      ),
      query(`
        SELECT id, UPPER(SUBSTRING(id::text FROM 1 FOR 8)) AS job_ref_id, title
        FROM jobs WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200
      `),
      query('SELECT id, full_name AS "fullName", email FROM admin_users WHERE is_active = TRUE ORDER BY full_name ASC')
    ])

    const applications = result.rows.map((row) => ({
      ...row,
      status: formatAppStatusLabel(String(row.status)),
      assignedTo: null,
      assignedToName: null,
      notesHistory: row.internalNotes
        ? String(row.internalNotes)
            .split(/\n---\n/)
            .filter(Boolean)
            .map((entry) => ({
              author: 'Admin',
              text: entry,
              createdAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt || '')
            }))
        : []
    }))

    res.json({ applications, jobs: jobsRes.rows, admins: adminsRes.rows, total: applications.length })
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
        a.current_location AS "currentLocation",
        a.preferred_function AS "preferredFunction",
        a.preferred_industry AS "preferredIndustry",
        a.current_employer AS "currentEmployer",
        a.current_ctc AS "currentCtc",
        a.expected_ctc AS "expectedCtc",
        a.notice_period AS "noticePeriod",
        a.consent_privacy AS "consentPrivacy",
        a.internal_notes AS "internalNotes",
        a.crm_sync_status AS "crmSyncStatus",
        a.crm_reference_id AS "crmReferenceId",
        a.crm_sync_error AS "crmSyncError",
        a.crm_synced_at AS "crmSyncedAt",
        a.crm_retry_count AS "crmRetryCount",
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
        r.size_bytes AS "resumeSizeBytes",
        (COALESCE(r.frappe_file_url, '') <> '') AS "hasCrmResume"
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

    const sets: string[] = []
    const values: unknown[] = []
    if (input.status !== undefined) {
      values.push(input.status)
      sets.push(`status = $${values.length}`)
    }
    if (input.internalNotes !== undefined) {
      values.push(input.internalNotes)
      sets.push(`internal_notes = $${values.length}`)
    } else if (input.appendNote) {
      const noteLine = `[${req.admin!.fullName} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}] ${input.appendNote}`
      values.push(noteLine)
      sets.push(`internal_notes = CASE WHEN internal_notes = '' THEN $${values.length} ELSE internal_notes || E'\\n---\\n' || $${values.length} END`)
    }

    if (sets.length === 0) {
      const existing = await query(
        'SELECT id, status, internal_notes AS "internalNotes", updated_at AS "updatedAt" FROM applications WHERE id = $1',
        [appId]
      )
      if (existing.rows.length === 0) throw notFound('Application not found.')
      res.json({
        application: { ...existing.rows[0], status: formatAppStatusLabel(String(existing.rows[0].status)) }
      })
      return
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
      details: { status: input.status, noteAdded: Boolean(input.appendNote) },
      ipAddress: req.ip || ''
    })

    res.json({
      application: { ...result.rows[0], status: formatAppStatusLabel(String(result.rows[0].status)) }
    })
  } catch (err) {
    next(err)
  }
}

adminApplicationsRouter.patch('/:id/status', requireAuth, requireCsrf, requirePermission('applications.write'), handleUpdateApplicationStatus)
adminApplicationsRouter.put('/:id', requireAuth, requireCsrf, requirePermission('applications.write'), handleUpdateApplicationStatus)

// POST /api/admin/applications/:id/crm-sync (safe retry — skips if already synced to prevent duplicates)
adminApplicationsRouter.post(
  '/:id/crm-sync',
  requireAuth,
  requireCsrf,
  requirePermission('applications.write'),
  async (req, res, next) => {
    try {
      const appRes = await query<{
        id: string
        crm_sync_status: string
        crm_reference_id: string
        experience: string
        cover_note: string
        current_location: string
        preferred_function: string
        preferred_industry: string
        full_name: string
        email: string
        phone: string
        location: string
        job_title: string | null
        resume_id: string | null
        storage_key: string | null
        original_filename: string | null
        mime_type: string | null
      }>(
        `
        SELECT
          a.id, a.crm_sync_status, a.crm_reference_id, a.experience, a.cover_note,
          a.current_location, a.preferred_function, a.preferred_industry,
          c.full_name, c.email, c.phone, c.location,
          j.title AS job_title,
          r.id AS resume_id, r.storage_key, r.original_filename, r.mime_type
        FROM applications a
        JOIN candidates c ON c.id = a.candidate_id
        LEFT JOIN jobs j ON j.id = a.job_id
        LEFT JOIN resumes r ON r.id = a.resume_id
        WHERE a.id = $1
        LIMIT 1
        `,
        [req.params.id]
      )
      const row = appRes.rows[0]
      if (!row) throw notFound('Application not found.')

      // Duplicate protection: never re-submit an application that is already synced to Frappe CRM
      if (row.crm_sync_status === 'synced') {
        res.json({
          ok: true,
          skipped: true,
          crmSyncStatus: 'synced',
          crmReferenceId: row.crm_reference_id
        })
        return
      }

      if (!isFrappeConfigured()) {
        throw badRequest('Frappe CRM credentials are not configured on the backend.', 'FRAPPE_NOT_CONFIGURED')
      }

      let resumeInput: { originalFilename: string; mimeType: string; data: Buffer } | null = null
      if (row.storage_key && row.original_filename && row.mime_type) {
        const buf = await getStorageAdapter().getPrivateObject(row.storage_key)
        resumeInput = {
          originalFilename: row.original_filename,
          mimeType: row.mime_type,
          data: buf
        }
      }

      const sync = await submitCandidateApplicationToFrappe(
        {
          fullName: row.full_name,
          email: row.email,
          phone: row.phone,
          currentLocation: row.current_location || row.location,
          preferredFunction: row.preferred_function || '',
          preferredIndustry: row.preferred_industry || '',
          experience: row.experience,
          applyingJob: row.job_title || '',
          additionalInfo: row.cover_note
        },
        resumeInput
      )

      if (sync.ok) {
        await query(
          `
          UPDATE applications
          SET crm_sync_status = 'synced', crm_reference_id = $1, crm_sync_error = '', crm_synced_at = NOW(), crm_retry_count = crm_retry_count + 1
          WHERE id = $2
          `,
          [sync.referenceId || '', row.id]
        )
        if (sync.fileUrl && row.resume_id) {
          await query('UPDATE resumes SET frappe_file_url = $1 WHERE id = $2', [sync.fileUrl, row.resume_id])
        }
      } else {
        await query(
          `
          UPDATE applications
          SET crm_sync_status = 'failed', crm_sync_error = $1, crm_retry_count = crm_retry_count + 1
          WHERE id = $2
          `,
          [sync.message, row.id]
        )
      }

      await recordAuditLog({
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        action: 'applications.crm_sync_retry',
        resourceType: 'application',
        resourceId: row.id,
        details: { ok: sync.ok, referenceId: sync.referenceId || null },
        ipAddress: req.ip || ''
      })

      res.status(sync.ok ? 200 : 502).json({
        ok: sync.ok,
        crmSyncStatus: sync.ok ? 'synced' : 'failed',
        ...(sync.referenceId ? { crmReferenceId: sync.referenceId } : {}),
        message: sync.message
      })
    } catch (err) {
      next(err)
    }
  }
)
