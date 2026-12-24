import { apiUrl } from './apiUrl'

let currentCsrfToken = ''

export function setCsrfToken(token: string) {
  currentCsrfToken = token || ''
}

export function getCsrfToken(): string {
  return currentCsrfToken
}

export interface ApiErrorDetail {
  path: string
  message: string
}

export class ApiError extends Error {
  status: number
  code?: string
  details?: ApiErrorDetail[]
  constructor(message: string, status: number, code?: string, details?: ApiErrorDetail[]) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase()
  const headers = new Headers(init.headers || {})

  if (!(init.body instanceof FormData) && !headers.has('Content-Type') && method !== 'GET' && method !== 'HEAD') {
    headers.set('Content-Type', 'application/json')
  }
  headers.set('Accept', 'application/json')

  if (method !== 'GET' && method !== 'HEAD' && currentCsrfToken) {
    headers.set('X-CSRF-Token', currentCsrfToken)
  }

  const res = await fetch(apiUrl(url), {
    ...init,
    headers,
    credentials: 'include'
  })

  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = {}
    }
  }

  if (!res.ok) {
    const baseMsg = typeof parsed.error === 'string' ? parsed.error : `Request failed (${res.status})`
    const code = typeof parsed.code === 'string' ? parsed.code : undefined
    const details = Array.isArray(parsed.details)
      ? (parsed.details as Array<Record<string, unknown>>)
          .filter((d) => d && typeof d.message === 'string')
          .map((d) => ({
            path: typeof d.path === 'string' ? d.path : '',
            message: String(d.message)
          }))
      : undefined

    let msg = baseMsg
    if (details && details.length > 0) {
      const formatted = details
        .map((d) => (d.path ? `${d.path}: ${d.message}` : d.message))
        .join(' | ')
      msg = `${baseMsg} ${formatted}`
    }

    throw new ApiError(msg, res.status, code, details)
  }

  return parsed as T
}
