import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import {
  fetchFrappePrivateFile,
  isFrappeConfigured,
  parseFrappeApiResponse,
  submitCandidateApplicationToFrappe
} from '../src/utils/frappeClient.js'

describe('Frappe CRM client (mocked)', () => {
  const baseCfg = {
    baseUrl: 'https://smrikaam-crm.nvi.frappe.cloud',
    apiKey: 'mock-key-12345',
    apiSecret: 'mock-secret-67890',
    candidateAppPath: '/api/method/crm.api.candidate_application.submit_application',
    timeoutMs: 5000,
    maxRetries: 2
  }

  it('detects missing credentials cleanly', () => {
    expect(isFrappeConfigured({ ...baseCfg, apiSecret: '' })).toBe(false)
    expect(isFrappeConfigured(baseCfg)).toBe(true)
  })

  it('parses Frappe nested message envelopes and reference IDs', () => {
    const ok = parseFrappeApiResponse(
      200,
      JSON.stringify({
        message: {
          status: 'success',
          message: 'Application received',
          application_id: 'APP-2026-0001',
          file_url: '/private/files/resume.pdf'
        }
      })
    )
    expect(ok.ok).toBe(true)
    expect(ok.referenceId).toBe('APP-2026-0001')
    expect(ok.fileUrl).toBe('/private/files/resume.pdf')

    const err = parseFrappeApiResponse(
      200,
      JSON.stringify({
        message: { status: 'error', error_code: 'DUPLICATE', message: 'Already applied' }
      })
    )
    expect(err.ok).toBe(false)
    expect(err.errorCode).toBe('DUPLICATE')
  })

  it('submits multipart candidate + resume with token Authorization header', async () => {
    let seenAuth = ''
    let seenBody: FormData | null = null
    const mockFetch: typeof fetch = async (_url, init) => {
      seenAuth = String((init?.headers as Record<string, string>)?.Authorization || '')
      seenBody = init?.body as FormData
      return new Response(
        JSON.stringify({
          message: { status: 'success', application_id: 'APP-101', file_url: '/private/files/cv.pdf' }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }

    const res = await submitCandidateApplicationToFrappe(
      {
        fullName: 'Test Candidate',
        email: 'candidate@example.com',
        phone: '+919876543210',
        experience: '3 Years',
        applyingJob: 'Backend Engineer'
      },
      { originalFilename: 'cv.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-test') },
      { ...baseCfg, fetchImpl: mockFetch }
    )

    expect(res.ok).toBe(true)
    expect(res.referenceId).toBe('APP-101')
    expect(res.fileUrl).toBe('/private/files/cv.pdf')
    expect(res.attempts).toBe(1)
    expect(seenAuth).toBe('token mock-key-12345:mock-secret-67890')
    expect(seenBody?.get('applicant_name')).toBe('Test Candidate')
    expect(seenBody?.get('email')).toBe('candidate@example.com')
    expect(seenBody?.get('resume')).toBeTruthy()
  })

  it('retries transient 503 responses and succeeds on retry', async () => {
    let calls = 0
    const mockFetch: typeof fetch = async () => {
      calls++
      if (calls === 1) return new Response('Temporary outage', { status: 503 })
      return new Response(
        JSON.stringify({ message: { status: 'success', application_id: 'APP-RETRY-1' } }),
        { status: 200 }
      )
    }

    const res = await submitCandidateApplicationToFrappe(
      { fullName: 'Retry User', email: 'retry@example.com', phone: '9999999999' },
      null,
      { ...baseCfg, fetchImpl: mockFetch }
    )

    expect(res.ok).toBe(true)
    expect(calls).toBe(2)
    expect(res.attempts).toBe(2)
  })

  it('does NOT retry 4xx client errors and redacts secrets from error messages', async () => {
    let calls = 0
    const mockFetch: typeof fetch = async () => {
      calls++
      return new Response(
        JSON.stringify({ message: { status: 'error', message: 'Bad auth mock-secret-67890' } }),
        { status: 403 }
      )
    }

    const res = await submitCandidateApplicationToFrappe(
      { fullName: 'Auth Fail', email: 'fail@example.com', phone: '9999999999' },
      null,
      { ...baseCfg, fetchImpl: mockFetch }
    )

    expect(res.ok).toBe(false)
    expect(calls).toBe(1)
    expect(res.message).not.toContain('mock-secret-67890')
    expect(res.message).toContain('[REDACTED]')
  })

  it('fetches private resume attachments with server token and rejects invalid paths', async () => {
    const mockFetch: typeof fetch = async (_url, init) => {
      expect((init?.headers as Record<string, string>)?.Authorization).toBe('token mock-key-12345:mock-secret-67890')
      return new Response(Buffer.from('%PDF-private'), { status: 200 })
    }

    const data = await fetchFrappePrivateFile('/private/files/cv.pdf', { ...baseCfg, fetchImpl: mockFetch })
    expect(data.toString()).toBe('%PDF-private')
    await expect(fetchFrappePrivateFile('https://evil.example.com/steal', { ...baseCfg, fetchImpl: mockFetch })).rejects.toThrow()
  })

  it('protects POST /api/admin/applications/:id/crm-sync with 401 when unauthenticated', async () => {
    const app = createApp()
    const res = await request(app).post('/api/admin/applications/00000000-0000-0000-0000-000000000000/crm-sync')
    expect(res.status).toBe(401)
  })
})
