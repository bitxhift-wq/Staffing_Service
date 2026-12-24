import { query } from '../../config/database.js'
import { logger } from '../../utils/logger.js'

export interface AuditEntryInput {
  actorId?: string | null
  actorEmail?: string
  action: string
  resourceType: string
  resourceId?: string
  details?: Record<string, unknown>
  ipAddress?: string
}

export async function recordAuditLog(input: AuditEntryInput): Promise<void> {
  try {
    await query(
      `
      INSERT INTO audit_logs (actor_id, actor_email, action, resource_type, resource_id, details, ip_address)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
      `,
      [
        input.actorId ?? null,
        input.actorEmail || '',
        input.action,
        input.resourceType,
        input.resourceId || '',
        JSON.stringify(input.details || {}),
        (input.ipAddress || '').slice(0, 64)
      ]
    )
  } catch (err) {
    logger.warn('Failed to write audit log', { action: input.action, error: (err as Error).message })
  }
}

export async function listAuditLogs(params: {
  page: number
  pageSize: number
  action?: string
  resourceType?: string
  q?: string
}) {
  const conditions: string[] = []
  const values: unknown[] = []

  if (params.action) {
    values.push(params.action)
    conditions.push(`a.action = $${values.length}`)
  }
  if (params.resourceType) {
    values.push(params.resourceType)
    conditions.push(`a.resource_type = $${values.length}`)
  }
  if (params.q) {
    values.push(`%${params.q}%`)
    conditions.push(`(a.actor_email ILIKE $${values.length} OR a.action ILIKE $${values.length} OR a.resource_type ILIKE $${values.length})`)
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const offset = (params.page - 1) * params.pageSize

  const countRes = await query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM audit_logs a ${where}`, values)
  const total = Number(countRes.rows[0]?.total || 0)

  const rowsRes = await query(
    `
    SELECT
      a.id,
      a.actor_id,
      a.actor_id AS "actorId",
      COALESCE(u.full_name, a.actor_email, 'System') AS "actorName",
      a.actor_email,
      a.actor_email AS "actorEmail",
      a.action,
      a.resource_type,
      a.resource_type AS "resourceType",
      a.resource_id,
      a.resource_id AS "resourceId",
      a.details,
      a.ip_address,
      a.ip_address AS "ipAddress",
      a.created_at,
      a.created_at AS "createdAt"
    FROM audit_logs a
    LEFT JOIN admin_users u ON u.id = a.actor_id
    ${where}
    ORDER BY a.created_at DESC
    LIMIT $${values.length + 1} OFFSET $${values.length + 2}
    `,
    [...values, params.pageSize, offset]
  )

  return {
    items: rowsRes.rows,
    logs: rowsRes.rows,
    total,
    page: params.page,
    pageSize: params.pageSize
  }
}
