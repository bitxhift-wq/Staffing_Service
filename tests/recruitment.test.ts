import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { initDatabase } from '../server/db.ts'
import { createCmsHandler } from '../server/app.ts'

const FAKE_PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF')

interface Jar {
  cookie: string
  csrfToken: string
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  opts: { body?: unknown; jar?: Jar } = {}
) {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.jar?.cookie) headers.Cookie = opts.jar.cookie
  if (opts.jar?.csrfToken && method !== 'GET' && method !== 'HEAD') {
    headers['X-CSRF-Token'] = opts.jar.csrfToken
  }
  let payload: string | undefined
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(opts.body)
  }
  const res = await fetch(`${baseUrl}${urlPath}`, { method, headers, body: payload })
  const setCookie = res.headers.get('set-cookie')
  if (setCookie && opts.jar) {
    const pair = setCookie.split(';')[0]
    opts.jar.cookie = pair.endsWith('=') ? '' : pair
  }
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = JSON.parse(text)
  } catch {
    json = {}
  }
  if (typeof json.csrfToken === 'string' && opts.jar) opts.jar.csrfToken = json.csrfToken
  return { status: res.status, json, text }
}

test('Recruitment end-to-end: Recruitment Admin RBAC, Job workflow, Careers filters, Application & private resume download', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smrikaam-recruit-test-'))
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
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`

  t.after(() => {
    server.close()
    ctx.db.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  // 1. Setup Super Admin & create Recruitment Admin
  const superJar: Jar = { cookie: '', csrfToken: '' }
  const setup = await reqJson(baseUrl, 'POST', '/api/admin/auth/setup', {
    jar: superJar,
    body: { fullName: 'Super Admin', email: 'super@smrikaam.com', password: 'SuperPassword!2026' }
  })
  assert.equal(setup.status, 201)

  const rolesRes = await reqJson(baseUrl, 'GET', '/api/admin/roles', { jar: superJar })
  const roles = rolesRes.json.roles as Array<{ id: number; slug: string }>
  const recruitRole = roles.find((r) => r.slug === 'recruitment_admin')!
  assert.ok(recruitRole, 'recruitment_admin role must exist')

  const createRecruiter = await reqJson(baseUrl, 'POST', '/api/admin/users', {
    jar: superJar,
    body: {
      fullName: 'Recruitment Lead',
      email: 'recruiter@smrikaam.com',
      password: 'RecruiterPassword!2026',
      roleId: recruitRole.id
    }
  })
  assert.equal(createRecruiter.status, 201)

  const recJar: Jar = { cookie: '', csrfToken: '' }
  const recLogin = await reqJson(baseUrl, 'POST', '/api/admin/auth/login', {
    jar: recJar,
    body: { email: 'recruiter@smrikaam.com', password: 'RecruiterPassword!2026' }
  })
  assert.equal(recLogin.status, 200)

  // Recruitment Admin cannot access User Management (RBAC check)
  const blockedUsers = await reqJson(baseUrl, 'GET', '/api/admin/users', { jar: recJar })
  assert.equal(blockedUsers.status, 403)

  // 2. Recruitment Admin creates draft job
  const createDraft = await reqJson(baseUrl, 'POST', '/api/admin/jobs', {
    jar: recJar,
    body: {
      title: 'Senior Data Engineer',
      slug: 'data-engineer',
      clientName: 'Secret Fortune 500 Client',
      isClientConfidential: true,
      industry: 'IT & Technology',
      jobFunction: 'Engineering & Technical',
      location: 'Coimbatore',
      country: 'India',
      employmentType: 'Full-time',
      experienceMin: 4,
      experienceMax: 8,
      skills: ['Python', 'Spark', 'SQL', 'Snowflake'],
      summary: 'Build scalable lakehouse pipelines.',
      descriptionHtml: '<p>Lead modern data engineering.</p><script>alert(1)</script>',
      status: 'draft'
    }
  })
  assert.equal(createDraft.status, 201)
  const jobId = Number(createDraft.json.id)

  // Draft job is NOT public
  const pubEmpty = await reqJson(baseUrl, 'GET', '/api/public/jobs')
  assert.equal(pubEmpty.json.total, 0)

  // Draft job preview works for authenticated recruiter, blocked for anonymous
  assert.equal((await reqJson(baseUrl, 'GET', '/api/public/jobs/data-engineer?preview=1')).status, 403)
  assert.equal((await reqJson(baseUrl, 'GET', '/api/public/jobs/data-engineer?preview=1', { jar: recJar })).status, 200)

  // 3. Publish job -> appears on public Careers API, filters work, confidential client hidden, XSS stripped
  const pubRes = await reqJson(baseUrl, 'POST', `/api/admin/jobs/${jobId}/status`, {
    jar: recJar,
    body: { status: 'published' }
  })
  assert.equal(pubRes.status, 200)

  const listPub = await reqJson(baseUrl, 'GET', '/api/public/jobs?q=Snowflake&location=Coimbatore&industry=IT%20%26%20Technology&experience=5%E2%80%938%20Years')
  assert.equal(listPub.status, 200)
  assert.equal(listPub.json.total, 1)

  const detail = await reqJson(baseUrl, 'GET', '/api/public/jobs/data-engineer')
  assert.equal(detail.status, 200)
  const jobObj = detail.json.job as { clientName: string; descriptionHtml: string }
  assert.equal(jobObj.clientName, 'Confidential Client')
  assert.equal(jobObj.descriptionHtml.includes('<script>'), false)

  // Sitemap contains /careers/data-engineer
  const sitemapText = await (await fetch(`${baseUrl}/sitemap.xml`)).text()
  assert.ok(sitemapText.includes('/careers/data-engineer'))

  // 4. Candidate applies with PDF resume
  const fd = new FormData()
  fd.append('jobId', String(jobId))
  fd.append('jobSlug', 'data-engineer')
  fd.append('fullName', 'Priya Nair')
  fd.append('email', 'priya@example.com')
  fd.append('phone', '+91 9876543210')
  fd.append('currentLocation', 'Coimbatore')
  fd.append('totalExperience', '6 Years')
  fd.append('noticePeriod', '30 Days')
  fd.append('consentPrivacy', 'true')
  fd.append('resume', new Blob([FAKE_PDF], { type: 'application/pdf' }), 'priya-resume.pdf')

  const applyRes = await fetch(`${baseUrl}/api/public/jobs/apply`, { method: 'POST', body: fd })
  assert.equal(applyRes.status, 201)
  const applyJson = (await applyRes.json()) as { applicationRef: string }
  assert.ok(applyJson.applicationRef.startsWith('APP-'))

  // 5. Reject invalid resume file
  const badFd = new FormData()
  badFd.append('fullName', 'Bad Upload')
  badFd.append('email', 'bad@example.com')
  badFd.append('phone', '+91 9000000000')
  badFd.append('currentLocation', 'Chennai')
  badFd.append('totalExperience', '2 Years')
  badFd.append('consentPrivacy', 'true')
  badFd.append('resume', new Blob(['not a pdf'], { type: 'application/pdf' }), 'fake.pdf')
  assert.equal((await fetch(`${baseUrl}/api/public/jobs/apply`, { method: 'POST', body: badFd })).status, 400)

  // 6. Application visible in Admin CMS, recruiter updates status & downloads resume privately
  const appsRes = await reqJson(baseUrl, 'GET', '/api/admin/applications', { jar: recJar })
  assert.equal(appsRes.status, 200)
  const apps = appsRes.json.applications as Array<{ id: number; resumePublicId: string; status: string }>
  assert.equal(apps.length, 1)
  assert.equal(apps[0].status, 'New')

  // Unauthenticated download of resume is blocked (401)
  assert.equal((await fetch(`${baseUrl}/api/admin/resumes/${apps[0].resumePublicId}/download`)).status, 401)

  // Authenticated recruiter download succeeds
  const dlRes = await fetch(`${baseUrl}/api/admin/resumes/${apps[0].resumePublicId}/download`, {
    headers: { Cookie: recJar.cookie }
  })
  assert.equal(dlRes.status, 200)
  assert.ok((dlRes.headers.get('content-disposition') || '').includes('attachment'))

  // Recruiter updates application status to Shortlisted with internal note
  const updApp = await reqJson(baseUrl, 'PUT', `/api/admin/applications/${apps[0].id}`, {
    jar: recJar,
    body: { status: 'Shortlisted', appendNote: 'Strong Snowflake & Spark background.' }
  })
  assert.equal(updApp.status, 200)

  // Duplicate job creates a draft clone cleanly
  const dupRes = await reqJson(baseUrl, 'POST', `/api/admin/jobs/${jobId}/duplicate`, { jar: recJar })
  assert.equal(dupRes.status, 201)

  // Close job -> disappears from public Careers API immediately
  const closeRes = await reqJson(baseUrl, 'POST', `/api/admin/jobs/${jobId}/status`, {
    jar: recJar,
    body: { status: 'closed' }
  })
  assert.equal(closeRes.status, 200)
  const afterClose = await reqJson(baseUrl, 'GET', '/api/public/jobs')
  assert.equal(afterClose.json.total, 0)

  // Archive job -> status persisted in DB as archived
  const archiveRes = await reqJson(baseUrl, 'POST', `/api/admin/jobs/${jobId}/status`, {
    jar: recJar,
    body: { status: 'archived' }
  })
  assert.equal(archiveRes.status, 200)
  const archivedDetail = await reqJson(baseUrl, 'GET', `/api/admin/jobs/${jobId}`, { jar: recJar })
  assert.equal((archivedDetail.json.job as { status: string }).status, 'archived')

  // Decimal and 0-year experience range regression checks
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
    const r = await reqJson(baseUrl, 'POST', '/api/admin/jobs', {
      jar: recJar,
      body: {
        title: `Experience Test ${min} to ${max}`,
        location: 'Coimbatore',
        experienceMin: min,
        experienceMax: max,
        status: 'draft'
      }
    })
    assert.equal(r.status, 201, `Expected 201 for range ${min}-${max}`)
    const fetched = await reqJson(baseUrl, 'GET', `/api/admin/jobs/${Number(r.json.id)}`, { jar: recJar })
    const job = fetched.json.job as { experienceMin: number; experienceMax: number; experienceLabel: string }
    assert.equal(job.experienceMin, min)
    assert.equal(job.experienceMax, max)
    assert.equal(job.experienceLabel, expectedLabel)
  }

  // Reject negative and inverted experience ranges
  const invalidNeg = await reqJson(baseUrl, 'POST', '/api/admin/jobs', {
    jar: recJar,
    body: { title: 'Invalid Neg Exp', location: 'Coimbatore', experienceMin: -0.5, experienceMax: 1 }
  })
  assert.equal(invalidNeg.status, 400)

  const invalidOrder = await reqJson(baseUrl, 'POST', '/api/admin/jobs', {
    jar: recJar,
    body: { title: 'Invalid Order Exp', location: 'Coimbatore', experienceMin: 2, experienceMax: 0 }
  })
  assert.equal(invalidOrder.status, 400)
})
