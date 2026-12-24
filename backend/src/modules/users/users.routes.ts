import { Router } from 'express'
import { z } from 'zod'
import { query, withTransaction } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { hashPassword } from '../../utils/crypto.js'
import { badRequest, forbidden, notFound } from '../../utils/errors.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const usersRouter = Router()

const CreateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email(),
  password: z.string().min(12, 'Password must be at least 12 characters long.'),
  jobTitle: z.string().trim().max(160).optional().default(''),
  roleSlugs: z.array(z.string().trim().min(1)).min(1).optional(),
  roleId: z.string().uuid().optional()
}).refine((d) => Boolean(d.roleSlugs?.length || d.roleId), {
  message: 'At least one role is required.'
})

const UpdateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  email: z.string().trim().email().optional(),
  jobTitle: z.string().trim().max(160).optional(),
  isActive: z.boolean().optional(),
  roleSlugs: z.array(z.string().trim().min(1)).min(1).optional(),
  roleId: z.string().uuid().optional()
})

function isSuperAdmin(req: import('express').Request): boolean {
  return Boolean(req.admin?.roles?.includes('super_admin'))
}

usersRouter.get('/', requireAuth, requirePermission('users.read'), async (_req, res, next) => {
  try {
    const result = await query(
      `
      SELECT
        u.id,
        u.full_name AS "fullName",
        u.email,
        u.job_title AS "jobTitle",
        u.is_active AS "isActive",
        u.last_login_at AS "lastLoginAt",
        u.created_at AS "createdAt",
        COALESCE(
          ARRAY_AGG(r.slug ORDER BY r.slug) FILTER (WHERE r.slug IS NOT NULL),
          ARRAY[]::text[]
        ) AS roles,
        (ARRAY_AGG(r.id ORDER BY r.slug) FILTER (WHERE r.id IS NOT NULL))[1] AS "roleId",
        (ARRAY_AGG(r.slug ORDER BY r.slug) FILTER (WHERE r.slug IS NOT NULL))[1] AS "roleSlug",
        COALESCE((ARRAY_AGG(r.name ORDER BY r.slug) FILTER (WHERE r.name IS NOT NULL))[1], '') AS "roleName",
        (
          SELECT COUNT(*)::int FROM sessions s
          WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()
        ) AS "activeSessions"
      FROM admin_users u
      LEFT JOIN admin_user_roles aur ON aur.user_id = u.id
      LEFT JOIN roles r ON r.id = aur.role_id
      GROUP BY u.id
      ORDER BY u.created_at DESC
      `
    )
    res.json({ users: result.rows })
  } catch (err) {
    next(err)
  }
})

usersRouter.post('/', requireAuth, requireCsrf, requirePermission('users.write'), async (req, res, next) => {
  try {
    const input = CreateUserSchema.parse(req.body)
    const passwordHash = await hashPassword(input.password)

    const created = await withTransaction(async (client) => {
      const uniqueSlugs = input.roleSlugs ? Array.from(new Set(input.roleSlugs)) : []
      const rolesRes = uniqueSlugs.length > 0
        ? await client.query<{ id: string; slug: string }>(
            'SELECT id, slug FROM roles WHERE slug = ANY($1::text[])',
            [uniqueSlugs]
          )
        : await client.query<{ id: string; slug: string }>(
            'SELECT id, slug FROM roles WHERE id = $1',
            [input.roleId]
          )
      if (uniqueSlugs.length > 0 ? rolesRes.rows.length !== uniqueSlugs.length : rolesRes.rows.length === 0) {
        throw badRequest('One or more specified roles do not exist.', 'INVALID_ROLE')
      }

      if (rolesRes.rows.some((r) => r.slug === 'super_admin') && !isSuperAdmin(req)) {
        throw forbidden('Only a Super Admin can assign the super_admin role.', 'PRIVILEGE_ESCALATION_BLOCKED')
      }

      const userRes = await client.query(
        `
        INSERT INTO admin_users (full_name, email, password_hash, job_title, is_active)
        VALUES ($1, $2, $3, $4, TRUE)
        RETURNING id, full_name AS "fullName", email, job_title AS "jobTitle", is_active AS "isActive", created_at AS "createdAt"
        `,
        [input.fullName, input.email.toLowerCase(), passwordHash, input.jobTitle]
      )
      const user = userRes.rows[0]

      for (const role of rolesRes.rows) {
        await client.query(
          'INSERT INTO admin_user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [user.id, role.id]
        )
      }

      return { ...user, roles: rolesRes.rows.map((r) => r.slug) }
    })

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'users.create',
      resourceType: 'admin_user',
      resourceId: String(created.id),
      details: { email: created.email, roles: created.roles },
      ipAddress: req.ip || ''
    })

    res.status(201).json({ user: created })
  } catch (err) {
    next(err)
  }
})

