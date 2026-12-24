import { Router } from 'express'
import { z } from 'zod'
import { query } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { publicWriteRateLimiter } from '../../middleware/rate-limit.middleware.js'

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

// GET /api/admin/enquiries
adminEnquiriesRouter.get('/', requireAuth, requirePermission('dashboard.read'), async (_req, res, next) => {
  try {
    const result = await query(
      `
      SELECT
        id,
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
      ORDER BY created_at DESC
      LIMIT 200
      `
    )
    res.json({ enquiries: result.rows })
  } catch (err) {
    next(err)
  }
})
