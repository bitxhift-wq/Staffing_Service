import { Router } from 'express'
import { z } from 'zod'
import { query, withTransaction } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { badRequest, notFound } from '../../utils/errors.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const rolesRouter = Router()

const UpdateRolePermissionsSchema = z.object({
  permissionCodes: z.array(z.string().trim().min(1)).optional(),
  permissions: z.array(z.string().trim().min(1)).optional()
}).transform((d) => ({
  permissionCodes: Array.from(new Set(d.permissionCodes ?? d.permissions ?? []))
}))

rolesRouter.get('/', requireAuth, requirePermission('roles.read'), async (_req, res, next) => {
  try {
    const rolesRes = await query(
      `
      SELECT
        r.id, r.slug, r.name, r.description, r.is_system AS "isSystem",
        (SELECT COUNT(*)::int FROM admin_user_roles aur WHERE aur.role_id = r.id) AS "userCount",
        COALESCE(ARRAY_AGG(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), ARRAY[]::text[]) AS permissions
      FROM roles r
      LEFT JOIN role_permissions rp ON rp.role_id = r.id
      LEFT JOIN permissions p ON p.id = rp.permission_id
      GROUP BY r.id
      ORDER BY r.slug ASC
      `
    )
    const permsRes = await query(
      'SELECT id, code, label, category, description FROM permissions ORDER BY category ASC, code ASC'
    )
    res.json({ roles: rolesRes.rows, permissions: permsRes.rows })
  } catch (err) {
    next(err)
  }
})

rolesRouter.put(
  '/:id/permissions',
  requireAuth,
  requireCsrf,
  requirePermission('roles.write'),
  async (req, res, next) => {
    try {
      const { permissionCodes } = UpdateRolePermissionsSchema.parse(req.body)
      const roleId = req.params.id

      await withTransaction(async (client) => {
        const roleRes = await client.query<{ id: string; slug: string }>('SELECT id, slug FROM roles WHERE id = $1', [
          roleId
        ])
        if (roleRes.rows.length === 0) throw notFound('Role not found.')
        if (roleRes.rows[0].slug === 'super_admin') {
          throw badRequest('Cannot modify permissions of the super_admin role.', 'ROLE_PROTECTED')
        }

        const permsRes = await client.query<{ id: string; code: string }>(
          'SELECT id, code FROM permissions WHERE code = ANY($1::text[])',
          [permissionCodes]
        )
        if (permsRes.rows.length !== new Set(permissionCodes).size) {
          throw badRequest('One or more permission codes are invalid.', 'INVALID_PERMISSION')
        }

        await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId])
        for (const perm of permsRes.rows) {
          await client.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)', [
            roleId,
            perm.id
          ])
        }
      })

      await recordAuditLog({
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        action: 'roles.update_permissions',
        resourceType: 'role',
        resourceId: roleId,
        details: { permissionCodes },
        ipAddress: req.ip || ''
      })

      res.json({ ok: true })
    } catch (err) {
      next(err)
    }
  }
)
