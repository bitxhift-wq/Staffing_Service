const rawBase =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
    ? String(import.meta.env.VITE_API_BASE_URL)
    : ''

const API_BASE_URL = rawBase.trim().replace(/\/+$/, '')

/**
 * Returns the configured backend API base URL (e.g. `https://api.smrikaamworkforce.com`),
 * or an empty string when using same-origin / Vite dev proxy routing.
 */
export function getApiBaseUrl(): string {
  return API_BASE_URL
}

/**
 * Resolves a relative API or backend-hosted media path against `VITE_API_BASE_URL`.
 * Leaves absolute `http(s)://` URLs unchanged.
 */
export function apiUrl(path: string): string {
  if (!path) return API_BASE_URL || ''
  if (/^https?:\/\//i.test(path)) return path
  const normalized = path.startsWith('/') ? path : `/${path}`
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized
}
