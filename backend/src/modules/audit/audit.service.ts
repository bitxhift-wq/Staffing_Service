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
}) {
  const conditions: string[] = []
  const values: unknown[] = []

  if (params.action) {
    values.push(params.action)
    conditions.push(`action = $${values.length}`)
  }
  if (params.resourceType) {
    values.push(params.resourceType)
    conditions.push(`resource_type = $${values.length}`)
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const offset = (params.page - 1) * params.pageSize

  const countRes = await query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM audit_logs ${where}`, values)
  const total = Number(countRes.rows[0]?.total || 0)

  const rowsRes = await query(
    `
    SELECT id, actor_id, actor_email, action, resource_type, resource_id, details, ip_address, created_at
    FROM audit_logs
    ${where}
    ORDER BY created_at DESC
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
