import { apiUrl } from './apiUrl'

let currentCsrfToken = ''

export function setCsrfToken(token: string) {
  currentCsrfToken = token || ''
}

export function getCsrfToken(): string {
  return currentCsrfToken
}

export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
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
    const msg = typeof parsed.error === 'string' ? parsed.error : `Request failed (${res.status})`
    const code = typeof parsed.code === 'string' ? parsed.code : undefined
    throw new ApiError(msg, res.status, code)
  }

  return parsed as T
}
