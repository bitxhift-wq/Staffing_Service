import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { env } from '../src/config/env.js'
import { closePool, withTransaction } from '../src/config/database.js'
import { hashPassword } from '../src/utils/crypto.js'
import { logger } from '../src/utils/logger.js'
import { seedRolesAndPermissions } from './seed.js'

/**
 * One-time secure Super Admin bootstrap script.
 * Reads credentials strictly from environment variables (never hardcoded).
 *
 * Usage:
 *   BOOTSTRAP_ADMIN_NAME="Full Name" BOOTSTRAP_ADMIN_EMAIL="admin@domain.com" BOOTSTRAP_ADMIN_PASSWORD="<strong-password>" npm run bootstrap:admin
 */
export async function bootstrapSuperAdmin(input?: {
  fullName?: string
  email?: string
  password?: string
}): Promise<{ created: boolean; email: string }> {
  const fullName = (input?.fullName ?? env.BOOTSTRAP_ADMIN_NAME).trim()
  const email = (input?.email ?? env.BOOTSTRAP_ADMIN_EMAIL).trim().toLowerCase()
  const password = input?.password ?? env.BOOTSTRAP_ADMIN_PASSWORD

  if (!fullName || !email || !password) {
    throw new Error(
      'Missing bootstrap credentials. Provide BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, and BOOTSTRAP_ADMIN_PASSWORD.'
    )
  }
  if (password.length < 12) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters long.')
  }

  await seedRolesAndPermissions()
  const passwordHash = await hashPassword(password)

  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM admin_users WHERE LOWER(email) = LOWER($1)',
      [email]
    )
    if (existing.rows.length > 0) {
      logger.info('Bootstrap skipped: admin user already exists', { email })
      return { created: false, email }
    }

    const roleRes = await client.query<{ id: string }>(
      "SELECT id FROM roles WHERE slug = 'super_admin' LIMIT 1"
    )
    if (roleRes.rows.length === 0) {
      throw new Error('System role "super_admin" not found. Run seed first.')
    }

    const userRes = await client.query<{ id: string }>(
      `
      INSERT INTO admin_users (full_name, email, password_hash, job_title, is_active)
      VALUES ($1, $2, $3, 'System Administrator', TRUE)
      RETURNING id
      `,
      [fullName, email, passwordHash]
    )
    const userId = userRes.rows[0].id

    await client.query(
      `
      INSERT INTO admin_user_roles (user_id, role_id)
      VALUES ($1, $2)
      ON CONFLICT DO NOTHING
      `,
      [userId, roleRes.rows[0].id]
    )

    await client.query(
      `
      INSERT INTO audit_logs (actor_id, actor_email, action, resource_type, resource_id, details)
      VALUES ($1, $2, 'admin.bootstrap', 'admin_user', $3, '{"source":"bootstrap-admin"}'::jsonb)
      `,
      [userId, email, userId]
    )

    logger.info('Created initial super_admin account', { email })
    return { created: true, email }
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  bootstrapSuperAdmin()
    .catch((err) => {
      logger.error('Bootstrap failed', { error: (err as Error).message })
      process.exitCode = 1
    })
    .finally(async () => {
      await closePool()
    })
}
