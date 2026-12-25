import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { setPoolForTests } from '../src/config/database.js'
import { hashToken } from '../src/utils/crypto.js'
import { CreateJobSchema, UpdateJobSchema } from '../src/modules/jobs/jobs.schema.js'

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SESSION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const JOB_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const APP_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const ENQ_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const RAW_TOKEN = 'test-session-token-1234567890'
const CSRF_TOKEN = 'test-csrf-token-1234567890'

interface RecordedQuery {
  text: string
  params: unknown[]
}

function createAdminMockPool() {
  const queries: RecordedQuery[] = []
  const savedJobs = new Map<string, Record<string, unknown>>()

  const runQuery = async (text: string, params: unknown[] = []) => {
    queries.push({ text, params })

    // Session & RBAC lookup for authenticated admin requests
    if (/FROM sessions s\s+JOIN admin_users u/i.test(text) && params[0] === hashToken(RAW_TOKEN)) {
      return {
        rows: [
          {
            session_id: SESSION_ID,
            csrf_token: CSRF_TOKEN,
            expires_at: new Date(Date.now() + 3600_000),
            revoked_at: null,
            user_id: ADMIN_ID,
            full_name: 'Audit Test Admin',
            email: 'audit-admin@example.com',
            job_title: 'Super Admin',
            is_active: true
          }
        ]
      }
    }
    if (/FROM admin_user_roles aur\s+JOIN roles r/i.test(text)) {
      return { rows: [{ slug: 'super_admin' }] }
    }
    if (/FROM admin_user_roles aur\s+JOIN role_permissions/i.test(text)) {
      return {
        rows: [
          { code: 'dashboard.read' },
          { code: 'jobs.read' },
          { code: 'jobs.write' },
          { code: 'jobs.publish' },
          { code: 'jobs.delete' },
          { code: 'applications.read' },
          { code: 'applications.write' }
        ]
      }
    }
    if (/UPDATE sessions SET last_seen_at/i.test(text) || /INSERT INTO audit_logs/i.test(text)) {
      return { rows: [] }
    }

    // Jobs queries
    if (/SELECT id FROM jobs WHERE slug =/i.test(text)) {
      return { rows: [] }
    }
    if (/INSERT INTO jobs/i.test(text)) {
      const row = {
        id: JOB_ID,
        jobRefId: params[1],
        title: params[2],
        slug: params[3],
        department: params[4],
        industry: params[5],
        location: params[6],
        country: params[7],
        employmentType: params[8],
        workMode: params[9],
        shift: params[10],
        experience: params[11],
        experienceMin: params[12],
        experienceMax: params[13],
        salaryMin: params[14],
        salaryMax: params[15],
        salaryCurrency: params[16],
        description: params[17],
        summary: params[18],
        responsibilities: JSON.parse(String(params[20] || '[]')),
        requirements: JSON.parse(String(params[21] || '[]')),
        skills: JSON.parse(String(params[21] || '[]')),
        qualifications: params[22],
        openingsCount: params[24],
        applicationDeadline: params[25],
        deadline: params[25],
        status: params[31]
      }
      savedJobs.set(JOB_ID, row)
      return { rows: [{ id: JOB_ID, slug: row.slug, status: row.status, jobRefId: row.jobRefId }] }
    }
    if (/FROM jobs j\s+LEFT JOIN job_categories c/i.test(text) && /WHERE j\.id = \$1/i.test(text)) {
      const found = savedJobs.get(String(params[0]))
      return { rows: found ? [found] : [] }
    }
    if (/SELECT id, status.*FROM jobs WHERE id = \$1/i.test(text)) {
      const found = savedJobs.get(String(params[0]))
      return {
        rows: found
          ? [
              {
                id: JOB_ID,
                status: found.status,
                experienceMin: found.experienceMin ?? 0,
                experienceMax: found.experienceMax ?? 0
              }
            ]
          : []
      }
    }
    if (/FROM jobs j\s+LEFT JOIN job_categories c/i.test(text)) {
      return { rows: Array.from(savedJobs.values()) }
    }
    if (/UPDATE jobs SET/i.test(text)) {
      return { rows: [{ id: JOB_ID }] }
    }
    if (/FROM admin_users WHERE is_active = TRUE/i.test(text)) {
      return { rows: [{ id: ADMIN_ID, fullName: 'Audit Test Admin', email: 'audit-admin@example.com' }] }
    }

    // Recruitment dashboard queries
    if (/FILTER \(WHERE status = 'pending_approval'\)/i.test(text)) {
      return {
        rows: [{ total: '3', published: '1', draft: '2', pending_approval: '0', closed: '0', archived: '0' }]
      }
    }
    if (/FILTER \(WHERE status = 'screening'\)/i.test(text)) {
      return {
        rows: [{ total: '4', new_count: '2', screening: '1', shortlisted: '1', interview: '0', offered: '0', rejected: '0', withdrawn: '0' }]
      }
    }
    if (/SELECT COUNT\(\*\)::text AS total FROM resumes/i.test(text)) {
      return { rows: [{ total: '4' }] }
    }
    if (/applications_count/i.test(text)) {
      return { rows: [] }
    }
    if (/GROUP BY 1\s+ORDER BY count DESC/i.test(text)) {
      return { rows: [{ industry: 'IT & Technology', count: 3 }] }
    }
    if (/application_ref/i.test(text)) {
      return { rows: [] }
    }

    // Applications queries
    if (/FROM applications a\s+JOIN candidates c/i.test(text)) {
      return {
        rows: [
          {
            id: APP_ID,
            applicationRef: 'DDDDDDDD',
            status: 'new',
            experience: '2 Years',
            totalExperience: '2 Years',
            fullName: 'Test Candidate',
            candidateName: 'Test Candidate',
            email: 'candidate@example.com',
            candidateEmail: 'candidate@example.com',
            internalNotes: '',
            updatedAt: new Date('2026-12-24T12:00:00Z')
          }
        ]
      }
    }
    if (/FROM jobs WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200/i.test(text)) {
      return { rows: [{ id: JOB_ID, job_ref_id: 'CCCCCCCC', title: 'Business Development Executive' }] }
    }
    if (/UPDATE applications\s+SET/i.test(text)) {
      return {
        rows: [{ id: APP_ID, status: params[0], internalNotes: '', updatedAt: new Date('2026-12-24T12:05:00Z') }]
      }
    }

    // Enquiries queries
    if (/FROM enquiries/i.test(text)) {
      return {
        rows: [
          {
            id: ENQ_ID,
            referenceId: 'EEEEEEEE',
            fullName: 'Hiring Manager',
            full_name: 'Hiring Manager',
            companyName: 'Test Corp',
            company_name: 'Test Corp',
            email: 'hm@example.com',
            phone: '+919876543210',
            hiringModel: 'Permanent Placement',
            hiring_model: 'Permanent Placement',
            requiredSkills: 'Sales',
            required_skills: 'Sales',
            positions: '1',
            details: 'Need BDE',
            source: 'shortlist_form',
            status: 'new',
            createdAt: new Date('2026-12-24T12:00:00Z'),
            created_at: new Date('2026-12-24T12:00:00Z'),
            updatedAt: new Date('2026-12-24T12:00:00Z')
          }
        ]
      }
    }
    if (/UPDATE enquiries SET status =/i.test(text)) {
      return { rows: [{ id: ENQ_ID, status: params[0], updatedAt: new Date('2026-12-24T12:10:00Z') }] }
    }

    return { rows: [] }
  }

  return {
    queries,
    mockPool: {
      query: runQuery,
      connect: async () => ({ query: runQuery, release: () => {} }),
      end: async () => {}
    } as never
  }
}

