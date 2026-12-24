import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { setPoolForTests } from '../src/config/database.js'
import { env } from '../src/config/env.js'
import { SubmitApplicationSchema } from '../src/modules/applications/applications.routes.js'
import { SubmitEnquirySchema } from '../src/modules/enquiries/enquiries.routes.js'

interface RecordedQuery {
  text: string
  params: unknown[]
}

function createMockPool() {
  const queries: RecordedQuery[] = []

  const runQuery = async (text: string, params: unknown[] = []) => {
    queries.push({ text, params })
    if (/INSERT INTO enquiries/i.test(text)) {
      return {
        rows: [{ id: '11111111-1111-4111-8111-111111111111', status: 'new', created_at: new Date('2026-12-24T12:00:00Z') }]
      }
    }
    if (/INSERT INTO candidates/i.test(text)) {
      return { rows: [{ id: '22222222-2222-4222-8222-222222222222' }] }
    }
    if (/INSERT INTO resumes/i.test(text)) {
      return { rows: [{ id: '33333333-3333-4333-8333-333333333333' }] }
    }
    if (/INSERT INTO applications/i.test(text)) {
      return {
        rows: [{ id: '44444444-4444-4444-8444-444444444444', status: 'new', created_at: new Date('2026-12-24T12:00:00Z') }]
      }
    }
    return { rows: [] }
  }

  const mockClient = {
    query: runQuery,
    release: () => {}
  }

  const mockPool = {
    query: runQuery,
    connect: async () => mockClient,
    end: async () => {}
  }

  return { mockPool: mockPool as never, queries }
}

describe('Candidate application schema & field alignment', () => {
  it('accepts canonical fields and preserves all extended metadata', () => {
    const parsed = SubmitApplicationSchema.parse({
      fullName: 'Priya Sharma',
      email: 'priya@example.com',
      phone: '+919876543210',
      location: 'Coimbatore',
      experience: '5 Years',
      preferredFunction: 'Engineering',
      preferredIndustry: 'IT & Technology',
      currentEmployer: 'Acme Corp',
      currentCtc: '12 LPA',
      expectedCtc: '16 LPA',
      noticePeriod: '30 days',
      linkedinUrl: 'https://linkedin.com/in/priya',
      coverNote: 'Excited to apply',
      consentPrivacy: 'true',
      jobId: '',
      jobSlug: ''
    })

    expect(parsed.location).toBe('Coimbatore')
    expect(parsed.experience).toBe('5 Years')
    expect(parsed.coverNote).toBe('Excited to apply')
    expect(parsed.preferredFunction).toBe('Engineering')
    expect(parsed.preferredIndustry).toBe('IT & Technology')
    expect(parsed.currentEmployer).toBe('Acme Corp')
    expect(parsed.currentCtc).toBe('12 LPA')
    expect(parsed.expectedCtc).toBe('16 LPA')
    expect(parsed.noticePeriod).toBe('30 days')
    expect(parsed.consentPrivacy).toBe(true)
    expect(parsed.jobId).toBeUndefined()
    expect(parsed.jobSlug).toBeUndefined()
  })

  it('accepts legacy alias names (currentLocation, totalExperience, coverLetter)', () => {
    const parsed = SubmitApplicationSchema.parse({
      fullName: 'Arun Kumar',
      email: 'arun@example.com',
      currentLocation: 'Chennai',
      totalExperience: '3 Years',
      coverLetter: 'Legacy payload note',
      consentPrivacy: 'true'
    })

    expect(parsed.location).toBe('Chennai')
    expect(parsed.experience).toBe('3 Years')
    expect(parsed.coverNote).toBe('Legacy payload note')
  })

  it('rejects invalid linkedinUrl and malformed jobId', () => {
    expect(() =>
      SubmitApplicationSchema.parse({
        fullName: 'Bad Url',
        email: 'bad@example.com',
        linkedinUrl: 'javascript:alert(1)'
      })
    ).toThrow()

    expect(() =>
      SubmitApplicationSchema.parse({
        fullName: 'Bad Job',
        email: 'bad@example.com',
        jobId: 'not-a-uuid'
      })
    ).toThrow()
  })
})

