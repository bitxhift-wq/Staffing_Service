import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { logActivity, requirePermission } from '../auth.ts'
import { getClientIp, readJsonBody, sendError, sendJson, setSecurityHeaders } from '../http.ts'

const ENQUIRY_STATUSES = new Set(['New', 'In Progress', 'Contacted', 'Completed', 'Closed'])

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '')
  // Prevent CSV formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

export async function handleAdminEnquiryRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)

  // GET /api/admin/enquiries/export
  if (pathname === '/api/admin/enquiries/export' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'enquiries.export', false)
    if (!admin) return true

    const status = (url.searchParams.get('status') || '').trim()
    const rows = status && ENQUIRY_STATUSES.has(status)
      ? (db
          .prepare(`
            SELECT e.*, u.full_name AS assigned_to_name
            FROM contact_enquiries e
            LEFT JOIN admin_users u ON u.id = e.assigned_to
            WHERE e.status = ?
            ORDER BY e.id DESC
          `)
          .all(status) as Array<Record<string, unknown>>)
      : (db
          .prepare(`
            SELECT e.*, u.full_name AS assigned_to_name
            FROM contact_enquiries e
            LEFT JOIN admin_users u ON u.id = e.assigned_to
            ORDER BY e.id DESC
          `)
          .all() as Array<Record<string, unknown>>)

    const headers = [
      'Reference ID',
      'Status',
      'Full Name',
      'Company',
      'Email',
      'Phone',
      'Hiring Model',
      'Required Skills',
      'Positions',
      'Details',
      'Assigned To',
      'Internal Notes',
      'Created At'
    ]
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.reference_id,
          r.status,
          r.full_name,
          r.company_name,
          r.email,
          r.phone,
          r.hiring_model,
          r.required_skills,
          r.positions,
          r.details,
          r.assigned_to_name || '',
          r.internal_notes,
          r.created_at
        ]
          .map(escapeCsvCell)
          .join(',')
      )
    ]

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'enquiries.exported_csv',
      resourceType: 'contact_enquiry',
      details: { rowCount: rows.length, statusFilter: status || 'all' },
      ipAddress: ip
    })

    setSecurityHeaders(res)
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="smrikaam-enquiries-export.csv"')
    res.end(csvLines.join('\r\n'))
    return true
  }

  // GET /api/admin/enquiries
  if (pathname === '/api/admin/enquiries' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'enquiries.read', false)
    if (!admin) return true

    const search = (url.searchParams.get('q') || '').trim().toLowerCase()
    const status = (url.searchParams.get('status') || '').trim()
    const assignedTo = (url.searchParams.get('assignedTo') || '').trim()

    const where: string[] = []
    const params: Array<string | number> = []

    if (search) {
      where.push(
        '(LOWER(e.full_name) LIKE ? OR LOWER(e.company_name) LIKE ? OR LOWER(e.email) LIKE ? OR LOWER(e.reference_id) LIKE ? OR LOWER(e.required_skills) LIKE ?)'
      )
      const like = `%${search}%`
      params.push(like, like, like, like, like)
    }
    if (status && ENQUIRY_STATUSES.has(status)) {
      where.push('e.status = ?')
      params.push(status)
    }
    if (assignedTo === 'unassigned') {
      where.push('e.assigned_to IS NULL')
    } else if (assignedTo && /^\d+$/.test(assignedTo)) {
      where.push('e.assigned_to = ?')
      params.push(Number(assignedTo))
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const rows = db
      .prepare(`
        SELECT e.*, u.full_name AS assigned_to_name
        FROM contact_enquiries e
        LEFT JOIN admin_users u ON u.id = e.assigned_to
        ${whereSql}
        ORDER BY e.id DESC
      `)
      .all(...params) as Array<Record<string, unknown>>

    const assignableAdmins = db
      .prepare('SELECT id, full_name, email FROM admin_users WHERE is_active = 1 ORDER BY full_name ASC')
      .all() as Array<{ id: number; full_name: string; email: string }>

    sendJson(res, 200, {
      enquiries: rows.map(mapEnquiryRow),
      admins: assignableAdmins.map((a) => ({ id: a.id, fullName: a.full_name, email: a.email }))
    })
    return true
  }

  // GET / PUT / DELETE /api/admin/enquiries/:id
  const enqIdMatch = /^\/api\/admin\/enquiries\/(\d+)$/.exec(pathname)
  if (enqIdMatch && method === 'GET') {
    const admin = requirePermission(db, req, res, 'enquiries.read', false)
    if (!admin) return true
    const row = db
      .prepare(`
        SELECT e.*, u.full_name AS assigned_to_name
        FROM contact_enquiries e
        LEFT JOIN admin_users u ON u.id = e.assigned_to
        WHERE e.id = ?
      `)
      .get(Number(enqIdMatch[1])) as Record<string, unknown> | undefined
    if (!row) {
      sendError(res, 404, 'Enquiry not found.')
      return true
    }
    sendJson(res, 200, { enquiry: mapEnquiryRow(row) })
    return true
  }

  if (enqIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'enquiries.write')
    if (!admin) return true
    const id = Number(enqIdMatch[1])
    const existing = db.prepare('SELECT * FROM contact_enquiries WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Enquiry not found.')
      return true
    }

    const body = await readJsonBody<{
      status?: string
      assignedTo?: number | null
      internalNotes?: string
      appendNote?: string
    }>(req)

    const nextStatus = body.status !== undefined ? String(body.status) : String(existing.status)
    if (!ENQUIRY_STATUSES.has(nextStatus)) {
      sendError(res, 400, 'Invalid enquiry status.')
      return true
    }

    let nextAssigned: number | null = existing.assigned_to ? Number(existing.assigned_to) : null
    if (body.assignedTo !== undefined) {
      if (body.assignedTo === null || body.assignedTo === 0) {
        nextAssigned = null
      } else {
        const targetAdmin = db.prepare('SELECT id FROM admin_users WHERE id = ?').get(Number(body.assignedTo))
        if (!targetAdmin) {
          sendError(res, 400, 'Assigned administrator not found.')
          return true
        }
        nextAssigned = Number(body.assignedTo)
      }
    }

    let notesHistory = safeJsonParse<Array<{ author: string; text: string; createdAt: string }>>(
      String(existing.notes_history_json || '[]'),
      []
    )
    let internalNotes = body.internalNotes !== undefined ? String(body.internalNotes) : String(existing.internal_notes)
    if (body.appendNote && body.appendNote.trim()) {
      const noteText = body.appendNote.trim().slice(0, 2000)
      notesHistory = [
        { author: admin.fullName, text: noteText, createdAt: new Date().toISOString() },
        ...notesHistory
      ]
      internalNotes = noteText
    }

    db.prepare(`
      UPDATE contact_enquiries
      SET status = ?, assigned_to = ?, internal_notes = ?, notes_history_json = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, nextAssigned, internalNotes, JSON.stringify(notesHistory), id)

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'enquiry.updated',
      resourceType: 'contact_enquiry',
      resourceId: String(existing.reference_id),
      details: { status: nextStatus, assignedTo: nextAssigned },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  if (enqIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'enquiries.write')
    if (!admin) return true
    const id = Number(enqIdMatch[1])
    db.prepare('DELETE FROM contact_enquiries WHERE id = ?').run(id)
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'enquiry.deleted',
      resourceType: 'contact_enquiry',
      resourceId: id,
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  return false
}

function mapEnquiryRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    referenceId: String(row.reference_id),
    source: String(row.source),
    fullName: String(row.full_name),
    companyName: String(row.company_name || ''),
    email: String(row.email),
    phone: String(row.phone || ''),
    hiringModel: String(row.hiring_model || ''),
    requiredSkills: String(row.required_skills || ''),
    positions: String(row.positions || ''),
    details: String(row.details || ''),
    status: String(row.status),
    assignedTo: row.assigned_to ? Number(row.assigned_to) : null,
    assignedToName: row.assigned_to_name ? String(row.assigned_to_name) : null,
    internalNotes: String(row.internal_notes || ''),
    notesHistory: safeJsonParse<Array<{ author: string; text: string; createdAt: string }>>(
      String(row.notes_history_json || '[]'),
      []
    ),
    crmSyncStatus: String(row.crm_sync_status || 'local'),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}
