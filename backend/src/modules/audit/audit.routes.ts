import { Router } from 'express'
import { requireAuth } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { listAuditLogs } from './audit.service.js'

export const auditRouter = Router()

auditRouter.get('/', requireAuth, requirePermission('audit.read'), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1))
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 25)))
    const action = typeof req.query.action === 'string' && req.query.action.trim() ? req.query.action.trim() : undefined
    const resourceType =
      typeof req.query.resourceType === 'string' && req.query.resourceType.trim()
        ? req.query.resourceType.trim()
        : undefined
    const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined

    const result = await listAuditLogs({ page, pageSize, action, resourceType, q })
    res.json(result)
  } catch (err) {
    next(err)
  }
})
