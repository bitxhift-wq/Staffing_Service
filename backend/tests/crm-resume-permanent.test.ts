import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { setPoolForTests } from '../src/config/database.js'
import { setStorageAdapterForTests } from '../src/utils/storage.js'
import { validateResumeFile } from '../src/utils/storage.js'
import { fetchFrappePrivateFile, submitCandidateApplicationToFrappe } from '../src/utils/frappeClient.js'
import { hashToken } from '../src/utils/crypto.js'

const ADMIN_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
const SESSION_ID = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb'
const APP_ID = 'cccccccc-1111-4111-8111-cccccccccccc'
const RESUME_ID = 'dddddddd-1111-4111-8111-dddddddddddd'
const RAW_TOKEN = 'crm-perm-session-token-0123456789'
const CSRF_TOKEN = 'crm-perm-csrf-token-0123456789'

function authMock(text: string, params: unknown[] = []) {
  if (/FROM sessions s\s+JOIN admin_users u/i.test(text) && params[0] === hashToken(RAW_TOKEN)) {
    return {
      rows: [
        {
          session_id: SESSION_ID,
          csrf_token: CSRF_TOKEN,
          expires_at: new Date(Date.now() + 3600_000),
          revoked_at: null,
          user_id: ADMIN_ID,
          full_name: 'CRM Test Admin',
          email: 'crm-admin@example.com',
          job_title: 'Super Admin',
          is_active: true
        }
      ]
    }
  }
  if (/FROM admin_user_roles aur\s+JOIN roles r/i.test(text)) return { rows: [{ slug: 'super_admin' }] }
  if (/FROM admin_user_roles aur\s+JOIN role_permissions/i.test(text)) {
    return {
      rows: [
        { code: 'applications.read' },
        { code: 'applications.write' },
        { code: 'resumes.download' }
      ]
    }
  }
  if (/UPDATE sessions SET last_seen_at/i.test(text)) return { rows: [] }
  return null
}

describe('Permanent Frappe CRM resume integration', () => {
  afterEach(() => {
    setPoolForTests(null)
    setStorageAdapterForTests(null)
  })

  it('validates and uploads PDF, DOC, and DOCX resumes to Frappe CRM', async () => {
    const samples = [
      { name: 'cv.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.4 test') },
      { name: 'cv.doc', mime: 'application/msword', bytes: Buffer.from('DOC test') },
      {
        name: 'cv.docx',
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        bytes: Buffer.from('DOCX test')
      }
    ]

    for (const s of samples) {
      expect(() => validateResumeFile({ originalname: s.name, mimetype: s.mime, buffer: s.bytes })).not.toThrow()
      let capturedFilename = ''
      const res = await submitCandidateApplicationToFrappe(
        {
          fullName: 'Format Test',
          email: 'format@example.com',
          phone: '+919876543210',
          preferredFunction: 'Sales',
          preferredIndustry: 'IT & Technology'
        },
        { originalFilename: s.name, mimeType: s.mime, data: s.bytes },
        {
          baseUrl: 'https://smrikaam-crm.nvi.frappe.cloud',
          apiKey: 'mock-key',
          apiSecret: 'mock-secret',
          candidateAppPath: '/api/method/crm.api.candidate_application.submit_application',
          timeoutMs: 5000,
          fetchImpl: async (_url, init) => {
            const fd = init?.body as FormData
            const file = fd.get('resume') as File
            capturedFilename = file?.name || ''
            return new Response(
              JSON.stringify({ message: { status: 'success', application_id: `APP-${s.name}`, file_url: `/private/files/${s.name}` } }),
              { status: 200 }
            )
          }
        }
      )
      expect(res.ok).toBe(true)
      expect(res.fileUrl).toBe(`/private/files/${s.name}`)
      expect(capturedFilename).toBe(s.name)
    }
  })

  it('blocks path traversal in fetchFrappePrivateFile', async () => {
    await expect(
      fetchFrappePrivateFile('/private/files/../../etc/passwd', {
        baseUrl: 'https://smrikaam-crm.nvi.frappe.cloud',
        apiKey: 'k',
        apiSecret: 's'
      })
    ).rejects.toThrow(/Invalid Frappe file path/)
    await expect(
      fetchFrappePrivateFile('/private/files/a\\b.pdf', {
        baseUrl: 'https://smrikaam-crm.nvi.frappe.cloud',
        apiKey: 'k',
        apiSecret: 's'
      })
    ).rejects.toThrow(/Invalid Frappe file path/)
  })

  it('skips duplicate CRM sync when application is already synced', async () => {
    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMock(text, params)
        if (auth) return auth
        if (/FROM applications a/i.test(text)) {
          return {
            rows: [
              {
                id: APP_ID,
                crm_sync_status: 'synced',
                crm_reference_id: 'CRM-EXISTING-1'
              }
            ]
          }
        }
        return { rows: [] }
      }
    } as never)

    const app = createApp()
    const res = await request(app)
      .post(`/api/admin/applications/${APP_ID}/crm-sync`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
      .set('X-CSRF-Token', CSRF_TOKEN)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      ok: true,
      skipped: true,
      crmSyncStatus: 'synced',
      crmReferenceId: 'CRM-EXISTING-1'
    })
  })

  it('supports inline View for PDF resumes and forces attachment for DOCX', async () => {
    const auditActions: string[] = []
    let activeMime = 'application/pdf'
    let activeName = 'candidate.pdf'

    setStorageAdapterForTests({
      driver: 'local',
      getPrivateObject: async () => Buffer.from('%PDF-view-bytes'),
      putPrivateObject: async () => { throw new Error('unused') },
      deletePrivateObject: async () => {},
      putPublicObject: async () => { throw new Error('unused') },
      deletePublicObject: async () => {}
    })

    setPoolForTests({
      query: async (text: string, params: unknown[] = []) => {
        const auth = authMock(text, params)
        if (auth) return auth
        if (/INSERT INTO audit_logs/i.test(text)) {
          auditActions.push(String(params[2]))
          return { rows: [] }
        }
        if (/FROM resumes WHERE id = \$1/i.test(text)) {
          return {
            rows: [
              {
                id: RESUME_ID,
                storage_key: 'resumes/test.pdf',
                frappe_file_url: '',
                original_filename: activeName,
                mime_type: activeMime
              }
            ]
          }
        }
        return { rows: [] }
      }
    } as never)

    const app = createApp()

    const pdfInline = await request(app)
      .get(`/api/admin/resumes/${RESUME_ID}/download?inline=1`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
    expect(pdfInline.status).toBe(200)
    expect(pdfInline.headers['content-disposition']).toMatch(/^inline;/)
    expect(pdfInline.headers['cache-control']).toBe('private, no-store')
    expect(pdfInline.headers['x-content-type-options']).toBe('nosniff')

    activeMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    activeName = 'candidate.docx'
    const docxInline = await request(app)
      .get(`/api/admin/resumes/${RESUME_ID}/download?inline=1`)
      .set('Cookie', `smrikaam_session=${RAW_TOKEN}`)
    expect(docxInline.status).toBe(200)
    expect(docxInline.headers['content-disposition']).toMatch(/^attachment;/)

    expect(auditActions).toEqual(['resumes.view', 'resumes.download'])
  })

  it('rejects unauthenticated resume view/download requests with 401', async () => {
    const app = createApp()
    expect((await request(app).get(`/api/admin/resumes/${RESUME_ID}/download`)).status).toBe(401)
    expect((await request(app).get(`/api/admin/resumes/${RESUME_ID}/download?inline=1`)).status).toBe(401)
  })
})
