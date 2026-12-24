import { env } from '../config/env.js'
import { logger } from './logger.js'
import { sanitizeFilename } from './slug.js'

export interface FrappeClientConfig {
  baseUrl: string
  apiKey: string
  apiSecret: string
  candidateAppPath: string
  timeoutMs: number
  fetchImpl?: typeof fetch
  maxRetries?: number
}

export interface FrappeCandidatePayload {
  fullName: string
  email: string
  phone: string
  currentLocation?: string
  preferredFunction?: string
  preferredIndustry?: string
  experience?: string
  applyingJob?: string
  additionalInfo?: string
  sourceWebsite?: string
}

export interface FrappeResumeInput {
  originalFilename: string
  mimeType: string
  data: Buffer
}

export interface FrappeSyncResult {
  ok: boolean
  status: number
  referenceId?: string
  fileUrl?: string
  message: string
  errorCode?: string
  attempts: number
}

function getDefaultConfig(): FrappeClientConfig {
  return {
    baseUrl: env.FRAPPE_CRM_BASE_URL.trim().replace(/\/+$/, ''),
    apiKey: env.FRAPPE_API_KEY.trim(),
    apiSecret: env.FRAPPE_API_SECRET.trim(),
    candidateAppPath: env.FRAPPE_CANDIDATE_APP_PATH.trim() || '/api/method/crm.api.candidate_application.submit_application',
    timeoutMs: env.FRAPPE_TIMEOUT_MS,
    fetchImpl: fetch,
    maxRetries: 2
  }
}

