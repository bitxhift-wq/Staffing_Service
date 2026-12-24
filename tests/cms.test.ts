import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { initDatabase } from '../server/db.ts'
import { createCmsHandler } from '../server/app.ts'

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
)

interface ClientCookieJar {
  cookie: string
  csrfToken: string
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  opts: { body?: unknown; jar?: ClientCookieJar; headers?: Record<string, string> } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; json: Record<string, unknown>; text: string }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(opts.headers || {})
  }
  if (opts.jar?.cookie) {
    headers.Cookie = opts.jar.cookie
  }
  if (opts.jar?.csrfToken && method !== 'GET' && method !== 'HEAD') {
    headers['X-CSRF-Token'] = opts.jar.csrfToken
  }
  let payload: string | undefined
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(opts.body)
  }

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: payload
  })

  const setCookie = res.headers.get('set-cookie')
  if (setCookie && opts.jar) {
    const pair = setCookie.split(';')[0]
    if (pair.endsWith('=')) {
      opts.jar.cookie = ''
    } else {
      opts.jar.cookie = pair
    }
  }

  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = JSON.parse(text) as Record<string, unknown>
  } catch {
    json = {}
  }
  if (typeof json.csrfToken === 'string' && opts.jar) {
    opts.jar.csrfToken = json.csrfToken
  }

  const hdrObj: http.IncomingHttpHeaders = {}
  res.headers.forEach((v, k) => {
    hdrObj[k] = v
  })

  return { status: res.status, headers: hdrObj, json, text }
}

