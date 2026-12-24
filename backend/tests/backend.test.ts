import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { setPoolForTests } from '../src/config/database.js'
import { loadEnv } from '../src/config/env.js'
import { hashPassword, safeEqualString, verifyPassword } from '../src/utils/crypto.js'
import { LocalStorageAdapter, R2StorageAdapter, validateMediaFile, validateResumeFile } from '../src/utils/storage.js'
import { slugify } from '../src/utils/slug.js'

describe('Crypto & password security', () => {
  it('hashes and verifies passwords with scrypt and rejects wrong passwords', async () => {
    const hash = await hashPassword('StrongPass!2026')
    expect(hash.startsWith('scrypt:')).toBe(true)
    expect(await verifyPassword('StrongPass!2026', hash)).toBe(true)
    expect(await verifyPassword('WrongPassword', hash)).toBe(false)
    expect(await verifyPassword('anything', 'invalid-hash')).toBe(false)
  })

  it('compares tokens in constant time', () => {
    expect(safeEqualString('abc123', 'abc123')).toBe(true)
    expect(safeEqualString('abc123', 'abc124')).toBe(false)
    expect(safeEqualString('short', 'longer')).toBe(false)
  })
})

describe('Environment & CORS config', () => {
  it('enables SSL automatically for Neon DATABASE_URL', () => {
    const parsed = loadEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://user:pass@ep-cool-pooler.neon.tech/neondb?sslmode=require'
    })
    expect(parsed.useSsl).toBe(true)
  })

  it('blocks unauthorized CORS origins and allows production origins', async () => {
    // Verify default production CORS policy independently of local dev .env overrides
    const prodEnv = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/prod_check',
      SESSION_SECRET: 'test-only-production-secret-minimum-32-chars'
    })
    const prodApp = createApp({ allowedOrigins: prodEnv.allowedOrigins })

    const blocked = await request(prodApp)
      .options('/api/health')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'GET')
    expect(blocked.status).toBe(403)
    expect(blocked.body.code).toBe('CORS_FORBIDDEN')

    const allowed = await request(prodApp)
      .options('/api/health')
      .set('Origin', 'https://www.smrikaamworkforce.com')
      .set('Access-Control-Request-Method', 'GET')
    expect(allowed.status).toBe(204)
    expect(allowed.headers['access-control-allow-origin']).toBe('https://www.smrikaamworkforce.com')
    expect(allowed.headers['access-control-allow-credentials']).toBe('true')

    // Production must NOT auto-allow localhost dev origins
    const blockedLocalInProd = await request(prodApp)
      .options('/api/health')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
    expect(blockedLocalInProd.status).toBe(403)
    expect(blockedLocalInProd.body.code).toBe('CORS_FORBIDDEN')
  })
})

describe('HTTP API security & health checks', () => {
  const app = createApp()

  it('reports /api/health accurately for configured/unconfigured DATABASE_URL and never leaks secrets', async () => {
    const res = await request(app).get('/api/health')
    if (process.env.DATABASE_URL) {
      expect(res.status).toBe(200)
      expect(res.body.ok).toBe(true)
      expect(res.body.database).toBe('connected')
    } else {
      expect(res.status).toBe(503)
      expect(res.body.ok).toBe(false)
      expect(res.body.database).toBe('unavailable')
    }
    expect(res.body.service).toBe('smrikaam-workforce-backend')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-powered-by']).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toContain('DATABASE_URL')
    expect(JSON.stringify(res.body)).not.toContain('neon.tech')
  })

  it('rejects unauthenticated access to protected admin and private resume endpoints', async () => {
    expect((await request(app).get('/api/admin/auth/me')).status).toBe(401)
    expect((await request(app).get('/api/admin/dashboard')).status).toBe(401)
    expect((await request(app).get('/api/admin/recruitment/dashboard')).status).toBe(401)
    expect((await request(app).get('/api/admin/jobs')).status).toBe(401)
    expect((await request(app).get('/api/admin/job-categories')).status).toBe(401)
    expect((await request(app).get('/api/admin/applications')).status).toBe(401)
    expect((await request(app).get('/api/admin/applications/export')).status).toBe(401)
    expect((await request(app).get('/api/admin/users')).status).toBe(401)
    expect((await request(app).get('/api/admin/pages')).status).toBe(401)
    expect((await request(app).get('/api/admin/resumes')).status).toBe(401)
    expect((await request(app).get('/api/admin/resumes/00000000-0000-0000-0000-000000000000/download')).status).toBe(401)
    expect((await request(app).get('/api/admin/profile/sessions')).status).toBe(401)
    expect((await request(app).get('/api/admin/audit-logs')).status).toBe(401)
  })

  it('serves public contract endpoints cleanly (read-only)', async () => {
    const blog = await request(app).get('/api/public/blog')
    expect(blog.status).toBe(200)
    expect(Array.isArray(blog.body.posts)).toBe(true)

    if (process.env.DATABASE_URL) {
      const setup = await request(app).get('/api/admin/auth/setup-status')
      expect(setup.status).toBe(200)
      expect(typeof setup.body.needsSetup).toBe('boolean')

      const jobs = await request(app).get('/api/public/jobs')
      expect(jobs.status).toBe(200)
      expect(Array.isArray(jobs.body.jobs)).toBe(true)

      const boot = await request(app).get('/api/public/bootstrap')
      expect(boot.status).toBe(200)
      expect(Array.isArray(boot.body.pages)).toBe(true)
    }
  })

  it('reports /api/admin/auth/setup-status accurately for empty and bootstrapped databases', async () => {
    try {
      setPoolForTests({
        query: async () => ({ rows: [{ n: '0' }] })
      } as never)
      const emptyRes = await request(app).get('/api/admin/auth/setup-status')
      expect(emptyRes.status).toBe(200)
      expect(emptyRes.body).toEqual({ needsSetup: true, setupTokenRequired: false })

      setPoolForTests({
        query: async () => ({ rows: [{ n: '1' }] })
      } as never)
      const seededRes = await request(app).get('/api/admin/auth/setup-status')
      expect(seededRes.status).toBe(200)
      expect(seededRes.body).toEqual({ needsSetup: false, setupTokenRequired: false })
    } finally {
      setPoolForTests(null)
    }
  })

  it('returns 404 JSON for unknown API routes', async () => {
    const res = await request(app).get('/api/does-not-exist')
    expect(res.status).toBe(404)
    expect(res.body.code).toBe('NOT_FOUND')
  })
})

