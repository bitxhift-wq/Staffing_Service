import crypto from 'node:crypto'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { buildCorsOptions } from './config/cors.js'
import { checkDatabaseHealth } from './config/database.js'
import { adminRateLimiter } from './middleware/rate-limit.middleware.js'
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { usersRouter } from './modules/users/users.routes.js'
import { rolesRouter } from './modules/roles/roles.routes.js'
import { adminJobsRouter, publicJobsRouter } from './modules/jobs/jobs.routes.js'
import { adminApplicationsRouter, publicApplicationsRouter } from './modules/applications/applications.routes.js'
import { adminResumesRouter } from './modules/resumes/resumes.routes.js'
import { adminCmsRouter, publicCmsRouter } from './modules/cms/cms.routes.js'
import { adminMediaRouter, publicMediaRouter } from './modules/media/media.routes.js'
import { adminEnquiriesRouter, publicEnquiriesRouter } from './modules/enquiries/enquiries.routes.js'
import { auditRouter } from './modules/audit/audit.routes.js'
import { adminCompatRouter, publicCompatRouter } from './modules/compat/compat.routes.js'

export function createApp(options?: { allowedOrigins?: string[] }) {
  const app = express()

  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  app.use((req, res, next) => {
    const requestId = typeof req.headers['x-request-id'] === 'string'
      ? req.headers['x-request-id'].slice(0, 64)
      : crypto.randomUUID()
    req.requestId = requestId
    res.setHeader('X-Request-Id', requestId)
    next()
  })

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  )
  app.use(cors(buildCorsOptions(options?.allowedOrigins)))
  app.use(cookieParser())
  app.use(express.json({ limit: '2mb' }))
  app.use(express.urlencoded({ extended: true, limit: '2mb' }))

  // Public health check (never exposes secrets or DB URL)
  app.get('/api/health', async (_req, res) => {
    const db = await checkDatabaseHealth()
    res.status(db.ok ? 200 : 503).json({
      ok: db.ok,
      service: 'smrikaam-workforce-backend',
      database: db.ok ? 'connected' : 'unavailable',
      latencyMs: db.latencyMs,
      timestamp: new Date().toISOString()
    })
  })

  // Public endpoints
  app.use('/api/public', publicCompatRouter)
  app.use('/api/public/jobs/apply', publicApplicationsRouter)
  app.use('/api/public/jobs', publicJobsRouter)
  app.use('/api/public/applications', publicApplicationsRouter)
  app.use('/api/public/cms', publicCmsRouter)
  app.use('/api/public/pages', (req, res, next) => {
    req.url = `/pages${req.url}`
    publicCmsRouter(req, res, next)
  })
  app.use('/api/public/media', publicMediaRouter)
  app.use('/api/public/enquiries', publicEnquiriesRouter)

  // Admin endpoints
  app.use('/api/admin', adminRateLimiter)
  app.use('/api/admin/enquiries', adminEnquiriesRouter)
  app.use('/api/admin', adminCompatRouter)
  app.use('/api/admin/auth', authRouter)
  app.use('/api/admin/users', usersRouter)
  app.use('/api/admin/roles', rolesRouter)
  app.use('/api/admin/jobs', adminJobsRouter)
  app.use('/api/admin/applications', adminApplicationsRouter)
  app.use('/api/admin/resumes', adminResumesRouter)
  app.use('/api/admin/cms', adminCmsRouter)
  app.use('/api/admin/pages', (req, res, next) => {
    req.url = `/pages${req.url}`
    adminCmsRouter(req, res, next)
  })
  app.use('/api/admin/media', adminMediaRouter)
  app.use('/api/admin/audit-logs', auditRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