describe('Job creation validation audit & sample requisition', () => {
  it('accepts responsibilities as string (reproducing old UI bug) AND empty optional fields', () => {
    const parsed = CreateJobSchema.parse({
      title: 'Business Development Executive',
      jobRefId: '',
      status: 'draft',
      location: 'Coimbatore, Tamil Nadu',
      employmentType: 'Full-time',
      workMode: 'Work from Office',
      shift: 'US & UK',
      experienceMin: 1,
      experienceMax: 3,
      industry: 'IT & Technology',
      jobFunction: 'Sales & Business Development',
      openingsCount: 1,
      deadline: '',
      summary: 'Generate B2B leads and manage client pipelines.',
      skills: 'Lead Generation, B2B Sales, CRM',
      responsibilities: '- Identify new prospects\n- Manage outbound US & UK campaigns',
      qualifications: 'Bachelor degree in any discipline',
      salaryMin: '',
      salaryMax: '',
      salaryCurrency: 'INR',
      clientName: '',
      isClientConfidential: true,
      isFeatured: false,
      seoTitle: 'Business Development Executive | SMRIKAAM WORKFORCE',
      seoDescription: 'Join our IT & Technology sales team in Coimbatore.'
    })

    expect(parsed.title).toBe('Business Development Executive')
    expect(parsed.department).toBe('Sales & Business Development')
    expect(parsed.industry).toBe('IT & Technology')
    expect(parsed.experience).toBe('1–3 Years')
    expect(parsed.workMode).toBe('Work from Office')
    expect(parsed.shift).toBe('US & UK')
    expect(parsed.salaryMin).toBeNull()
    expect(parsed.salaryMax).toBeNull()
    expect(parsed.applicationDeadline).toBeNull()
    expect(parsed.requirements).toEqual(['Lead Generation', 'B2B Sales', 'CRM'])
    expect(parsed.responsibilities).toEqual(['Identify new prospects', 'Manage outbound US & UK campaigns'])
    expect(parsed.status).toBe('draft')
  })

  it('allows pending_approval status and coerces empty categoryId to null', () => {
    const parsed = CreateJobSchema.parse({
      title: 'Account Manager',
      categoryId: '',
      status: 'pending_approval'
    })
    expect(parsed.status).toBe('pending_approval')
    expect(parsed.categoryId).toBeNull()
  })

  it('rejects experienceMax < experienceMin and salaryMax < salaryMin with field-specific errors', () => {
    const expErr = CreateJobSchema.safeParse({
      title: 'Engineer',
      experienceMin: 5,
      experienceMax: 2
    })
    expect(expErr.success).toBe(false)
    if (!expErr.success) {
      expect(expErr.error.issues[0].path.join('.')).toBe('experienceMax')
    }

    const negExpErr = CreateJobSchema.safeParse({
      title: 'Engineer',
      experienceMin: -0.5,
      experienceMax: 2
    })
    expect(negExpErr.success).toBe(false)

    const salErr = CreateJobSchema.safeParse({
      title: 'Engineer',
      salaryMin: 1000000,
      salaryMax: 500000
    })
    expect(salErr.success).toBe(false)
    if (!salErr.success) {
      expect(salErr.error.issues[0].path.join('.')).toBe('salaryMax')
    }
  })

  it('supports decimal experience values (e.g. 0.5 years as 6 months, 0.5–2, 1.5–2.5)', () => {
    const range = CreateJobSchema.parse({
      title: 'Junior BDE',
      experienceMin: 0.5,
      experienceMax: 2
    })
    expect(range.experienceMin).toBe(0.5)
    expect(range.experienceMax).toBe(2)
    expect(range.experience).toBe('0.5–2 Years')

    const sixMonths = CreateJobSchema.parse({
      title: 'Intern Analyst',
      experienceMin: 0.5,
      experienceMax: 0.5
    })
    expect(sixMonths.experience).toBe('6 Months')

    const fromString = CreateJobSchema.parse({
      title: 'Associate',
      experienceMin: '1.5',
      experienceMax: '2.5'
    })
    expect(fromString.experienceMin).toBe(1.5)
    expect(fromString.experienceMax).toBe(2.5)
    expect(fromString.experience).toBe('1.5–2.5 Years')
  })

  it('supports all required SMRIKAAM Workforce experience ranges and Fresher 0-0', () => {
    const requiredRanges: Array<[number, number, string]> = [
      [0, 2, '0–2 Years'],
      [0.5, 2, '0.5–2 Years'],
      [1, 2, '1–2 Years'],
      [0, 1, '0–1 Years'],
      [0.5, 1.5, '0.5–1.5 Years'],
      [1, 3, '1–3 Years'],
      [0, 0, '0 Years (Fresher)']
    ]

    for (const [min, max, expectedLabel] of requiredRanges) {
      const parsed = CreateJobSchema.parse({
        title: `Role ${min}-${max}`,
        experienceMin: min,
        experienceMax: max
      })
      expect(parsed.experienceMin).toBe(min)
      expect(parsed.experienceMax).toBe(max)
      expect(parsed.experience).toBe(expectedLabel)

      const updated = UpdateJobSchema.parse({
        experienceMin: min,
        experienceMax: max
      }) as Record<string, unknown>
      expect(updated.experienceMin).toBe(min)
      expect(updated.experienceMax).toBe(max)
      expect(updated.experience).toBe(expectedLabel)
    }
  })

  it('rejects experienceMin > experienceMax even when experienceMax is 0 and rejects negative max', () => {
    const minAboveZeroMax = CreateJobSchema.safeParse({
      title: 'Invalid Range Role',
      experienceMin: 2,
      experienceMax: 0
    })
    expect(minAboveZeroMax.success).toBe(false)

    const decimalAboveZeroMax = CreateJobSchema.safeParse({
      title: 'Invalid Decimal Role',
      experienceMin: 0.5,
      experienceMax: 0
    })
    expect(decimalAboveZeroMax.success).toBe(false)

    const negMax = CreateJobSchema.safeParse({
      title: 'Invalid Neg Max',
      experienceMin: 0,
      experienceMax: -1
    })
    expect(negMax.success).toBe(false)

    const updInvalid = UpdateJobSchema.safeParse({
      experienceMin: 2,
      experienceMax: 0
    })
    expect(updInvalid.success).toBe(false)
  })

  it('supports partial updates via UpdateJobSchema without dropping cleared optional fields', () => {
    const parsed = UpdateJobSchema.parse({
      deadline: '',
      salaryMin: '',
      responsibilities: 'Own client relationships\nClose enterprise deals'
    }) as Record<string, unknown>
    expect(parsed.applicationDeadline).toBeNull()
    expect(parsed.salaryMin).toBeNull()
    expect(parsed.responsibilities).toEqual(['Own client relationships', 'Close enterprise deals'])
  })
})

