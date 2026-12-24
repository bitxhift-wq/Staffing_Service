import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createSession,
  logActivity,
  requireAuth,
  requireCsrf
} from '../auth.ts'
import {
  buildCookie,
  getClientIp,
  isHttpsRequest,
  readJsonBody,
  sendError,
  sendJson
} from '../http.ts'
import {
  RateLimiter,
  hashPassword,
  isSafeUrl,
  isValidEmail,
  safeEqualString,
  validatePasswordStrength,
  verifyPassword
} from '../security.ts'

export async function handleAdminAuthRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  authLimiter: RateLimiter
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)
  const secureCookie = isHttpsRequest(req)

  // GET /api/admin/auth/setup-status
  if (pathname === '/api/admin/auth/setup-status' && method === 'GET') {
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM admin_users').get() as { cnt: number }
    sendJson(res, 200, {
      needsSetup: row.cnt === 0,
      setupTokenRequired: Boolean((process.env.CMS_SETUP_TOKEN || '').trim())
    })
    return true
  }

  // POST /api/admin/auth/setup — only when zero admins exist
  if (pathname === '/api/admin/auth/setup' && method === 'POST') {
    const limit = authLimiter.check(`setup:${ip}`, 10, 15 * 60 * 1000)
    if (!limit.allowed) {
      sendError(res, 429, 'Too many setup attempts. Please wait and try again.', 'RATE_LIMITED', {
        'Retry-After': String(limit.retryAfterSec)
      })
      return true
    }

    const row = db.prepare('SELECT COUNT(*) AS cnt FROM admin_users').get() as { cnt: number }
    if (row.cnt > 0) {
      sendError(res, 403, 'Initial setup is already complete.', 'SETUP_COMPLETED')
      return true
    }

    const body = await readJsonBody<{
      fullName?: string
      email?: string
      password?: string
      setupToken?: string
    }>(req)

    const expectedSetupToken = (process.env.CMS_SETUP_TOKEN || '').trim()
    if (expectedSetupToken && !safeEqualString(expectedSetupToken, String(body.setupToken || ''))) {
      sendError(res, 403, 'Invalid setup token.', 'INVALID_SETUP_TOKEN')
      return true
    }

    const fullName = String(body.fullName || '').trim()
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')

    if (fullName.length < 2 || fullName.length > 100) {
      sendError(res, 400, 'Full name must be between 2 and 100 characters.')
      return true
    }
    if (!isValidEmail(email)) {
      sendError(res, 400, 'Please enter a valid email address.')
      return true
    }
    const pwErr = validatePasswordStrength(password)
    if (pwErr) {
      sendError(res, 400, pwErr)
      return true
    }

    const superRole = db.prepare("SELECT id, slug, name FROM admin_roles WHERE slug = 'super_admin'").get() as
      | { id: number; slug: string; name: string }
      | undefined
    if (!superRole) {
      sendError(res, 500, 'Super Admin role is not initialized.')
      return true
    }

    const pwHash = await hashPassword(password)
    let userId = 0
    db.exec('BEGIN IMMEDIATE')
    try {
      const check = db.prepare('SELECT COUNT(*) AS cnt FROM admin_users').get() as { cnt: number }
      if (check.cnt > 0) {
        db.exec('ROLLBACK')
        sendError(res, 403, 'Initial setup is already complete.')
        return true
      }
      const inserted = db.prepare(`
        INSERT INTO admin_users (full_name, email, password_hash, role_id, job_title, is_active, last_login_at)
        VALUES (?, ?, ?, ?, 'Super Administrator', 1, datetime('now'))
      `).run(fullName, email, pwHash, superRole.id)
      userId = Number(inserted.lastInsertRowid)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    const session = createSession(db, userId, req)
    logActivity(db, {
      actorId: userId,
      actorName: fullName,
      actorEmail: email,
      action: 'admin.setup',
      resourceType: 'admin_user',
      resourceId: userId,
      details: { role: 'super_admin' },
      ipAddress: ip
    })

    const perms = (
      db
        .prepare(`
          SELECT p.code FROM role_permissions rp
          JOIN admin_permissions p ON p.id = rp.permission_id
          WHERE rp.role_id = ?
        `)
        .all(superRole.id) as Array<{ code: string }>
    ).map((r) => r.code)

    sendJson(
      res,
      201,
      {
        user: {
          id: userId,
          fullName,
          email,
          jobTitle: 'Super Administrator',
          avatarUrl: '',
          roleSlug: superRole.slug,
          roleName: superRole.name,
          permissions: perms
        },
        csrfToken: session.csrfToken
      },
      {
        'Set-Cookie': buildCookie(SESSION_COOKIE_NAME, session.rawToken, {
          maxAgeSec: SESSION_TTL_SECONDS,
          httpOnly: true,
          sameSite: 'Lax',
          secure: secureCookie
        })
      }
    )
    return true
  }

  // POST /api/admin/auth/login
  if (pathname === '/api/admin/auth/login' && method === 'POST') {
    const limit = authLimiter.check(`login:${ip}`, 10, 15 * 60 * 1000)
    if (!limit.allowed) {
      sendError(res, 429, 'Too many login attempts. Please try again later.', 'RATE_LIMITED', {
        'Retry-After': String(limit.retryAfterSec)
      })
      return true
    }

    const body = await readJsonBody<{ email?: string; password?: string }>(req)
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')

    if (!isValidEmail(email) || !password) {
      sendError(res, 400, 'Email and password are required.')
      return true
    }

    const user = db.prepare(`
      SELECT
        u.id, u.full_name, u.email, u.password_hash, u.job_title, u.avatar_url, u.is_active, u.role_id,
        r.slug AS role_slug, r.name AS role_name
      FROM admin_users u
      JOIN admin_roles r ON r.id = u.role_id
      WHERE u.email = ?
    `).get(email) as
      | {
          id: number
          full_name: string
          email: string
          password_hash: string
          job_title: string
          avatar_url: string
          is_active: number
          role_id: number
          role_slug: string
          role_name: string
        }
      | undefined

    if (!user) {
      logActivity(db, {
        actorName: 'Anonymous',
        actorEmail: email,
        action: 'auth.login_failed',
        resourceType: 'session',
        details: { reason: 'unknown_email' },
        ipAddress: ip
      })
      sendError(res, 401, 'Invalid email or password.')
      return true
    }

    const valid = await verifyPassword(password, user.password_hash)
    if (!valid) {
      logActivity(db, {
        actorId: user.id,
        actorName: user.full_name,
        actorEmail: user.email,
        action: 'auth.login_failed',
        resourceType: 'session',
        details: { reason: 'invalid_password' },
        ipAddress: ip
      })
      sendError(res, 401, 'Invalid email or password.')
      return true
    }

    if (user.is_active !== 1) {
      logActivity(db, {
        actorId: user.id,
        actorName: user.full_name,
        actorEmail: user.email,
        action: 'auth.login_blocked',
        resourceType: 'admin_user',
        resourceId: user.id,
        details: { reason: 'account_deactivated' },
        ipAddress: ip
      })
      sendError(res, 403, 'This administrator account has been deactivated.')
      return true
    }

    db.prepare("UPDATE admin_users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(
      user.id
    )
    const session = createSession(db, user.id, req)

    const perms = (
      db
        .prepare(`
          SELECT p.code FROM role_permissions rp
          JOIN admin_permissions p ON p.id = rp.permission_id
          WHERE rp.role_id = ?
        `)
        .all(user.role_id) as Array<{ code: string }>
    ).map((r) => r.code)

    logActivity(db, {
      actorId: user.id,
      actorName: user.full_name,
      actorEmail: user.email,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: session.sessionId,
      ipAddress: ip
    })

    sendJson(
      res,
      200,
      {
        user: {
          id: user.id,
          fullName: user.full_name,
          email: user.email,
          jobTitle: user.job_title,
          avatarUrl: user.avatar_url,
          roleSlug: user.role_slug,
          roleName: user.role_name,
          permissions: perms
        },
        csrfToken: session.csrfToken
      },
      {
        'Set-Cookie': buildCookie(SESSION_COOKIE_NAME, session.rawToken, {
          maxAgeSec: SESSION_TTL_SECONDS,
          httpOnly: true,
          sameSite: 'Lax',
          secure: secureCookie
        })
      }
    )
    return true
  }

  // POST /api/admin/auth/logout
  if (pathname === '/api/admin/auth/logout' && method === 'POST') {
    const admin = requireAuth(db, req, res)
    if (!admin) return true
    if (!requireCsrf(req, res, admin)) return true

    db.prepare("UPDATE admin_sessions SET revoked_at = datetime('now') WHERE id = ?").run(admin.sessionId)
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'auth.logout',
      resourceType: 'session',
      resourceId: admin.sessionId,
      ipAddress: ip
    })

    sendJson(
      res,
      200,
      { ok: true },
      {
        'Set-Cookie': buildCookie(SESSION_COOKIE_NAME, '', {
          maxAgeSec: 0,
          httpOnly: true,
          sameSite: 'Lax',
          secure: secureCookie
        })
      }
    )
    return true
  }

  // GET /api/admin/auth/me
  if (pathname === '/api/admin/auth/me' && method === 'GET') {
    const admin = requireAuth(db, req, res)
    if (!admin) return true
    const userRow = db
      .prepare('SELECT last_login_at, created_at FROM admin_users WHERE id = ?')
      .get(admin.id) as { last_login_at: string | null; created_at: string } | undefined

    sendJson(res, 200, {
      user: {
        id: admin.id,
        fullName: admin.fullName,
        email: admin.email,
        jobTitle: admin.jobTitle,
        avatarUrl: admin.avatarUrl,
        roleSlug: admin.roleSlug,
        roleName: admin.roleName,
        permissions: admin.permissions,
        lastLoginAt: userRow?.last_login_at || null,
        createdAt: userRow?.created_at || null
      },
      csrfToken: admin.csrfToken
    })
    return true
  }

  // PUT /api/admin/profile
  if (pathname === '/api/admin/profile' && method === 'PUT') {
    const admin = requireAuth(db, req, res)
    if (!admin) return true
    if (!requireCsrf(req, res, admin)) return true

    const body = await readJsonBody<{
      fullName?: string
      jobTitle?: string
      avatarUrl?: string
      currentPassword?: string
      newPassword?: string
    }>(req)

    const fullName = body.fullName !== undefined ? String(body.fullName).trim() : admin.fullName
    const jobTitle = body.jobTitle !== undefined ? String(body.jobTitle).trim() : admin.jobTitle
    const avatarUrl = body.avatarUrl !== undefined ? String(body.avatarUrl).trim() : admin.avatarUrl

    if (fullName.length < 2 || fullName.length > 100) {
      sendError(res, 400, 'Full name must be between 2 and 100 characters.')
      return true
    }
    if (!isSafeUrl(avatarUrl)) {
      sendError(res, 400, 'Invalid avatar URL.')
      return true
    }

    if (body.newPassword) {
      const currentPassword = String(body.currentPassword || '')
      const userRow = db.prepare('SELECT password_hash FROM admin_users WHERE id = ?').get(admin.id) as {
        password_hash: string
      }
      const { verifyPassword } = await import('../security.ts')
      const ok = await verifyPassword(currentPassword, userRow.password_hash)
      if (!ok) {
        sendError(res, 400, 'Current password is incorrect.')
        return true
      }
      const pwErr = validatePasswordStrength(body.newPassword)
      if (pwErr) {
        sendError(res, 400, pwErr)
        return true
      }
      const newHash = await hashPassword(body.newPassword)
      db.prepare(`
        UPDATE admin_users
        SET full_name = ?, job_title = ?, avatar_url = ?, password_hash = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(fullName, jobTitle, avatarUrl, newHash, admin.id)

      // Revoke all other active sessions on password change
      db.prepare("UPDATE admin_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND id != ?").run(
        admin.id,
        admin.sessionId
      )
      logActivity(db, {
        actorId: admin.id,
        actorName: fullName,
        actorEmail: admin.email,
        action: 'profile.password_changed',
        resourceType: 'admin_user',
        resourceId: admin.id,
        ipAddress: ip
      })
    } else {
      db.prepare(`
        UPDATE admin_users
        SET full_name = ?, job_title = ?, avatar_url = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(fullName, jobTitle, avatarUrl, admin.id)

      logActivity(db, {
        actorId: admin.id,
        actorName: fullName,
        actorEmail: admin.email,
        action: 'profile.updated',
        resourceType: 'admin_user',
        resourceId: admin.id,
        ipAddress: ip
      })
    }

    sendJson(res, 200, { ok: true })
    return true
  }

  // GET /api/admin/profile/sessions
  if (pathname === '/api/admin/profile/sessions' && method === 'GET') {
    const admin = requireAuth(db, req, res)
    if (!admin) return true
    const sessions = db.prepare(`
      SELECT id, ip_address, user_agent, expires_at, created_at, last_seen_at
      FROM admin_sessions
      WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')
      ORDER BY last_seen_at DESC
    `).all(admin.id) as Array<{
      id: number
      ip_address: string
      user_agent: string
      expires_at: string
      created_at: string
      last_seen_at: string
    }>

    sendJson(res, 200, {
      sessions: sessions.map((s) => ({
        id: s.id,
        ipAddress: s.ip_address,
        userAgent: s.user_agent,
        expiresAt: s.expires_at,
        createdAt: s.created_at,
        lastSeenAt: s.last_seen_at,
        isCurrent: s.id === admin.sessionId
      }))
    })
    return true
  }

  // DELETE /api/admin/profile/sessions/:id
  const sessMatch = /^\/api\/admin\/profile\/sessions\/(\d+)$/.exec(pathname)
  if (sessMatch && method === 'DELETE') {
    const admin = requireAuth(db, req, res)
    if (!admin) return true
    if (!requireCsrf(req, res, admin)) return true
    const sid = Number(sessMatch[1])
    db.prepare("UPDATE admin_sessions SET revoked_at = datetime('now') WHERE id = ? AND user_id = ?").run(
      sid,
      admin.id
    )
    sendJson(res, 200, { ok: true })
    return true
  }

  return false
}
