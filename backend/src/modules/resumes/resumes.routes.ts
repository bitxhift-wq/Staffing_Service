import { Router } from 'express'
import { query } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { notFound } from '../../utils/errors.js'
import { getStorageAdapter } from '../../utils/storage.js'
import { sanitizeFilename } from '../../utils/slug.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const adminResumesRouter = Router()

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
        original_filename: string
        mime_type: string
      }>(
        'SELECT id, storage_key, original_filename, mime_type FROM resumes WHERE id = $1 LIMIT 1',
        [req.params.id]
      )
      const resume = result.rows[0]
      if (!resume) throw notFound('Resume not found.')

      const storage = getStorageAdapter()
      const data = await storage.getPrivateObject(resume.storage_key)

      await recordAuditLog({
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        action: 'resumes.download',
        resourceType: 'resume',
        resourceId: resume.id,
        ipAddress: req.ip || ''
      })

      const safeName = sanitizeFilename(resume.original_filename)
      res.setHeader('Content-Type', resume.mime_type)
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`)
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'private, no-store')
      res.send(data)
    } catch (err) {
      next(err)
    }
  }
)