const handleUpdateUser: import('express').RequestHandler = async (req, res, next) => {
  try {
    const input = UpdateUserSchema.parse(req.body)
    const userId = req.params.id

    if (input.isActive === false && userId === req.admin!.id) {
      throw badRequest('You cannot deactivate your own account.', 'SELF_DEACTIVATE')
    }

    const updated = await withTransaction(async (client) => {
      const exists = await client.query('SELECT id FROM admin_users WHERE id = $1', [userId])
      if (exists.rows.length === 0) throw notFound('Admin user not found.')

      const targetRolesRes = await client.query<{ slug: string }>(
        'SELECT r.slug FROM admin_user_roles aur JOIN roles r ON r.id = aur.role_id WHERE aur.user_id = $1',
        [userId]
      )
      if (targetRolesRes.rows.some((r) => r.slug === 'super_admin') && !isSuperAdmin(req)) {
        throw forbidden('Only a Super Admin can modify a super_admin account.', 'PRIVILEGE_ESCALATION_BLOCKED')
      }

      const sets: string[] = []
      const values: unknown[] = []
      if (input.fullName !== undefined) {
        values.push(input.fullName)
        sets.push(`full_name = $${values.length}`)
      }
      if (input.email !== undefined) {
        values.push(input.email.toLowerCase())
        sets.push(`email = $${values.length}`)
      }
      if (input.jobTitle !== undefined) {
        values.push(input.jobTitle)
        sets.push(`job_title = $${values.length}`)
      }
      if (input.isActive !== undefined) {
        values.push(input.isActive)
        sets.push(`is_active = $${values.length}`)
      }

      if (sets.length > 0) {
        values.push(userId)
        await client.query(`UPDATE admin_users SET ${sets.join(', ')} WHERE id = $${values.length}`, values)
      }

      if (input.isActive === false) {
        await client.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId])
      }

      if (input.roleSlugs || input.roleId) {
        const uniqueSlugs = input.roleSlugs ? Array.from(new Set(input.roleSlugs)) : []
        const rolesRes = uniqueSlugs.length > 0
          ? await client.query<{ id: string; slug: string }>(
              'SELECT id, slug FROM roles WHERE slug = ANY($1::text[])',
              [uniqueSlugs]
            )
          : await client.query<{ id: string; slug: string }>(
              'SELECT id, slug FROM roles WHERE id = $1',
              [input.roleId]
            )
        if (uniqueSlugs.length > 0 ? rolesRes.rows.length !== uniqueSlugs.length : rolesRes.rows.length === 0) {
          throw badRequest('One or more specified roles do not exist.', 'INVALID_ROLE')
        }
        if (rolesRes.rows.some((r) => r.slug === 'super_admin') && !isSuperAdmin(req)) {
          throw forbidden('Only a Super Admin can assign the super_admin role.', 'PRIVILEGE_ESCALATION_BLOCKED')
        }
        await client.query('DELETE FROM admin_user_roles WHERE user_id = $1', [userId])
        for (const role of rolesRes.rows) {
          await client.query('INSERT INTO admin_user_roles (user_id, role_id) VALUES ($1, $2)', [userId, role.id])
        }
      }

      const rowRes = await client.query(
        `
        SELECT
          u.id, u.full_name AS "fullName", u.email, u.job_title AS "jobTitle", u.is_active AS "isActive",
          COALESCE(ARRAY_AGG(r.slug ORDER BY r.slug) FILTER (WHERE r.slug IS NOT NULL), ARRAY[]::text[]) AS roles,
          (ARRAY_AGG(r.id ORDER BY r.slug) FILTER (WHERE r.id IS NOT NULL))[1] AS "roleId",
          (ARRAY_AGG(r.slug ORDER BY r.slug) FILTER (WHERE r.slug IS NOT NULL))[1] AS "roleSlug",
          COALESCE((ARRAY_AGG(r.name ORDER BY r.slug) FILTER (WHERE r.name IS NOT NULL))[1], '') AS "roleName"
        FROM admin_users u
        LEFT JOIN admin_user_roles aur ON aur.user_id = u.id
        LEFT JOIN roles r ON r.id = aur.role_id
        WHERE u.id = $1
        GROUP BY u.id
        `,
        [userId]
      )
      return rowRes.rows[0]
    })

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'users.update',
      resourceType: 'admin_user',
      resourceId: userId,
      details: input,
      ipAddress: req.ip || ''
    })

    res.json({ user: updated })
  } catch (err) {
    next(err)
  }
}