export function isFrappeConfigured(cfg: FrappeClientConfig = getDefaultConfig()): boolean {
  if (!cfg.baseUrl || !cfg.apiKey || !cfg.apiSecret) return false
  if (env.isProduction && !/^https:\/\//i.test(cfg.baseUrl)) return false
  return true
}

function redactErrorMessage(msg: string, cfg: FrappeClientConfig): string {
  let out = msg || 'Frappe CRM request failed.'
  if (cfg.apiKey) out = out.split(cfg.apiKey).join('[REDACTED]')
  if (cfg.apiSecret) out = out.split(cfg.apiSecret).join('[REDACTED]')
  return out.slice(0, 400)
}

function buildAuthHeader(cfg: FrappeClientConfig): string {
  return `token ${cfg.apiKey}:${cfg.apiSecret}`
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Parses Frappe CRM JSON responses safely (handles both top-level and `{ message: { ... } }` envelopes).
 */
export function parseFrappeApiResponse(status: number, rawBody: string): Omit<FrappeSyncResult, 'attempts'> {
  let parsed: Record<string, unknown> | null = null
  if (rawBody) {
    try {
      const json = JSON.parse(rawBody)
      if (json && typeof json === 'object') parsed = json as Record<string, unknown>
    } catch {
      parsed = null
    }
  }

  const inner =
    parsed && parsed.message && typeof parsed.message === 'object'
      ? (parsed.message as Record<string, unknown>)
      : parsed

  const innerStatus = typeof inner?.status === 'string' ? inner.status : undefined
  const innerMessage = typeof inner?.message === 'string' ? inner.message : ''
  const errorCode = typeof inner?.error_code === 'string' ? inner.error_code : undefined
  const referenceId =
    typeof inner?.application_id === 'string'
      ? inner.application_id
      : typeof inner?.booking_reference === 'string'
        ? inner.booking_reference
        : typeof inner?.name === 'string'
          ? inner.name
          : undefined
  const fileUrl =
    typeof inner?.file_url === 'string'
      ? inner.file_url
      : typeof inner?.resume_url === 'string'
        ? inner.resume_url
        : undefined

  const isHttpOk = status >= 200 && status < 300
  if (isHttpOk && innerStatus !== 'error') {
    return {
      ok: true,
      status,
      referenceId,
      fileUrl,
      message: innerMessage || 'Synced to Frappe CRM.'
    }
  }

  return {
    ok: false,
    status,
    errorCode,
    message: innerMessage || `Frappe CRM returned HTTP ${status || 'network_error'}.`
  }
}

/**
 * Submits a candidate application (and optional private resume) to Frappe CRM from the backend.
 * Retries only on transient network errors or 5xx responses (never retries 4xx).
 */
export async function submitCandidateApplicationToFrappe(
  payload: FrappeCandidatePayload,
  resume?: FrappeResumeInput | null,
  overrideConfig?: Partial<FrappeClientConfig>
): Promise<FrappeSyncResult> {
  const cfg: FrappeClientConfig = { ...getDefaultConfig(), ...overrideConfig }
  if (!isFrappeConfigured(cfg)) {
    return {
      ok: false,
      status: 0,
      errorCode: 'FRAPPE_NOT_CONFIGURED',
      message: 'Frappe CRM credentials are not configured.',
      attempts: 0
    }
  }

  const infoParts: string[] = []
  if (payload.applyingJob?.trim()) infoParts.push(`Applying for: ${payload.applyingJob.trim()}`)
  if (payload.additionalInfo?.trim()) infoParts.push(payload.additionalInfo.trim())

  const url = `${cfg.baseUrl}${cfg.candidateAppPath.startsWith('/') ? '' : '/'}${cfg.candidateAppPath}`
  const fetchImpl = cfg.fetchImpl || fetch
  const maxRetries = Math.max(0, cfg.maxRetries ?? 2)

  let lastResult: FrappeSyncResult = {
    ok: false,
    status: 0,
    message: 'Frappe CRM request did not complete.',
    attempts: 0
  }

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    const fd = new FormData()
    fd.append('applicant_name', payload.fullName.trim())
    fd.append('email', payload.email.trim().toLowerCase())
    fd.append('phone', payload.phone.trim())
    fd.append('current_location', (payload.currentLocation || '').trim())
    fd.append('preferred_job_function', (payload.preferredFunction || '').trim())
    fd.append('preferred_industry', (payload.preferredIndustry || '').trim())
    fd.append('experience', (payload.experience || '').trim())
    fd.append('source_website', (payload.sourceWebsite || env.FRONTEND_URL).trim())
    if (infoParts.length > 0) {
      fd.append('additional_information', infoParts.join('\n\n').slice(0, 2000))
    }
    if (resume) {
      const safeName = sanitizeFilename(resume.originalFilename)
      const blob = new Blob([new Uint8Array(resume.data)], { type: resume.mimeType })
      fd.append('resume', blob, safeName)
    }

    try {
      const resp = await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            Authorization: buildAuthHeader(cfg)
          },
          body: fd
        },
        cfg.timeoutMs
      )

      const raw = await resp.text()
      const parsed = parseFrappeApiResponse(resp.status, raw)
      lastResult = {
        ...parsed,
        message: redactErrorMessage(parsed.message, cfg),
        attempts: attempt
      }

      if (parsed.ok) return lastResult
      // Never retry client 4xx errors (validation/duplicate/auth errors)
      if (resp.status >= 400 && resp.status < 500) {
        logger.warn('Frappe CRM rejected candidate application', {
          status: resp.status,
          errorCode: parsed.errorCode,
          attempts: attempt
        })
        return lastResult
      }
    } catch (err) {
      lastResult = {
        ok: false,
        status: 0,
        errorCode: 'FRAPPE_NETWORK_ERROR',
        message: redactErrorMessage((err as Error).message, cfg),
        attempts: attempt
      }
    }

    if (attempt <= maxRetries) {
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt))
    }
  }

  logger.warn('Frappe CRM sync failed after retries', {
    status: lastResult.status,
    errorCode: lastResult.errorCode,
    attempts: lastResult.attempts
  })
  return lastResult
}

/**
 * Fetches a private attachment binary from Frappe CRM using server-only token auth.
 * Used exclusively behind authenticated & RBAC-checked admin download endpoints.
 */
export async function fetchFrappePrivateFile(
  fileUrl: string,
  overrideConfig?: Partial<FrappeClientConfig>
): Promise<Buffer> {
  const cfg: FrappeClientConfig = { ...getDefaultConfig(), ...overrideConfig }
  if (!isFrappeConfigured(cfg)) {
    throw new Error('Frappe CRM credentials are not configured.')
  }
  const normalized = fileUrl.trim()
  if (
    !normalized ||
    normalized.includes('..') ||
    normalized.includes('\\') ||
    (!normalized.startsWith('/private/files/') && !normalized.startsWith('/files/'))
  ) {
    throw new Error('Invalid Frappe file path.')
  }
  const fetchImpl = cfg.fetchImpl || fetch
  const resp = await fetchWithTimeout(
    fetchImpl,
    `${cfg.baseUrl}${normalized}`,
    {
      method: 'GET',
      headers: {
        Authorization: buildAuthHeader(cfg)
      }
    },
    cfg.timeoutMs
  )
  if (!resp.ok) {
    throw new Error(`Failed to fetch private file from Frappe CRM (HTTP ${resp.status}).`)
  }
  return Buffer.from(await resp.arrayBuffer())
}