describe('Public enquiries schema', () => {
  it('validates and normalizes shortlist enquiry payload', () => {
    const parsed = SubmitEnquirySchema.parse({
      fullName: 'Karthik Raj',
      companyName: 'Smrikaam Client',
      email: 'karthik@company.com',
      phone: '+919876500000',
      hiringModel: 'Permanent Placement',
      requiredSkills: 'Node.js, PostgreSQL',
      positions: 3,
      details: 'Need senior engineers in 30 days'
    })

    expect(parsed.positions).toBe('3')
    expect(parsed.source).toBe('shortlist_form')
  })

  it('rejects missing name and invalid email', () => {
    expect(() => SubmitEnquirySchema.parse({ fullName: 'A', email: 'bad' })).toThrow()
  })
})

describe('HTTP integration flows (mocked DB — no production writes)', () => {
  let prevResumesDir: string
  let tmpDir: string

  beforeEach(async () => {
    prevResumesDir = env.LOCAL_RESUMES_DIR
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smrikaam-apply-test-'))
    env.LOCAL_RESUMES_DIR = tmpDir
  })

  afterEach(async () => {
    setPoolForTests(null)
    env.LOCAL_RESUMES_DIR = prevResumesDir
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('POST /api/public/jobs/apply accepts multipart PDF resume and persists all fields without Frappe sync', async () => {
    const { mockPool, queries } = createMockPool()
    setPoolForTests(mockPool)
    const app = createApp()

    const res = await request(app)
      .post('/api/public/jobs/apply')
      .field('fullName', 'Priya Sharma')
      .field('email', 'Priya@Example.com')
      .field('phone', '+919876543210')
      .field('location', 'Coimbatore')
      .field('experience', '5 Years')
      .field('preferredFunction', 'Engineering')
      .field('preferredIndustry', 'IT & Technology')
      .field('currentEmployer', 'Acme Corp')
      .field('currentCtc', '12 LPA')
      .field('expectedCtc', '16 LPA')
      .field('noticePeriod', '30 days')
      .field('linkedinUrl', 'https://linkedin.com/in/priya')
      .field('coverNote', 'Interested in the backend role')
      .field('consentPrivacy', 'true')
      .attach('resume', Buffer.from('%PDF-1.4 mock resume content'), {
        filename: 'priya-resume.pdf',
        contentType: 'application/pdf'
      })

    expect(res.status).toBe(201)
    expect(res.body.applicationId).toBe('44444444-4444-4444-8444-444444444444')
    expect(res.body.applicationRef).toBe('44444444-4444-4444-8444-444444444444')
    expect(res.body.crmSyncStatus).toBe('not_applicable')

    const appInsert = queries.find((q) => /INSERT INTO applications/i.test(q.text))
    expect(appInsert).toBeDefined()
    expect(appInsert?.params).toContain('Coimbatore')
    expect(appInsert?.params).toContain('5 Years')
    expect(appInsert?.params).toContain('Interested in the backend role')
    expect(appInsert?.params).toContain('Engineering')
    expect(appInsert?.params).toContain('IT & Technology')
    expect(appInsert?.params).toContain('Acme Corp')
    expect(appInsert?.params).toContain('12 LPA')
    expect(appInsert?.params).toContain('16 LPA')
    expect(appInsert?.params).toContain('30 days')
    expect(appInsert?.params).toContain(true)
  })

  it('POST /api/public/enquiries validates and persists enquiry in PostgreSQL', async () => {
    const { mockPool, queries } = createMockPool()
    setPoolForTests(mockPool)
    const app = createApp()

    const bad = await request(app).post('/api/public/enquiries').send({ fullName: 'X', email: 'not-email' })
    expect(bad.status).toBe(400)

    const ok = await request(app).post('/api/public/enquiries').send({
      fullName: 'Karthik Raj',
      companyName: 'Test Industries',
      email: 'Karthik@Test.com',
      phone: '+919876543210',
      hiringModel: 'Permanent Placement',
      requiredSkills: 'React, Node.js',
      positions: '2',
      details: 'Urgent hiring requirement',
      source: 'shortlist_form'
    })

    expect(ok.status).toBe(201)
    expect(ok.body.enquiryId).toBe('11111111-1111-4111-8111-111111111111')
    expect(ok.body.status).toBe('new')

    const insert = queries.find((q) => /INSERT INTO enquiries/i.test(q.text))
    expect(insert).toBeDefined()
    expect(insert?.params[2]).toBe('karthik@test.com')
    expect(insert?.params[5]).toBe('React, Node.js')
  })

  it('GET /api/admin/enquiries requires authentication', async () => {
    const app = createApp()
    const res = await request(app).get('/api/admin/enquiries')
    expect(res.status).toBe(401)
  })
})