usersRouter.patch('/:id', requireAuth, requireCsrf, requirePermission('users.write'), handleUpdateUser)
usersRouter.put('/:id', requireAuth, requireCsrf, requirePermission('users.write'), handleUpdateUser)

// POST /api/admin/users/:id/reset-password
usersRouter.post(
  '/:id/reset-password',
  requireAuth,
  requireCsrf,
  requirePermission('users.write'),
  async (req, res, next) => {
    try {
      const { newPassword } = z.object({ newPassword: z.string().min(12) }).parse(req.body)
      const passwordHash = await hashPassword(newPassword)
      const updated = await withTransaction(async (client) => {
        const targetRolesRes = await client.query<{ slug: string }>(
          'SELECT r.slug FROM admin_user_roles aur JOIN roles r ON r.id = aur.role_id WHERE aur.user_id = $1',
          [req.params.id]
        )
        if (targetRolesRes.rows.some((r) => r.slug === 'super_admin') && !isSuperAdmin(req)) {
          throw forbidden('Only a Super Admin can reset a super_admin password.', 'PRIVILEGE_ESCALATION_BLOCKED')
        }
        const resUpdate = await client.query('UPDATE admin_users SET password_hash = $1 WHERE id = $2 RETURNING id', [
          passwordHash,
          req.params.id
        ])
        if (resUpdate.rows.length === 0) throw notFound('Admin user not found.')
        await client.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
          req.params.id
        ])
        return true
      })
      await recordAuditLog({
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        action: 'users.reset_password',
        resourceType: 'admin_user',
        resourceId: req.params.id,
        ipAddress: req.ip || ''
      })
      res.json({ ok: updated })
    } catch (err) {
      next(err)
    }
  }
)

// POST /api/admin/users/:id/revoke-sessions
usersRouter.post(
  '/:id/revoke-sessions',
  requireAuth,
  requireCsrf,
  requirePermission('users.write'),
  async (req, res, next) => {
    try {
      const targetRolesRes = await query<{ slug: string }>(
        'SELECT r.slug FROM admin_user_roles aur JOIN roles r ON r.id = aur.role_id WHERE aur.user_id = $1',
        [req.params.id]
      )
      if (targetRolesRes.rows.some((r) => r.slug === 'super_admin') && !isSuperAdmin(req)) {
        throw forbidden('Only a Super Admin can revoke super_admin sessions.', 'PRIVILEGE_ESCALATION_BLOCKED')
      }
      const revoked = await query(
        'UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL RETURNING id',
        [req.params.id]
      )
      await recordAuditLog({
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        action: 'users.revoke_sessions',
        resourceType: 'admin_user',
        resourceId: req.params.id,
        details: { revokedCount: revoked.rows.length },
        ipAddress: req.ip || ''
      })
      res.json({ revokedCount: revoked.rows.length })
    } catch (err) {
      next(err)
    }
  }
)
