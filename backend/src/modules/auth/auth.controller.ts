import type { NextFunction, Request, Response } from 'express'
import { env } from '../../config/env.js'
import { LoginSchema } from './auth.schema.js'
import { loginAdmin, revokeSession } from './auth.service.js'

function cookieOptions(maxAge?: number) {
  const secure = env.isProduction || env.COOKIE_SAME_SITE === 'None'
  return {
    httpOnly: true,
    secure,
    sameSite: env.COOKIE_SAME_SITE.toLowerCase() as 'lax' | 'strict' | 'none',
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    ...(maxAge !== undefined ? { maxAge } : {})
  }
}

export async function handleLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = LoginSchema.parse(req.body)
    const session = await loginAdmin({
      email: parsed.email,
      password: parsed.password,
      ipAddress: req.ip || req.socket.remoteAddress || '',
      userAgent: String(req.headers['user-agent'] || '')
    })

    res.cookie(env.SESSION_COOKIE_NAME, session.rawToken, cookieOptions(session.maxAgeMs))
    res.json({
      user: session.user,
      csrfToken: session.csrfToken
    })
  } catch (err) {
    next(err)
  }
}

export async function handleLogout(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (req.admin) {
      await revokeSession(req.admin.sessionId, req.admin.id, req.admin.email, req.ip || '')
    }
    res.clearCookie(env.SESSION_COOKIE_NAME, cookieOptions())
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
}

export function handleMe(req: Request, res: Response): void {
  const admin = req.admin!
  const primaryRole = admin.roles[0] || ''
  res.json({
    user: {
      id: admin.id,
      fullName: admin.fullName,
      email: admin.email,
      jobTitle: admin.jobTitle,
      avatarUrl: '',
      isActive: admin.isActive,
      roleSlug: primaryRole,
      roleName: primaryRole.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      roles: admin.roles,
      permissions: admin.permissions
    },
    csrfToken: admin.csrfToken
  })
}

export async function handleSetupStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { query } = await import('../../config/database.js')
    const result = await query<{ n: string }>('SELECT COUNT(*)::text AS n FROM admin_users')
    const count = Number(result.rows[0]?.n || 0)
    res.json({
      needsSetup: count === 0,
      setupTokenRequired: false
    })
  } catch (err) {
    next(err)
  }
}
