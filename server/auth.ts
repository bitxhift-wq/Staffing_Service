import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { getClientIp, parseCookies, sendError } from './http.ts'
import { generateOpaqueToken, hashToken, safeEqualString } from './security.ts'

export const SESSION_COOKIE_NAME = 'smrikaam_admin_session'
export const SESSION_TTL_SECONDS = 60 * 60 * 12

export interface AuthenticatedAdmin {
  id: number
  fullName: string
  email: string
  jobTitle: string
  avatarUrl: string
  isActive: boolean
  roleId: number
  roleSlug: string
  roleName: string
  permissions: string[]
  sessionId: number
  csrfToken: string
}

export function createSession(
  db: DatabaseSync,
  userId: number,
  req: IncomingMessage
): { rawToken: string; csrfToken: string; expiresAt: string; sessionId: number } {
  const rawToken = generateOpaqueToken(32)
  const tokenHash = hashToken(rawToken)
  const csrfToken = generateOpaqueToken(24)
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString()
  const ip = getClientIp(req)
  const ua = String(req.headers['user-agent'] || '').slice(0, 300)

  const res = db.prepare(`
    INSERT INTO admin_sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, tokenHash, csrfToken, ip, ua, expiresAt)

  return { rawToken, csrfToken, expiresAt, sessionId: Number(res.lastInsertRowid) }
}

export function getUserPermissions(db: DatabaseSync, roleId: number): string[] {
  const rows = db.prepare(`
    SELECT p.code
    FROM role_permissions rp
    JOIN admin_permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = ?
    ORDER BY p.code ASC
  `).all(roleId) as Array<{ code: string }>
  return rows.map((r) => r.code)
}

export function authenticateRequest(db: DatabaseSync, req: IncomingMessage): AuthenticatedAdmin | null {
  const cookies = parseCookies(req)
  const rawToken = cookies[SESSION_COOKIE_NAME]
  if (!rawToken) return null

  const tokenHash = hashToken(rawToken)
  const row = db.prepare(`
    SELECT
      s.id AS session_id,
      s.csrf_token,
      s.expires_at,
      s.revoked_at,
      u.id AS user_id,
      u.full_name,
      u.email,
      u.job_title,
      u.avatar_url,
      u.is_active,
      u.role_id,
      r.slug AS role_slug,
      r.name AS role_name
    FROM admin_sessions s
    JOIN admin_users u ON u.id = s.user_id
    JOIN admin_roles r ON r.id = u.role_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as {
    session_id: number
    csrf_token: string
    expires_at: string
    revoked_at: string | null
    user_id: number
    full_name: string
    email: string
    job_title: string
    avatar_url: string
    is_active: number
    role_id: number
    role_slug: string
    role_name: string
  } | undefined

  if (!row) return null
  if (row.revoked_at !== null) return null
  if (row.is_active !== 1) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) return null

  db.prepare("UPDATE admin_sessions SET last_seen_at = datetime('now') WHERE id = ?").run(row.session_id)

  const permissions = getUserPermissions(db, row.role_id)

  return {
    id: row.user_id,
    fullName: row.full_name,
    email: row.email,
    jobTitle: row.job_title,
    avatarUrl: row.avatar_url,
    isActive: true,
    roleId: row.role_id,
    roleSlug: row.role_slug,
    roleName: row.role_name,
    permissions,
    sessionId: row.session_id,
    csrfToken: row.csrf_token
  }
}

export function requireAuth(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): AuthenticatedAdmin | null {
  const admin = authenticateRequest(db, req)
  if (!admin) {
    sendError(res, 401, 'Authentication required.', 'UNAUTHORIZED')
    return null
  }
  return admin
}

export function requireCsrf(req: IncomingMessage, res: ServerResponse, admin: AuthenticatedAdmin): boolean {
  const method = (req.method || 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true

  const headerToken = String(req.headers['x-csrf-token'] || '')
  if (!safeEqualString(admin.csrfToken, headerToken)) {
    sendError(res, 403, 'Invalid or missing CSRF token.', 'CSRF_FAILED')
    return false
  }
  return true
}

export function hasPermission(admin: AuthenticatedAdmin, permission: string): boolean {
  return admin.roleSlug === 'super_admin' || admin.permissions.includes(permission)
}

export function requirePermission(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  permission: string,
  checkCsrf = true
): AuthenticatedAdmin | null {
  const admin = requireAuth(db, req, res)
  if (!admin) return null
  if (checkCsrf && !requireCsrf(req, res, admin)) return null
  if (!hasPermission(admin, permission)) {
    sendError(res, 403, `Forbidden: missing permission "${permission}".`, 'FORBIDDEN')
    return null
  }
  return admin
}

export function logActivity(
  db: DatabaseSync,
  params: {
    actorId?: number | null
    actorName?: string
    actorEmail?: string
    action: string
    resourceType: string
    resourceId?: string | number
    details?: Record<string, unknown>
    ipAddress?: string
  }
): void {
  db.prepare(`
    INSERT INTO admin_activity_logs (
      actor_id, actor_name, actor_email, action, resource_type, resource_id, details_json, ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.actorId ?? null,
    params.actorName || 'System',
    params.actorEmail || '',
    params.action,
    params.resourceType,
    String(params.resourceId ?? ''),
    JSON.stringify(params.details || {}),
    params.ipAddress || ''
  )
}
