import { env } from '../../config/env.js'
import { query, withTransaction } from '../../config/database.js'
import { generateOpaqueToken, hashToken, verifyPassword } from '../../utils/crypto.js'
import { forbidden, unauthorized } from '../../utils/errors.js'
import { recordAuditLog } from '../audit/audit.service.js'

interface AdminLoginRow {
  id: string
  full_name: string
  email: string
  password_hash: string
  job_title: string
  is_active: boolean
}

export async function loginAdmin(params: {
  email: string
  password: string
  ipAddress: string
  userAgent: string
}) {
  const email = params.email.trim().toLowerCase()

  const userRes = await query<AdminLoginRow>(
    `
    SELECT id, full_name, email, password_hash, job_title, is_active
    FROM admin_users
    WHERE LOWER(email) = LOWER($1)
    LIMIT 1
    `,
    [email]
  )

  const user = userRes.rows[0]
  if (!user) {
    await recordAuditLog({
      actorEmail: email,
      action: 'auth.login_failed',
      resourceType: 'session',
      details: { reason: 'unknown_user' },
      ipAddress: params.ipAddress
    })
    throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS')
  }

  const valid = await verifyPassword(params.password, user.password_hash)
  if (!valid) {
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      action: 'auth.login_failed',
      resourceType: 'session',
      details: { reason: 'wrong_password' },
      ipAddress: params.ipAddress
    })
    throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS')
  }

  if (!user.is_active) {
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      action: 'auth.login_blocked',
      resourceType: 'session',
      details: { reason: 'inactive_user' },
      ipAddress: params.ipAddress
    })
    throw forbidden('Your account has been deactivated.', 'ACCOUNT_DISABLED')
  }

  const rawToken = generateOpaqueToken(32)
  const tokenHash = hashToken(rawToken)
  const csrfToken = generateOpaqueToken(24)
  const ttlMs = env.SESSION_TTL_HOURS * 60 * 60 * 1000
  const expiresAt = new Date(Date.now() + ttlMs)

  const result = await withTransaction(async (client) => {
    await client.query(
      `
      INSERT INTO sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [user.id, tokenHash, csrfToken, params.ipAddress.slice(0, 64), params.userAgent.slice(0, 300), expiresAt]
    )

    await client.query('UPDATE admin_users SET last_login_at = NOW() WHERE id = $1', [user.id])

    const rolesRes = await client.query<{ slug: string; name: string }>(
      `
      SELECT r.slug, r.name
      FROM admin_user_roles aur
      JOIN roles r ON r.id = aur.role_id
      WHERE aur.user_id = $1
      ORDER BY r.slug ASC
      `,
      [user.id]
    )

    const permsRes = await client.query<{ code: string }>(
      `
      SELECT DISTINCT p.code
      FROM admin_user_roles aur
      JOIN role_permissions rp ON rp.role_id = aur.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE aur.user_id = $1
      ORDER BY p.code ASC
      `,
      [user.id]
    )

    return {
      roles: rolesRes.rows.map((r) => r.slug),
      roleName: rolesRes.rows[0]?.name || '',
      permissions: permsRes.rows.map((p) => p.code)
    }
  })

  await recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    action: 'auth.login',
    resourceType: 'session',
    ipAddress: params.ipAddress
  })

  return {
    rawToken,
    csrfToken,
    maxAgeMs: ttlMs,
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      jobTitle: user.job_title,
      avatarUrl: '',
      isActive: user.is_active,
      roleSlug: result.roles[0] || '',
      roleName: result.roleName || result.roles[0] || '',
      roles: result.roles,
      permissions: result.permissions
    }
  }
}

export async function revokeSession(sessionId: string, actorId: string, actorEmail: string, ipAddress: string): Promise<void> {
  await query('UPDATE sessions SET revoked_at = NOW() WHERE id = $1', [sessionId])
  await recordAuditLog({
    actorId,
    actorEmail,
    action: 'auth.logout',
    resourceType: 'session',
    resourceId: sessionId,
    ipAddress
  })
}
