import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { setPoolForTests } from '../src/config/database.js'
import { hashToken } from '../src/utils/crypto.js'

const ACTOR_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TARGET_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ROLE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const SESSION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const RAW_TOKEN = 'rbac-contract-token-0123456789'
const CSRF_TOKEN = 'rbac-contract-csrf-0123456789'

function makeSessionMock(roleSlugs: string[], perms: string[], extra?: (text: string, params?: unknown[]) => unknown) {
  return {
    query: async (text: string, params: unknown[] = []) => {
      if (/FROM sessions s\s+JOIN admin_users u/i.test(text) && params[0] === hashToken(RAW_TOKEN)) {
        return {
          rows: [
            {
              session_id: SESSION_ID,
              csrf_token: CSRF_TOKEN,
              expires_at: new Date(Date.now() + 3600_000),
              revoked_at: null,
              user_id: ACTOR_ID,
              full_name: 'Test Actor',
              email: 'actor@example.com',
              job_title: 'Admin',
              is_active: true
            }
          ]
        }
      }
      if (/FROM admin_user_roles aur\s+JOIN roles r/i.test(text) && params[0] === ACTOR_ID) {
        return { rows: roleSlugs.map((slug) => ({ slug })) }
      }
      if (/FROM admin_user_roles aur\s+JOIN role_permissions/i.test(text)) {
        return { rows: perms.map((code) => ({ code })) }
      }
      if (/UPDATE sessions SET last_seen_at/i.test(text) || /INSERT INTO audit_logs/i.test(text)) {
        return { rows: [] }
      }
      if (extra) {
        const res = extra(text, params)
        if (res !== undefined) return res
      }
      return { rows: [] }
    },
    connect: async () => ({
      query: async (text: string, params: unknown[] = []) => {
        if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(text.trim())) return { rows: [] }
        if (extra) {
          const res = extra(text, params)
          if (res !== undefined) return res
        }
        return { rows: [] }
      },
      release: () => {}
    })
  }
}

describe('RBAC privilege escalation & Admin contract fixes', () => {
  afterEach(() => {
    setPoolForTests(null)
  })

  it('blocks non-super_admin from assigning super_admin role via POST /api/admin/users', async () => {
    setPoolForTests(
      makeSessionMock(['content_admin'], ['users.read', 'users.write'], (text) => {
        if (/SELECT id, slug FROM roles WHERE id = \$1/i.test(text)) {
          return { rows: [{ id: ROLE_ID, slug: 'super_admin' }] }
        }
        return undefined
      }) as never
    )

    const app = createApp()
    const res = await request(app)
      .post('/api/admin/users')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({
        fullName: 'Escalation Attempt',
        email: 'escalate@example.com',
        password: 'StrongPassword!123',
        roleId: ROLE_ID
      })

    expect(res.status).toBe(403)
    expect(res.body.code).toBe('PRIVILEGE_ESCALATION_BLOCKED')
  })

  it('blocks non-super_admin from modifying a super_admin user via PUT /api/admin/users/:id', async () => {
    setPoolForTests(
      makeSessionMock(['recruitment_admin'], ['users.write'], (text, params) => {
        if (/SELECT id FROM admin_users WHERE id = \$1/i.test(text)) {
          return { rows: [{ id: TARGET_ID }] }
        }
        if (/SELECT r\.slug FROM admin_user_roles/i.test(text) && params?.[0] === TARGET_ID) {
          return { rows: [{ slug: 'super_admin' }] }
        }
        return undefined
      }) as never
    )

    const app = createApp()
    const res = await request(app)
      .put(`/api/admin/users/${TARGET_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ isActive: false })

    expect(res.status).toBe(403)
    expect(res.body.code).toBe('PRIVILEGE_ESCALATION_BLOCKED')
  })

  it('prevents an admin from deactivating their own account', async () => {
    setPoolForTests(makeSessionMock(['super_admin'], ['users.write']) as never)

    const app = createApp()
    const res = await request(app)
      .put(`/api/admin/users/${ACTOR_ID}`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ isActive: false })

    expect(res.status).toBe(400)
    expect(res.body.code).toBe('SELF_DEACTIVATE')
  })

  it('accepts { permissions: [...] } alias on PUT /api/admin/roles/:id/permissions', async () => {
    setPoolForTests(
      makeSessionMock(['super_admin'], ['roles.write'], (text) => {
        if (/SELECT id, slug FROM roles WHERE id = \$1/i.test(text)) {
          return { rows: [{ id: ROLE_ID, slug: 'viewer' }] }
        }
        if (/SELECT id, code FROM permissions WHERE code = ANY/i.test(text)) {
          return { rows: [{ id: 'p1', code: 'dashboard.read' }] }
        }
        return undefined
      }) as never
    )

    const app = createApp()
    const res = await request(app)
      .put(`/api/admin/roles/${ROLE_ID}/permissions`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)
      .send({ permissions: ['dashboard.read', 'dashboard.read'] })

    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
  })

  it('returns camelCase aliases and actorName from GET /api/admin/audit-logs', async () => {
    setPoolForTests(
      makeSessionMock(['super_admin'], ['audit.read'], (text) => {
        if (/SELECT COUNT\(\*\)::text AS total FROM audit_logs/i.test(text)) {
          return { rows: [{ total: '1' }] }
        }
        if (/FROM audit_logs a/i.test(text)) {
          return {
            rows: [
              {
                id: 'log-1',
                actorName: 'Test Actor',
                actorEmail: 'actor@example.com',
                action: 'auth.login',
                resourceType: 'session',
                resourceId: '',
                details: {},
                ipAddress: '127.0.0.1',
                createdAt: '2026-12-24T10:00:00.000Z'
              }
            ]
          }
        }
        return undefined
      }) as never
    )

    const app = createApp()
    const res = await request(app)
      .get('/api/admin/audit-logs?q=login')
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)

    expect(res.status).toBe(200)
    expect(res.body.logs[0].actorName).toBe('Test Actor')
    expect(res.body.logs[0].createdAt).toBe('2026-12-24T10:00:00.000Z')
  })
})
