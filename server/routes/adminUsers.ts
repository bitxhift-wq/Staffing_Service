import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { logActivity, requirePermission } from '../auth.ts'
import { getClientIp, readJsonBody, sendError, sendJson } from '../http.ts'
import { hashPassword, isValidEmail, validatePasswordStrength } from '../security.ts'

export async function handleAdminUserAndRoleRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)

  // =========================================================================
  // USER MANAGEMENT (Never returns password_hash!)
  // =========================================================================
  if (pathname === '/api/admin/users' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'users.read', false)
    if (!admin) return true

    const rows = db.prepare(`
      SELECT
        u.id, u.full_name, u.email, u.job_title, u.avatar_url, u.is_active,
        u.last_login_at, u.created_at, u.updated_at, u.role_id,
        r.slug AS role_slug, r.name AS role_name,
        (SELECT COUNT(*) FROM admin_sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > datetime('now')) AS active_sessions
      FROM admin_users u
      JOIN admin_roles r ON r.id = u.role_id
      ORDER BY u.id ASC
    `).all() as Array<Record<string, unknown>>

    sendJson(res, 200, {
      users: rows.map((u) => ({
        id: Number(u.id),
        fullName: String(u.full_name),
        email: String(u.email),
        jobTitle: String(u.job_title || ''),
        avatarUrl: String(u.avatar_url || ''),
        isActive: Number(u.is_active) === 1,
        roleId: Number(u.role_id),
        roleSlug: String(u.role_slug),
        roleName: String(u.role_name),
        lastLoginAt: u.last_login_at || null,
        createdAt: u.created_at,
        activeSessions: Number(u.active_sessions || 0)
      }))
    })
    return true
  }

  if (pathname === '/api/admin/users' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'users.write')
    if (!admin) return true

    const body = await readJsonBody<{
      fullName?: string
      email?: string
      password?: string
      roleId?: number
      jobTitle?: string
      isActive?: boolean
    }>(req)

    const fullName = String(body.fullName || '').trim()
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')
    const roleId = Number(body.roleId)

    if (fullName.length < 2 || fullName.length > 100) {
      sendError(res, 400, 'Full name must be between 2 and 100 characters.')
      return true
    }
    if (!isValidEmail(email)) {
      sendError(res, 400, 'Valid email address is required.')
      return true
    }
    const pwErr = validatePasswordStrength(password)
    if (pwErr) {
      sendError(res, 400, pwErr)
      return true
    }
    if (db.prepare('SELECT id FROM admin_users WHERE email = ?').get(email)) {
      sendError(res, 409, 'An administrator with this email already exists.')
      return true
    }
    const role = db.prepare('SELECT id, slug, name FROM admin_roles WHERE id = ?').get(roleId) as
      | { id: number; slug: string; name: string }
      | undefined
    if (!role) {
      sendError(res, 400, 'Selected role does not exist.')
      return true
    }
    // Only super_admin can create another super_admin (already enforced by users.write, extra defense in depth)
    if (role.slug === 'super_admin' && admin.roleSlug !== 'super_admin') {
      sendError(res, 403, 'Only Super Admins can assign the Super Admin role.')
      return true
    }

    const pwHash = await hashPassword(password)
    const ins = db.prepare(`
      INSERT INTO admin_users (full_name, email, password_hash, role_id, job_title, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(fullName, email, pwHash, roleId, String(body.jobTitle || role.name).trim(), body.isActive === false ? 0 : 1)

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'user.created',
      resourceType: 'admin_user',
      resourceId: Number(ins.lastInsertRowid),
      details: { email, role: role.slug },
      ipAddress: ip
    })

    sendJson(res, 201, { id: Number(ins.lastInsertRowid) })
    return true
  }

  const userIdMatch = /^\/api\/admin\/users\/(\d+)$/.exec(pathname)
  if (userIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'users.write')
    if (!admin) return true

    const targetId = Number(userIdMatch[1])
    const existing = db.prepare(`
      SELECT u.*, r.slug AS role_slug
      FROM admin_users u
      JOIN admin_roles r ON r.id = u.role_id
      WHERE u.id = ?
    `).get(targetId) as Record<string, unknown> | undefined

    if (!existing) {
      sendError(res, 404, 'Administrator not found.')
      return true
    }

    const body = await readJsonBody<{
      fullName?: string
      email?: string
      jobTitle?: string
      roleId?: number
      isActive?: boolean
    }>(req)

    const fullName = body.fullName !== undefined ? String(body.fullName).trim() : String(existing.full_name)
    const email = body.email !== undefined ? String(body.email).trim().toLowerCase() : String(existing.email)
    const jobTitle = body.jobTitle !== undefined ? String(body.jobTitle).trim() : String(existing.job_title)
    const nextRoleId = body.roleId !== undefined ? Number(body.roleId) : Number(existing.role_id)
    const nextActive = body.isActive !== undefined ? Boolean(body.isActive) : Number(existing.is_active) === 1

    if (fullName.length < 2 || !isValidEmail(email)) {
      sendError(res, 400, 'Valid full name and email are required.')
      return true
    }
    if (db.prepare('SELECT id FROM admin_users WHERE email = ? AND id != ?').get(email, targetId)) {
      sendError(res, 409, 'Another administrator already uses this email.')
      return true
    }

    const nextRole = db.prepare('SELECT id, slug FROM admin_roles WHERE id = ?').get(nextRoleId) as
      | { id: number; slug: string }
      | undefined
    if (!nextRole) {
      sendError(res, 400, 'Selected role does not exist.')
      return true
    }
    if (nextRole.slug === 'super_admin' && admin.roleSlug !== 'super_admin') {
      sendError(res, 403, 'Privilege escalation blocked: only Super Admins can assign Super Admin role.')
      return true
    }

    // Protect last active Super Admin from deactivation or demotion
    if (existing.role_slug === 'super_admin' && (!nextActive || nextRole.slug !== 'super_admin')) {
      const activeSuperCount = (
        db.prepare(`
          SELECT COUNT(*) AS cnt FROM admin_users u
          JOIN admin_roles r ON r.id = u.role_id
          WHERE r.slug = 'super_admin' AND u.is_active = 1 AND u.id != ?
        `).get(targetId) as { cnt: number }
      ).cnt
      if (activeSuperCount === 0) {
        sendError(res, 400, 'Cannot demote or deactivate the last active Super Admin.')
        return true
      }
    }

    db.prepare(`
      UPDATE admin_users
      SET full_name = ?, email = ?, job_title = ?, role_id = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(fullName, email, jobTitle, nextRoleId, nextActive ? 1 : 0, targetId)

    // Revoke sessions immediately if deactivated or role changed
    if (!nextActive || nextRoleId !== Number(existing.role_id)) {
      db.prepare("UPDATE admin_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(
        targetId
      )
    }

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'user.updated',
      resourceType: 'admin_user',
      resourceId: targetId,
      details: { email, role: nextRole.slug, isActive: nextActive },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  const resetPwMatch = /^\/api\/admin\/users\/(\d+)\/reset-password$/.exec(pathname)
  if (resetPwMatch && method === 'POST') {
    const admin = requirePermission(db, req, res, 'users.write')
    if (!admin) return true

    const targetId = Number(resetPwMatch[1])
    const existing = db.prepare('SELECT id, email FROM admin_users WHERE id = ?').get(targetId) as
      | { id: number; email: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Administrator not found.')
      return true
    }

    const body = await readJsonBody<{ newPassword?: string }>(req)
    const pwErr = validatePasswordStrength(String(body.newPassword || ''))
    if (pwErr) {
      sendError(res, 400, pwErr)
      return true
    }

    const pwHash = await hashPassword(String(body.newPassword))
    db.prepare("UPDATE admin_users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
      pwHash,
      targetId
    )
    db.prepare("UPDATE admin_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(
      targetId
    )

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'user.password_reset',
      resourceType: 'admin_user',
      resourceId: targetId,
      details: { targetEmail: existing.email },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  const revokeMatch = /^\/api\/admin\/users\/(\d+)\/revoke-sessions$/.exec(pathname)
  if (revokeMatch && method === 'POST') {
    const admin = requirePermission(db, req, res, 'users.write')
    if (!admin) return true

    const targetId = Number(revokeMatch[1])
    const existing = db.prepare('SELECT id, email FROM admin_users WHERE id = ?').get(targetId) as
      | { id: number; email: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Administrator not found.')
      return true
    }

    const result = db
      .prepare("UPDATE admin_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL")
      .run(targetId)

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'user.sessions_revoked',
      resourceType: 'admin_user',
      resourceId: targetId,
      details: { targetEmail: existing.email, revokedCount: Number(result.changes) },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true, revokedCount: Number(result.changes) })
    return true
  }

  if (userIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'users.write')
    if (!admin) return true

    const targetId = Number(userIdMatch[1])
    if (targetId === admin.id) {
      sendError(res, 400, 'You cannot delete your own administrator account.')
      return true
    }

    const existing = db.prepare(`
      SELECT u.id, u.email, r.slug AS role_slug
      FROM admin_users u
      JOIN admin_roles r ON r.id = u.role_id
      WHERE u.id = ?
    `).get(targetId) as { id: number; email: string; role_slug: string } | undefined
    if (!existing) {
      sendError(res, 404, 'Administrator not found.')
      return true
    }

    if (existing.role_slug === 'super_admin') {
      const otherSuper = (
        db.prepare(`
          SELECT COUNT(*) AS cnt FROM admin_users u
          JOIN admin_roles r ON r.id = u.role_id
          WHERE r.slug = 'super_admin' AND u.is_active = 1 AND u.id != ?
        `).get(targetId) as { cnt: number }
      ).cnt
      if (otherSuper === 0) {
        sendError(res, 400, 'Cannot remove the last active Super Admin.')
        return true
      }
    }

    db.prepare('DELETE FROM admin_users WHERE id = ?').run(targetId)
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'user.deleted',
      resourceType: 'admin_user',
      resourceId: targetId,
      details: { targetEmail: existing.email },
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  // =========================================================================
  // ROLES & PERMISSIONS
  // =========================================================================
  if (pathname === '/api/admin/roles' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'roles.read', false)
    if (!admin) return true

    const roles = db.prepare(`
      SELECT r.*, (SELECT COUNT(*) FROM admin_users u WHERE u.role_id = r.id) AS user_count
      FROM admin_roles r
      ORDER BY r.id ASC
    `).all() as Array<Record<string, unknown>>

    const permissions = db
      .prepare('SELECT id, code, label, category, description FROM admin_permissions ORDER BY category ASC, code ASC')
      .all() as Array<Record<string, unknown>>

    const rolePerms = db.prepare(`
      SELECT rp.role_id, p.code
      FROM role_permissions rp
      JOIN admin_permissions p ON p.id = rp.permission_id
    `).all() as Array<{ role_id: number; code: string }>

    const permMap = new Map<number, string[]>()
    for (const rp of rolePerms) {
      const list = permMap.get(rp.role_id) || []
      list.push(rp.code)
      permMap.set(rp.role_id, list)
    }

    sendJson(res, 200, {
      roles: roles.map((r) => ({
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        description: String(r.description || ''),
        isSystem: Number(r.is_system) === 1,
        userCount: Number(r.user_count || 0),
        permissions: permMap.get(Number(r.id)) || []
      })),
      permissions: permissions.map((p) => ({
        id: Number(p.id),
        code: String(p.code),
        label: String(p.label),
        category: String(p.category),
        description: String(p.description || '')
      }))
    })
    return true
  }

  const rolePermMatch = /^\/api\/admin\/roles\/(\d+)\/permissions$/.exec(pathname)
  if (rolePermMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'roles.write')
    if (!admin) return true

    const roleId = Number(rolePermMatch[1])
    const role = db.prepare('SELECT id, slug, name FROM admin_roles WHERE id = ?').get(roleId) as
      | { id: number; slug: string; name: string }
      | undefined
    if (!role) {
      sendError(res, 404, 'Role not found.')
      return true
    }
    if (role.slug === 'super_admin') {
      sendError(res, 400, 'Super Admin always retains complete system permissions.')
      return true
    }

    const body = await readJsonBody<{ permissions?: string[] }>(req)
    if (!Array.isArray(body.permissions)) {
      sendError(res, 400, 'permissions array is required.')
      return true
    }

    const validPerms = db.prepare('SELECT id, code FROM admin_permissions').all() as Array<{ id: number; code: string }>
    const codeToId = new Map(validPerms.map((p) => [p.code, p.id]))

    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId)
      const ins = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)')
      for (const code of body.permissions) {
        const pid = codeToId.get(String(code))
        if (pid) ins.run(roleId, pid)
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'role.permissions_updated',
      resourceType: 'admin_role',
      resourceId: role.slug,
      details: { permissionCount: body.permissions.length },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  return false
}
