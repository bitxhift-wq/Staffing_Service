import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { initDatabase } from '../server/db.ts'
import { createCmsHandler } from '../server/app.ts'

test('CORS allowlist permits production origin, handles OPTIONS preflight, and blocks unknown origins', async () => {
  const prevOrigins = process.env.CORS_ALLOWED_ORIGINS
  process.env.CORS_ALLOWED_ORIGINS = 'https://smrikaamworkforce.com,https://www.smrikaamworkforce.com'

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smrikaam-cors-'))
  const ctx = await initDatabase(
    path.join(tmpDir, 'cms.sqlite'),
    path.join(tmpDir, 'uploads'),
    path.join(tmpDir, 'resumes')
  )
  const handler = createCmsHandler(ctx, { serveStatic: false })
  const server = http.createServer((req, res) => {
    void handler(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`

  try {
    // 1. Allowed preflight
    const preflightOk = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://smrikaamworkforce.com',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type, X-CSRF-Token'
      }
    })
    assert.equal(preflightOk.status, 204)
    assert.equal(preflightOk.headers.get('access-control-allow-origin'), 'https://smrikaamworkforce.com')
    assert.equal(preflightOk.headers.get('access-control-allow-credentials'), 'true')
    assert.match(preflightOk.headers.get('access-control-allow-headers') || '', /X-CSRF-Token/i)

    // 2. Disallowed preflight
    const preflightBlocked = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example.com',
        'Access-Control-Request-Method': 'POST'
      }
    })
    assert.equal(preflightBlocked.status, 403)
    assert.equal(preflightBlocked.headers.get('access-control-allow-origin'), null)

    // 3. Health endpoint with allowed origin
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://smrikaamworkforce.com' }
    })
    assert.equal(healthRes.status, 200)
    assert.equal(healthRes.headers.get('access-control-allow-origin'), 'https://smrikaamworkforce.com')
    assert.equal(healthRes.headers.get('access-control-allow-credentials'), 'true')
    assert.equal(healthRes.headers.get('vary'), 'Origin')
  } finally {
    server.close()
    ctx.db.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
    if (prevOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS
    else process.env.CORS_ALLOWED_ORIGINS = prevOrigins
  }
})