describe('Storage validation & path-traversal protection', () => {
  it('validates allowed resume and media file types', () => {
    expect(() =>
      validateResumeFile({ originalname: 'cv.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
    ).not.toThrow()
    expect(() =>
      validateResumeFile({ originalname: 'shell.exe', mimetype: 'application/octet-stream', buffer: Buffer.from('MZ') })
    ).toThrow()
    expect(() =>
      validateMediaFile({ originalname: 'banner.png', mimetype: 'image/png', buffer: Buffer.from('png') })
    ).not.toThrow()
    expect(() =>
      validateMediaFile({ originalname: 'hack.js', mimetype: 'application/javascript', buffer: Buffer.from('alert(1)') })
    ).toThrow()
  })

  it('stores and retrieves private resumes safely and blocks path traversal', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'smrikaam-storage-'))
    try {
      const adapter = new LocalStorageAdapter(path.join(tmpRoot, 'media'), path.join(tmpRoot, 'resumes'))
      const stored = await adapter.putPrivateObject({
        originalFilename: '../../evil resume.pdf',
        mimeType: 'application/pdf',
        data: Buffer.from('test-resume-bytes')
      })
      expect(stored.storageKey.startsWith('resumes/')).toBe(true)
      const readBack = await adapter.getPrivateObject(stored.storageKey)
      expect(readBack.toString()).toBe('test-resume-bytes')
      await expect(adapter.getPrivateObject('../../etc/passwd')).rejects.toThrow()
      await adapter.deletePrivateObject(stored.storageKey)
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true })
    }
  })

  it('generates clean URL slugs', () => {
    expect(slugify('Senior Full-Stack Engineer (React / Node.js)')).toBe('senior-full-stack-engineer-react-node-js')
  })

  it('stores, reads, and deletes objects through R2StorageAdapter with a mocked S3Client', async () => {
    const store = new Map<string, Buffer>()
    const mockClient = {
      send: async (cmd: { input: { Key?: string; Body?: Buffer }; constructor: { name: string } }) => {
        const name = cmd.constructor.name
        if (name === 'PutObjectCommand' && cmd.input.Key && cmd.input.Body) {
          store.set(cmd.input.Key, Buffer.from(cmd.input.Body))
          return {}
        }
        if (name === 'GetObjectCommand' && cmd.input.Key) {
          const data = store.get(cmd.input.Key)
          return {
            Body: data
              ? { transformToByteArray: async () => new Uint8Array(data) }
              : undefined
          }
        }
        if (name === 'DeleteObjectCommand' && cmd.input.Key) {
          store.delete(cmd.input.Key)
          return {}
        }
        return {}
      }
    }

    const r2 = new R2StorageAdapter({
      accountId: 'test-account',
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
      bucketName: 'smrikaam-test',
      publicBaseUrl: 'https://cdn.smrikaamworkforce.com',
      client: mockClient as never
    })

    const resume = await r2.putPrivateObject({
      originalFilename: '../candidate cv.pdf',
      mimeType: 'application/pdf',
      data: Buffer.from('%PDF-r2-test')
    })
    expect(resume.storageDriver).toBe('s3_compatible')
    expect(resume.storageKey.startsWith('resumes/')).toBe(true)
    expect((await r2.getPrivateObject(resume.storageKey)).toString()).toBe('%PDF-r2-test')
    await expect(r2.getPrivateObject('../../secret')).rejects.toThrow()
    await r2.deletePrivateObject(resume.storageKey)
    await expect(r2.getPrivateObject(resume.storageKey)).rejects.toThrow()

    const media = await r2.putPublicObject({
      originalFilename: 'hero.webp',
      mimeType: 'image/webp',
      data: Buffer.from('webp-bytes')
    })
    expect(media.publicUrl.startsWith('https://cdn.smrikaamworkforce.com/media/')).toBe(true)
    await r2.deletePublicObject(media.storageKey)
  })
})
