import { Router } from 'express'
import { query } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { notFound } from '../../utils/errors.js'
import { getStorageAdapter } from '../../utils/storage.js'
import { fetchFrappePrivateFile } from '../../utils/frappeClient.js'
import { sanitizeFilename } from '../../utils/slug.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const adminResumesRouter = Router()

// GET /api/admin/resumes (authenticated metadata listing — never exposes public URLs)
adminResumesRouter.get('/', requireAuth, requirePermission('resumes.download'), async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const values: unknown[] = []
    const where = q ? (values.push(`%${q}%`), 'WHERE r.original_filename ILIKE $1 OR c.full_name ILIKE $1 OR c.email ILIKE $1') : ''
    const result = await query(
      `
      SELECT
        r.id,
        r.id AS "public_id",
        r.original_filename,
        r.mime_type,
        r.size_bytes,
        r.created_at,
        c.full_name AS "candidateName",
        c.email AS "candidateEmail"
      FROM resumes r
      LEFT JOIN candidates c ON c.id = r.candidate_id
      ${where}
      ORDER BY r.created_at DESC
      LIMIT 100
      `,
      values
    )
    res.json({ resumes: result.rows })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/resumes/:id/download (authenticated + RBAC-checked private download)
adminResumesRouter.get(
  '/:id/download',
  requireAuth,
  requirePermission('resumes.download'),
  async (req, res, next) => {
    try {
      const result = await query<{
        id: string
        storage_key: string
        frappe_file_url: string
        original_filename: string
        mime_type: string
      }>(
        'SELECT id, storage_key, frappe_file_url, original_filename, mime_type FROM resumes WHERE id = $1 LIMIT 1',
        [req.params.id]
      )
      const resume = result.rows[0]
      if (!resume) throw notFound('Resume not found.')

      const data = resume.frappe_file_url
        ? await fetchFrappePrivateFile(resume.frappe_file_url)
        : await getStorageAdapter().getPrivateObject(resume.storage_key)

      const inlineRequested = req.query.inline === '1' || req.query.inline === 'true'
      const isInlineSafe = inlineRequested && resume.mime_type === 'application/pdf'

      await recordAuditLog({
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        action: isInlineSafe ? 'resumes.view' : 'resumes.download',
        resourceType: 'resume',
        resourceId: resume.id,
        ipAddress: req.ip || ''
      })

      const safeName = sanitizeFilename(resume.original_filename)
      res.setHeader('Content-Type', resume.mime_type)
      res.setHeader('Content-Disposition', `${isInlineSafe ? 'inline' : 'attachment'}; filename="${safeName}"`)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'private, no-store')
      res.send(data)
    } catch (err) {
      next(err)
    }
  }
)
