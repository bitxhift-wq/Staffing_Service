import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { closePool, withTransaction } from '../src/config/database.js'
import { logger } from '../src/utils/logger.js'
import { SYSTEM_PERMISSIONS, SYSTEM_ROLES } from './seeds/roles_and_permissions.js'

export async function seedRolesAndPermissions(): Promise<void> {
  await withTransaction(async (client) => {
    const permissionIds = new Map<string, string>()

    for (const perm of SYSTEM_PERMISSIONS) {
      const res = await client.query<{ id: string }>(
        `
        INSERT INTO permissions (code, label, category, description)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (code) DO UPDATE
          SET label = EXCLUDED.label,
              category = EXCLUDED.category,
              description = EXCLUDED.description
        RETURNING id
        `,
        [perm.code, perm.label, perm.category, perm.description]
      )
      permissionIds.set(perm.code, res.rows[0].id)
    }

    for (const role of SYSTEM_ROLES) {
      const roleRes = await client.query<{ id: string }>(
        `
        INSERT INTO roles (slug, name, description, is_system)
        VALUES ($1, $2, $3, TRUE)
        ON CONFLICT (slug) DO UPDATE
          SET name = EXCLUDED.name,
              description = EXCLUDED.description,
              is_system = TRUE
        RETURNING id
        `,
        [role.slug, role.name, role.description]
      )
      const roleId = roleRes.rows[0].id

      for (const permCode of role.permissions) {
        const permId = permissionIds.get(permCode)
        if (!permId) continue
        await client.query(
          `
          INSERT INTO role_permissions (role_id, permission_id)
          VALUES ($1, $2)
          ON CONFLICT (role_id, permission_id) DO NOTHING
          `,
          [roleId, permId]
        )
      }
    }
  })

  logger.info('Seeded system roles and permissions', {
    roles: SYSTEM_ROLES.length,
    permissions: SYSTEM_PERMISSIONS.length
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seedRolesAndPermissions()
    .catch((err) => {
      logger.error('Seed failed', { error: (err as Error).message })
      process.exitCode = 1
    })
    .finally(async () => {
      await closePool()
    })
}