test('Full CMS end-to-end: migrations, auth, RBAC, CRUD, media upload, publishing, cache invalidation & enquiries', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smrikaam-cms-test-'))
  const dbPath = path.join(tmpDir, 'test.sqlite')
  const uploadsDir = path.join(tmpDir, 'uploads')

  const ctx = await initDatabase(dbPath, uploadsDir)
  const handler = createCmsHandler(ctx, { serveStatic: false })
  const server = http.createServer((req, res) => {
    void handler(req, res)
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`

  t.after(() => {
    server.close()
    ctx.db.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  // 1. Setup status & initial Super Admin creation
  const setupStatus = await reqJson(baseUrl, 'GET', '/api/admin/auth/setup-status')
  assert.equal(setupStatus.status, 200)
  assert.equal(setupStatus.json.needsSetup, true)

  // Reject weak password
  const weakSetup = await reqJson(baseUrl, 'POST', '/api/admin/auth/setup', {
    body: { fullName: 'Root Admin', email: 'super@smrikaam.com', password: 'weak' }
  })
  assert.equal(weakSetup.status, 400)

  const superJar: ClientCookieJar = { cookie: '', csrfToken: '' }
  const setupOk = await reqJson(baseUrl, 'POST', '/api/admin/auth/setup', {
    jar: superJar,
    body: { fullName: 'Root Super Admin', email: 'super@smrikaam.com', password: 'StrongPassword!2026' }
  })
  assert.equal(setupOk.status, 201)
  assert.ok(superJar.cookie.includes('smrikaam_admin_session='))
  assert.ok(superJar.csrfToken.length > 10)

  // Setup locks permanently after 1 admin exists
  const setupAgain = await reqJson(baseUrl, 'POST', '/api/admin/auth/setup', {
    body: { fullName: 'Hacker', email: 'hacker@smrikaam.com', password: 'StrongPassword!2026' }
  })
  assert.equal(setupAgain.status, 403)

  // 2. Unauthorized API access blocked
  const unauthDash = await reqJson(baseUrl, 'GET', '/api/admin/dashboard')
  assert.equal(unauthDash.status, 401)

  // CSRF check: mutating request without CSRF token rejected
  const noCsrf = await reqJson(baseUrl, 'POST', '/api/admin/pages', {
    headers: { Cookie: superJar.cookie },
    body: { title: 'Blocked Page' }
  })
  assert.equal(noCsrf.status, 403)

  // 3. Create Content Admin, Marketing Admin & Viewer accounts; verify passwords never exposed
  const rolesRes = await reqJson(baseUrl, 'GET', '/api/admin/roles', { jar: superJar })
  assert.equal(rolesRes.status, 200)
  const roles = rolesRes.json.roles as Array<{ id: number; slug: string }>
  const contentRole = roles.find((r) => r.slug === 'content_admin')!
  const viewerRole = roles.find((r) => r.slug === 'viewer')!
  assert.ok(contentRole && viewerRole)

  const createContentAdmin = await reqJson(baseUrl, 'POST', '/api/admin/users', {
    jar: superJar,
    body: {
      fullName: 'Content Editor',
      email: 'content@smrikaam.com',
      password: 'ContentPass!2026',
      roleId: contentRole.id
    }
  })
  assert.equal(createContentAdmin.status, 201)

  const createViewer = await reqJson(baseUrl, 'POST', '/api/admin/users', {
    jar: superJar,
    body: {
      fullName: 'Audit Viewer',
      email: 'viewer@smrikaam.com',
      password: 'ViewerPass!2026',
      roleId: viewerRole.id
    }
  })
  assert.equal(createViewer.status, 201)

  const usersList = await reqJson(baseUrl, 'GET', '/api/admin/users', { jar: superJar })
  assert.equal(usersList.status, 200)
  assert.equal(usersList.text.includes('password_hash'), false)
  assert.equal(usersList.text.includes('StrongPassword!2026'), false)

  // 4. Test RBAC enforcement for Viewer & Content Admin
  const viewerJar: ClientCookieJar = { cookie: '', csrfToken: '' }
  const viewerLogin = await reqJson(baseUrl, 'POST', '/api/admin/auth/login', {
    jar: viewerJar,
    body: { email: 'viewer@smrikaam.com', password: 'ViewerPass!2026' }
  })
  assert.equal(viewerLogin.status, 200)

  const viewerDash = await reqJson(baseUrl, 'GET', '/api/admin/dashboard', { jar: viewerJar })
  assert.equal(viewerDash.status, 200)

  const viewerWriteBlocked = await reqJson(baseUrl, 'POST', '/api/admin/pages', {
    jar: viewerJar,
    body: { title: 'Should Fail' }
  })
  assert.equal(viewerWriteBlocked.status, 403)

  const contentJar: ClientCookieJar = { cookie: '', csrfToken: '' }
  const contentLogin = await reqJson(baseUrl, 'POST', '/api/admin/auth/login', {
    jar: contentJar,
    body: { email: 'content@smrikaam.com', password: 'ContentPass!2026' }
  })
  assert.equal(contentLogin.status, 200)

  const contentUsersBlocked = await reqJson(baseUrl, 'GET', '/api/admin/users', { jar: contentJar })
  assert.equal(contentUsersBlocked.status, 403)

  // 5. Pages, Page Builder, Draft/Published separation & Public integration + Cache ETag
  const boot1 = await reqJson(baseUrl, 'GET', '/api/public/bootstrap')
  assert.equal(boot1.status, 200)
  const initialEtag = boot1.headers.etag
  assert.ok(initialEtag)

  const createPage = await reqJson(baseUrl, 'POST', '/api/admin/pages', {
    jar: contentJar,
    body: {
      title: 'About SMRIKAAM Workforce',
      slug: 'about-us',
      description: 'Our Coimbatore recruitment hub',
      status: 'draft',
      sections: [
        {
          sectionKey: 'intro',
          sectionType: 'rich_text',
          title: 'About Us',
          content: { richText: '<p>Trusted staffing partner</p><script>alert(1)</script>' },
          isVisible: true
        }
      ]
    }
  })
  assert.equal(createPage.status, 201)
  const pageId = Number(createPage.json.id)

  // Draft page is NOT publicly visible
  const draftPublic = await reqJson(baseUrl, 'GET', '/api/public/pages/about-us')
  assert.equal(draftPublic.json.notFound, true)

  // Draft preview works for authenticated admin, fails for unauthenticated
  const unauthPreview = await reqJson(baseUrl, 'GET', '/api/public/pages/about-us?preview=1')
  assert.equal(unauthPreview.status, 403)
  const adminPreview = await reqJson(baseUrl, 'GET', '/api/public/pages/about-us?preview=1', { jar: contentJar })
  assert.equal(adminPreview.status, 200)
  assert.equal((adminPreview.json.page as { slug: string }).slug, 'about-us')

  // Publish page -> public page updates & cache ETag invalidates
  const publishPage = await reqJson(baseUrl, 'POST', `/api/admin/pages/${pageId}/publish`, { jar: contentJar })
  assert.equal(publishPage.status, 200)

  const livePage = await reqJson(baseUrl, 'GET', '/api/public/pages/about-us')
  assert.equal(livePage.status, 200)
  assert.equal((livePage.json.page as { title: string }).title, 'About SMRIKAAM Workforce')
  const sections = livePage.json.sections as Array<{ content: { richText: string } }>
  assert.equal(sections[0].content.richText.includes('<script>'), false)

  const boot2 = await reqJson(baseUrl, 'GET', '/api/public/bootstrap')
  assert.notEqual(boot2.headers.etag, initialEtag)

  // Dynamic sitemap includes published custom page
  const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`)
  const sitemapText = await sitemapRes.text()
  assert.ok(sitemapText.includes('/about-us'))

  // 6. Media upload validation (PNG succeeds, SVG rejected, path never exposed)
  const fd = new FormData()
  fd.append('category', 'banners')
  fd.append('altText', 'Test Banner')
  fd.append('file', new Blob([TINY_PNG], { type: 'image/png' }), 'banner.png')
  const uploadRes = await fetch(`${baseUrl}/api/admin/media/upload`, {
    method: 'POST',
    headers: { Cookie: contentJar.cookie, 'X-CSRF-Token': contentJar.csrfToken },
    body: fd
  })
  assert.equal(uploadRes.status, 201)
  const uploadJson = (await uploadRes.json()) as { asset: { id: number; publicUrl: string; width: number; height: number } }
  assert.equal(uploadJson.asset.width, 1)
  assert.equal(uploadJson.asset.height, 1)
  assert.equal(JSON.stringify(uploadJson).includes(tmpDir), false)
  assert.equal(JSON.stringify(uploadJson).includes('stored_filename'), false)

  const badFd = new FormData()
  badFd.append('file', new Blob(['<svg onload=alert(1)></svg>'], { type: 'image/svg+xml' }), 'evil.svg')
  const badUploadRes = await fetch(`${baseUrl}/api/admin/media/upload`, {
    method: 'POST',
    headers: { Cookie: contentJar.cookie, 'X-CSRF-Token': contentJar.csrfToken },
    body: badFd
  })
  assert.equal(badUploadRes.status, 400)

  // 7. Blog creation + XSS sanitization + publishing
  const createBlog = await reqJson(baseUrl, 'POST', '/api/admin/blog/posts', {
    jar: contentJar,
    body: {
      title: 'Hiring AI Engineers in Coimbatore',
      excerpt: 'How technical screening speeds up AI hiring.',
      contentHtml: '<p>Clean insight</p><script>stealCookies()</script>',
      status: 'published'
    }
  })
  assert.equal(createBlog.status, 201)
  const publicBlog = await reqJson(baseUrl, 'GET', '/api/public/blog/hiring-ai-engineers-in-coimbatore')
  assert.equal(publicBlog.status, 200)
  assert.equal((publicBlog.json.post as { contentHtml: string }).contentHtml.includes('<script>'), false)

  // 8. Public Enquiry submission -> Admin workflow & CSV export
  const submitEnq = await reqJson(baseUrl, 'POST', '/api/public/enquiries', {
    body: {
      fullName: '=CMD|Anand',
      companyName: 'Acme Tech',
      email: 'anand@acme.com',
      phone: '+91 9876543210',
      hiringModel: 'Permanent Placement',
      positions: '3-5'
    }
  })
  assert.equal(submitEnq.status, 201)
  assert.ok(String(submitEnq.json.referenceId).startsWith('ENQ-'))

  const csvRes = await fetch(`${baseUrl}/api/admin/enquiries/export`, {
    headers: { Cookie: superJar.cookie }
  })
  assert.equal(csvRes.status, 200)
  const csvText = await csvRes.text()
  assert.ok(csvText.includes("'=CMD|Anand"))

  // 9. Password reset revokes target admin's active session & logout revokes current session
  const resetRes = await reqJson(baseUrl, 'POST', `/api/admin/users/${createViewer.json.id}/reset-password`, {
    jar: superJar,
    body: { newPassword: 'NewViewerPass!2026' }
  })
  assert.equal(resetRes.status, 200)

  const viewerRevoked = await reqJson(baseUrl, 'GET', '/api/admin/dashboard', { jar: viewerJar })
  assert.equal(viewerRevoked.status, 401)

  const logoutRes = await reqJson(baseUrl, 'POST', '/api/admin/auth/logout', { jar: superJar })
  assert.equal(logoutRes.status, 200)
  const afterLogout = await reqJson(baseUrl, 'GET', '/api/admin/auth/me', { jar: superJar })
  assert.equal(afterLogout.status, 401)
})
