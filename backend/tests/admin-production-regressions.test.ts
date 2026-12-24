import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { setPoolForTests } from '../src/config/database.js'
import { hashToken } from '../src/utils/crypto.js'

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const SESSION_ID = '22222222-2222-4222-8222-222222222222'
const APP_ID = '33333333-3333-4333-8333-333333333333'
const ENQ_ID = '44444444-4444-4444-8444-444444444444'
const RAW_TOKEN = 'regression-session-token-0123456789'
const CSRF_TOKEN = 'regression-csrf-token-0123456789'

function authMockQuery(text: string, params: unknown[] = []) {
  if (/FROM sessions s\s+JOIN admin_users u/i.test(text) && params[0] === hashToken(RAW_TOKEN)) {
    return {
      rows: [
        {
          session_id: SESSION_ID,
          csrf_token: CSRF_TOKEN,
          expires_at: new Date(Date.now() + 3600_000),
          revoked_at: null,
          user_id: ADMIN_ID,
          full_name: 'Regression Test Admin',
          email: 'reg-admin@example.com',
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
        { code: 'applications.read' },
        { code: 'applications.write' },
        { code: 'media.read' },
        { code: 'resumes.download' },
        { code: 'users.read' },
        { code: 'roles.read' },
        { code: 'audit.read' }
      ]
    }
  }
  if (/UPDATE sessions SET last_seen_at/i.test(text) || /INSERT INTO audit_logs/i.test(text)) {
    return { rows: [] }
  }
  return null
}

function makePgError(code: string, message: string) {
  const err = new Error(message) as Error & { code: string }
  err.code = code
  return err
}

describe('Admin production error regressions', () => {
  afterEach(() => {
    setPoolForTests(null)
  })

  it('returns sanitized 503 SCHEMA_MIGRATION_REQUIRED on missing enquiries table (42P01)', async () => {
    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMockQuery(text, params)
        if (auth) return auth
        if (/FROM enquiries/i.test(text)) {
          throw makePgError('42P01', 'relation "enquiries" does not exist')
        }
        return { rows: [] }
      }
    } as never)

    const app = createApp()
    const res = await request(app)
      .get('/api/admin/enquiries')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)

    expect(res.status).toBe(503)
    expect(res.body.code).toBe('SCHEMA_MIGRATION_REQUIRED')
    expect(JSON.stringify(res.body)).not.toContain('enquiries')
  })

  it('returns sanitized 503 SCHEMA_MIGRATION_REQUIRED on missing applications column (42703)', async () => {
    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMockQuery(text, params)
        if (auth) return auth
        if (/FROM applications a/i.test(text)) {
          throw makePgError('42703', 'column a.current_location does not exist')
        }
        return { rows: [] }
      }
    } as never)

    const app = createApp()
    const res = await request(app)
      .get('/api/admin/applications')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)

    expect(res.status).toBe(503)
    expect(res.body.code).toBe('SCHEMA_MIGRATION_REQUIRED')
    expect(JSON.stringify(res.body)).not.toContain('current_location')
  })

  it('keeps /api/admin/dashboard healthy when enquiries table throws 42P01', async () => {
    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMockQuery(text, params)
        if (auth) return auth
        if (/FROM enquiries/i.test(text)) {
          throw makePgError('42P01', 'relation "enquiries" does not exist')
        }
        if (/FROM jobs/i.test(text)) return { rows: [{ total: '2', published: '1', draft: '1' }] }
        if (/FROM applications/i.test(text)) return { rows: [{ total: '3', new_count: '1', in_progress: '1', completed: '1', closed: '0' }] }
        if (/FROM admin_users/i.test(text)) return { rows: [{ total: '1', active: '1' }] }
        if (/FROM cms_pages/i.test(text)) return { rows: [{ total: '0', published: '0', draft: '0' }] }
        if (/FROM media_assets/i.test(text)) return { rows: [{ total: '0' }] }
        return { rows: [] }
      }
    } as never)

    const app = createApp()
    const res = await request(app)
      .get('/api/admin/dashboard')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)

    expect(res.status).toBe(200)
    expect(res.body.kpis.totalEnquiries).toBe(0)
    expect(res.body.stats.totalJobs).toBe(2)
    expect(res.body.stats.totalApplications).toBe(3)
  })

  it('returns both media and assets arrays from GET /api/admin/media', async () => {
    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMockQuery(text, params)
        if (auth) return auth
        if (/FROM media_assets/i.test(text)) {
          return { rows: [{ id: 'm1', publicUrl: '/api/public/media/a.png', originalFilename: 'a.png' }] }
        }
        return { rows: [] }
      }
    } as never)

    const app = createApp()
    const res = await request(app)
      .get('/api/admin/media')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)

    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.media)).toBe(true)
    expect(Array.isArray(res.body.assets)).toBe(true)
    expect(res.body.assets).toHaveLength(1)
    expect(res.body.media).toHaveLength(1)
  })

  it('preserves Frappe CRM fields and returns jobs, admins, total on GET /api/admin/applications', async () => {
    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMockQuery(text, params)
        if (auth) return auth
        if (/FROM applications a/i.test(text)) {
          return {
            rows: [
              {
                id: APP_ID,
                status: 'offered',
                crmSyncStatus: 'synced',
                crmReferenceId: 'CRM-LEAD-42',
                crmSyncError: '',
                hasCrmResume: true,
                internalNotes: '',
                updatedAt: new Date('2026-12-24T10:00:00Z')
              }
            ]
          }
        }
        if (/FROM jobs WHERE deleted_at IS NULL/i.test(text)) {
          return { rows: [{ id: 'j1', job_ref_id: 'SW-01', title: 'BDE' }] }
        }
        if (/FROM admin_users WHERE is_active/i.test(text)) {
          return { rows: [{ id: ADMIN_ID, fullName: 'Regression Test Admin', email: 'reg-admin@example.com' }] }
        }
        return { rows: [] }
      }
    } as never)

    const app = createApp()
    const res = await request(app)
      .get('/api/admin/applications')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)

    expect(res.status).toBe(200)
    expect(res.body.total).toBe(1)
    expect(res.body.applications[0].status).toBe('Selected')
    expect(res.body.applications[0].crmSyncStatus).toBe('synced')
    expect(res.body.applications[0].crmReferenceId).toBe('CRM-LEAD-42')
    expect(res.body.applications[0].hasCrmResume).toBe(true)
    expect(res.body.applications[0].frappeFileUrl).toBeUndefined()
    expect(Array.isArray(res.body.jobs)).toBe(true)
    expect(Array.isArray(res.body.admins)).toBe(true)
  })

  it('returns paginated enquiries with admins and total on GET /api/admin/enquiries', async () => {
    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMockQuery(text, params)
        if (auth) return auth
        if (/SELECT COUNT\(\*\)::text AS total FROM enquiries/i.test(text)) {
          return { rows: [{ total: '1' }] }
        }
        if (/FROM enquiries/i.test(text)) {
          return {
            rows: [
              {
                id: ENQ_ID,
                referenceId: '44444444',
                fullName: 'Test Client',
                status: 'reviewing'
              }
            ]
          }
        }
        if (/FROM admin_users WHERE is_active/i.test(text)) {
          return { rows: [{ id: ADMIN_ID, fullName: 'Regression Test Admin', email: 'reg-admin@example.com' }] }
        }
        return { rows: [] }
      }
    } as never)

    const app = createApp()
    const res = await request(app)
      .get('/api/admin/enquiries?page=1&pageSize=25')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)

    expect(res.status).toBe(200)
    expect(res.body.total).toBe(1)
    expect(res.body.page).toBe(1)
    expect(res.body.pageSize).toBe(25)
    expect(res.body.enquiries[0].status).toBe('In Progress')
    expect(Array.isArray(res.body.admins)).toBe(true)
  })

  it('keeps Frappe CRM retry endpoint protected by auth', async () => {
    const app = createApp()
    const res = await request(app).post(`/api/admin/applications/${APP_ID}/crm-sync`)
    expect(res.status).toBe(401)
  })
})