describe('Authenticated admin HTTP contract alignment (mocked DB)', () => {
  afterEach(() => {
    setPoolForTests(null)
  })

  it('creates draft job requisition, returns saved record, and supports recruitment dashboard KPIs', async () => {
    const { mockPool } = createAdminMockPool()
    setPoolForTests(mockPool)
    const app = createApp()

    const createRes = await request(app)
      .post('/api/admin/jobs')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({
        title: 'Business Development Executive',
        location: 'Coimbatore, Tamil Nadu',
        employmentType: 'Full-time',
        workMode: 'Work from Office',
        shift: 'US & UK',
        experienceMin: 1,
        experienceMax: 3,
        industry: 'IT & Technology',
        jobFunction: 'Sales & Business Development',
        openingsCount: 1,
        salaryMin: '',
        salaryMax: '',
        deadline: '',
        responsibilities: 'Generate qualified leads\nSchedule client demos',
        skills: ['B2B Sales', 'Cold Calling'],
        status: 'draft'
      })

    expect(createRes.status).toBe(201)
    expect(createRes.body.job.title).toBe('Business Development Executive')
    expect(createRes.body.job.status).toBe('draft')
    expect(createRes.body.job.workMode).toBe('Work from Office')
    expect(createRes.body.job.shift).toBe('US & UK')

    // Reject partial update where new experienceMin exceeds stored experienceMax (3)
    const badMinRes = await request(app)
      .put(`/api/admin/jobs/${JOB_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ experienceMin: 5 })
    expect(badMinRes.status).toBe(400)

    // Reject partial update where new experienceMax (0) is below stored experienceMin (1)
    const badMaxRes = await request(app)
      .put(`/api/admin/jobs/${JOB_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ experienceMax: 0 })
    expect(badMaxRes.status).toBe(400)

    // Accept valid decimal experience update (0.5 to 1.5 years)
    const goodDecimalRes = await request(app)
      .put(`/api/admin/jobs/${JOB_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ experienceMin: 0.5, experienceMax: 1.5 })
    expect(goodDecimalRes.status).toBe(200)

    const dashRes = await request(app)
      .get('/api/admin/recruitment/dashboard')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
    expect(dashRes.status).toBe(200)
    expect(dashRes.body.kpis.totalJobs).toBe(3)
    expect(dashRes.body.kpis.draftJobs).toBe(2)
    expect(Array.isArray(dashRes.body.applicationFunnel)).toBe(true)
    expect(Array.isArray(dashRes.body.byIndustry)).toBe(true)
  })

  it('returns Title Case statuses + jobs + admins on /api/admin/applications and accepts Selected status update', async () => {
    const { mockPool } = createAdminMockPool()
    setPoolForTests(mockPool)
    const app = createApp()

    const listRes = await request(app)
      .get('/api/admin/applications?q=test&jobId=general')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
    expect(listRes.status).toBe(200)
    expect(listRes.body.applications[0].status).toBe('New')
    expect(Array.isArray(listRes.body.jobs)).toBe(true)
    expect(Array.isArray(listRes.body.admins)).toBe(true)

    const updRes = await request(app)
      .put(`/api/admin/applications/${APP_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ status: 'Selected', appendNote: 'Strong communication skills' })
    expect(updRes.status).toBe(200)
    expect(updRes.body.application.status).toBe('Selected')
  })

  it('supports GET, PUT, and CSV export on /api/admin/enquiries', async () => {
    const { mockPool } = createAdminMockPool()
    setPoolForTests(mockPool)
    const app = createApp()

    const listRes = await request(app)
      .get('/api/admin/enquiries?status=New')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
    expect(listRes.status).toBe(200)
    expect(listRes.body.enquiries[0].status).toBe('New')
    expect(Array.isArray(listRes.body.admins)).toBe(true)

    const updRes = await request(app)
      .put(`/api/admin/enquiries/${ENQ_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ status: 'In Progress' })
    expect(updRes.status).toBe(200)
    expect(updRes.body.enquiry.status).toBe('In Progress')

    const csvRes = await request(app)
      .get('/api/admin/enquiries/export')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
    expect(csvRes.status).toBe(200)
    expect(csvRes.headers['content-type']).toContain('text/csv')
    expect(csvRes.text).toContain('Hiring Manager')
  })

  it('preserves existing Job ID SW-2026-TNUN when editing experience to 0.5–2 Years', async () => {
    const { mockPool } = createAdminMockPool()
    setPoolForTests(mockPool)
    const app = createApp()

    const createRes = await request(app)
      .post('/api/admin/jobs')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({
        title: 'Junior Performance Marketing Executive',
        jobRefId: 'SW-2026-TNUN',
        location: 'Coimbatore',
        experienceMin: 1,
        experienceMax: 2,
        status: 'published'
      })
    expect(createRes.status).toBe(201)
    expect(createRes.body.job.jobRefId).toBe('SW-2026-TNUN')

    const editRes = await request(app)
      .put(`/api/admin/jobs/${JOB_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({
        title: 'Junior Performance Marketing Executive',
        jobRefId: 'SW-2026-TNUN',
        experienceMin: 0.5,
        experienceMax: 2
      })
    expect(editRes.status).toBe(200)
    expect(editRes.body.job.jobRefId).toBe('SW-2026-TNUN')
  })

  it('distinguishes PG 22P02 integer mismatch from invalid UUID syntax', async () => {
    const makePoolWith22P02 = (pgMessage: string) => {
      const runQuery = async (text: string, params: unknown[] = []) => {
        if (/FROM sessions s\s+JOIN admin_users u/i.test(text) && params[0] === hashToken(RAW_TOKEN)) {
          return {
            rows: [
              {
                session_id: SESSION_ID,
                csrf_token: CSRF_TOKEN,
                expires_at: new Date(Date.now() + 3600_000),
                revoked_at: null,
                user_id: ADMIN_ID,
                full_name: 'Audit Test Admin',
                email: 'audit-admin@example.com',
                job_title: 'Super Admin',
                is_active: true
              }
            ]
          }
        }
        if (/FROM admin_user_roles aur\s+JOIN roles r/i.test(text)) return { rows: [{ slug: 'super_admin' }] }
        if (/FROM admin_user_roles aur\s+JOIN role_permissions/i.test(text)) {
          return { rows: [{ code: 'jobs.read' }, { code: 'jobs.write' }] }
        }
        if (/UPDATE sessions SET last_seen_at/i.test(text)) return { rows: [] }
        if (/SELECT id, status.*FROM jobs WHERE id = \$1/i.test(text)) {
          return { rows: [{ id: JOB_ID, status: 'published', experienceMin: 1, experienceMax: 2 }] }
        }
        if (/UPDATE jobs SET/i.test(text)) {
          const err = new Error(pgMessage) as Error & { code?: string }
          err.code = '22P02'
          throw err
        }
        return { rows: [] }
      }
      return { query: runQuery, connect: async () => ({ query: runQuery, release: () => {} }), end: async () => {} } as never
    }

    setPoolForTests(makePoolWith22P02('invalid input syntax for type integer: "0.5"'))
    const appInt = createApp()
    const intRes = await request(appInt)
      .put(`/api/admin/jobs/${JOB_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ experienceMin: 0.5, experienceMax: 2 })
    expect(intRes.status).toBe(503)
    expect(intRes.body.code).toBe('SCHEMA_MIGRATION_REQUIRED')
    expect(intRes.body.error).not.toContain('Invalid identifier format')

    setPoolForTests(makePoolWith22P02('invalid input syntax for type uuid: "not-a-uuid"'))
    const appUuid = createApp()
    const uuidRes = await request(appUuid)
      .put('/api/admin/jobs/not-a-uuid')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ experienceMin: 0.5, experienceMax: 2 })
    expect(uuidRes.status).toBe(400)
    expect(uuidRes.body.code).toBe('INVALID_ID')
    expect(uuidRes.body.error).toBe('Invalid identifier format.')
  })
})
