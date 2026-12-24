import { Router } from 'express'
import { z } from 'zod'
import { query } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { publicWriteRateLimiter } from '../../middleware/rate-limit.middleware.js'
import { notFound } from '../../utils/errors.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const publicEnquiriesRouter = Router()
export const adminEnquiriesRouter = Router()

export const SubmitEnquirySchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(160),
  companyName: z.string().trim().max(200).optional().default(''),
  email: z.string().trim().email('Please provide a valid email address.').max(255),
  phone: z.string().trim().max(40).optional().default(''),
  hiringModel: z.string().trim().max(120).optional().default(''),
  requiredSkills: z.string().trim().max(2000).optional().default(''),
  positions: z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => (v === undefined ? '' : String(v).trim().slice(0, 40))),
  details: z.string().trim().max(4000).optional().default(''),
  source: z.string().trim().max(80).optional().default('shortlist_form')
})

const UpdateEnquirySchema = z.object({
  status: z
    .string()
    .trim()
    .transform((v) => {
      const low = v.toLowerCase()
      if (low === 'in progress' || low === 'reviewing') return 'reviewing'
      if (low === 'contacted') return 'contacted'
      if (low === 'completed' || low === 'closed') return 'closed'
      if (low === 'new') return 'new'
      return v
    })
    .pipe(z.enum(['new', 'reviewing', 'contacted', 'closed']))
    .optional()
})

function formatEnquiryStatusLabel(status: string): string {
  switch ((status || '').toLowerCase()) {
    case 'new':
      return 'New'
    case 'reviewing':
      return 'In Progress'
    case 'contacted':
      return 'Contacted'
    case 'closed':
      return 'Closed'
    default:
      return status
  }
}

// POST /api/public/enquiries
publicEnquiriesRouter.post('/', publicWriteRateLimiter, async (req, res, next) => {
  try {
    const input = SubmitEnquirySchema.parse(req.body)

    const result = await query<{ id: string; status: string; created_at: Date }>(
      `
      INSERT INTO enquiries (
        full_name, company_name, email, phone, hiring_model,
        required_skills, positions, details, source, status, submitted_ip
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'new', $10)
      RETURNING id, status, created_at
      `,
      [
        input.fullName,
        input.companyName,
        input.email.toLowerCase(),
        input.phone,
        input.hiringModel,
        input.requiredSkills,
        input.positions,
        input.details,
        input.source || 'shortlist_form',
        (req.ip || '').slice(0, 64)
      ]
    )

    const created = result.rows[0]
    res.status(201).json({
      enquiryId: created.id,
      status: created.status,
      submittedAt: created.created_at,
      message: 'Enquiry received successfully.'
    })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/enquiries/export (authenticated CSV export)
adminEnquiriesRouter.get('/export', requireAuth, requirePermission('dashboard.read'), async (req, res, next) => {
  try {
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : ''
    const mappedStatus =
      statusParam === 'in progress' ? 'reviewing' : statusParam === 'completed' ? 'closed' : statusParam
    const values: unknown[] = []
    const where =
      mappedStatus && ['new', 'reviewing', 'contacted', 'closed'].includes(mappedStatus)
        ? (values.push(mappedStatus), `WHERE status = $1`)
        : ''

    const result = await query(
      `SELECT id, full_name, company_name, email, phone, hiring_model, required_skills, positions, details, source, status, created_at
       FROM enquiries ${where} ORDER BY created_at DESC LIMIT 1000`,
      values
    )
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [
      'Reference,Full Name,Company,Email,Phone,Hiring Model,Required Skills,Positions,Status,Source,Submitted At',
      ...result.rows.map((r) =>
        [
          String(r.id).slice(0, 8).toUpperCase(),
          r.full_name,
          r.company_name,
          r.email,
          r.phone,
          r.hiring_model,
          r.required_skills,
          r.positions,
          formatEnquiryStatusLabel(String(r.status)),
          r.source,
          r.created_at
        ]
          .map(esc)
          .join(',')
      )
    ]
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="smrikaam-enquiries-export.csv"')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.send(lines.join('\n'))
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/enquiries
adminEnquiriesRouter.get('/', requireAuth, requirePermission('dashboard.read'), async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : ''
    const mappedStatus =
      statusParam === 'in progress' ? 'reviewing' : statusParam === 'completed' ? 'closed' : statusParam

    const conditions: string[] = []
    const values: unknown[] = []
    if (q) {
      values.push(`%${q}%`)
      conditions.push(
        `(full_name ILIKE $${values.length} OR company_name ILIKE $${values.length} OR email ILIKE $${values.length} OR required_skills ILIKE $${values.length} OR id::text ILIKE $${values.length})`
      )
    }
    if (mappedStatus && ['new', 'reviewing', 'contacted', 'closed'].includes(mappedStatus)) {
      values.push(mappedStatus)
      conditions.push(`status = $${values.length}`)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const page = Math.max(1, Number(req.query.page || 1))
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize || 200)))
    const offset = (page - 1) * pageSize

    const [result, countRes, adminsRes] = await Promise.all([
      query(
        `
        SELECT
          id,
          UPPER(SUBSTRING(id::text FROM 1 FOR 8)) AS "referenceId",
          full_name AS "fullName",
          company_name AS "companyName",
          email,
          phone,
          hiring_model AS "hiringModel",
          required_skills AS "requiredSkills",
          positions,
          details,
          source,
          status,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM enquiries
        ${where}
        ORDER BY created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}
        `,
        [...values, pageSize, offset]
      ),
      query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM enquiries ${where}`, values),
      query('SELECT id, full_name AS "fullName", email FROM admin_users WHERE is_active = TRUE ORDER BY full_name ASC')
    ])

    const enquiries = result.rows.map((r) => ({
      ...r,
      status: formatEnquiryStatusLabel(String(r.status)),
      assignedTo: null,
      assignedToName: null,
      notesHistory: []
    }))

    res.json({ enquiries, admins: adminsRes.rows, total: Number(countRes.rows[0]?.total || enquiries.length), page, pageSize })
  } catch (err) {
    next(err)
  }
})

// PUT /api/admin/enquiries/:id
adminEnquiriesRouter.put('/:id', requireAuth, requireCsrf, requirePermission('dashboard.read'), async (req, res, next) => {
  try {
    const input = UpdateEnquirySchema.parse(req.body)
    if (!input.status) {
      const existing = await query('SELECT id, status FROM enquiries WHERE id = $1', [req.params.id])
      if (existing.rows.length === 0) throw notFound('Enquiry not found.')
      res.json({ enquiry: { ...existing.rows[0], status: formatEnquiryStatusLabel(String(existing.rows[0].status)) } })
      return
    }

    const result = await query(
      `UPDATE enquiries SET status = $1 WHERE id = $2 RETURNING id, status, updated_at AS "updatedAt"`,
      [input.status, req.params.id]
    )
    if (result.rows.length === 0) throw notFound('Enquiry not found.')

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'enquiries.update',
      resourceType: 'enquiry',
      resourceId: req.params.id,
      details: { status: input.status },
      ipAddress: req.ip || ''
    })

    res.json({
      enquiry: { ...result.rows[0], status: formatEnquiryStatusLabel(String(result.rows[0].status)) }
    })
  } catch (err) {
    next(err)
  }
})
