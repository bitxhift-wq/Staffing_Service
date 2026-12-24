import type { CorsOptions } from 'cors'
import { env } from './env.js'

export function buildCorsOptions(allowedOrigins: string[] = env.allowedOrigins): CorsOptions {
  const allowSet = new Set(allowedOrigins.map((o) => o.replace(/\/+$/, '')))

  return {
    origin(origin, callback) {
      // Allow non-browser / server-to-server requests with no Origin header
      if (!origin) {
        callback(null, true)
        return
      }
      const normalized = origin.replace(/\/+$/, '')
      if (allowSet.has(normalized)) {
        callback(null, true)
        return
      }
      const err = new Error('Origin not allowed by CORS policy') as Error & { statusCode?: number; code?: string }
      err.statusCode = 403
      err.code = 'CORS_FORBIDDEN'
      callback(err)
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept', 'X-CSRF-Token', 'X-Request-Id'],
    maxAge: 600
  }
}
