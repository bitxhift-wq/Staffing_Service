import type { NextFunction, Request, Response } from 'express'
import { env } from '../config/env.js'
import { query } from '../config/database.js'
import { hashToken, safeEqualString } from '../utils/crypto.js'
import { forbidden, unauthorized } from '../utils/errors.js'

interface SessionJoinRow {
  session_id: string
  csrf_token: string
  expires_at: Date
  revoked_at: Date | null
  user_id: string
  full_name: string
  email: string
  job_title: string
  is_active: boolean
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = req.cookies?.[env.SESSION_COOKIE_NAME]
    if (!rawToken || typeof rawToken !== 'string') {
      next(unauthorized('Authentication required.'))
      return
    }

    const tokenHash = hashToken(rawToken)
    const sessionRes = await query<SessionJoinRow>(
      `
      SELECT
        s.id AS session_id,
        s.csrf_token,
        s.expires_at,
        s.revoked_at,
        u.id AS user_id,
        u.full_name,
        u.email,
        u.job_title,
        u.is_active
      FROM sessions s
      JOIN admin_users u ON u.id = s.user_id
      WHERE s.token_hash = $1
      LIMIT 1
      `,
      [tokenHash]
    )

    const row = sessionRes.rows[0]
    if (!row || row.revoked_at !== null || !row.is_active || new Date(row.expires_at).getTime() <= Date.now()) {
      next(unauthorized('Session expired or invalid.', 'SESSION_INVALID'))
      return
    }

    const rolesRes = await query<{ slug: string }>(
      `
      SELECT r.slug
      FROM admin_user_roles aur
      JOIN roles r ON r.id = aur.role_id
      WHERE aur.user_id = $1
      ORDER BY r.slug ASC
      `,
      [row.user_id]
    )

    const permsRes = await query<{ code: string }>(
      `
      SELECT DISTINCT p.code
      FROM admin_user_roles aur
      JOIN role_permissions rp ON rp.role_id = aur.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE aur.user_id = $1
      ORDER BY p.code ASC
      `,
      [row.user_id]
    )

    // Update last_seen_at asynchronously without blocking auth
    void query('UPDATE sessions SET last_seen_at = NOW() WHERE id = $1', [row.session_id]).catch(() => {})

    req.admin = {
      id: row.user_id,
      fullName: row.full_name,
      email: row.email,
      jobTitle: row.job_title,
      isActive: row.is_active,
      roles: rolesRes.rows.map((r) => r.slug),
      permissions: permsRes.rows.map((p) => p.code),
      sessionId: row.session_id,
      csrfToken: row.csrf_token
    }

    next()
  } catch (err) {
    next(err)
  }
}

export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next()
    return
  }

  if (!req.admin) {
    next(unauthorized('Authentication required.'))
    return
  }

  const provided = String(req.headers['x-csrf-token'] || '')
  if (!provided || !safeEqualString(req.admin.csrfToken, provided)) {
    next(forbidden('Invalid or missing CSRF token.', 'CSRF_FAILED'))
    return
  }

  next()
}
