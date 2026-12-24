import type { IncomingMessage, ServerResponse } from 'node:http'

export function getClientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for']
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64)
  }
  return (req.socket?.remoteAddress || '127.0.0.1').slice(0, 64)
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie || ''
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    try {
      out[k] = decodeURIComponent(v)
    } catch {
      out[k] = v
    }
  }
  return out
}

export function buildCookie(
  name: string,
  value: string,
  opts: {
    maxAgeSec?: number
    httpOnly?: boolean
    sameSite?: 'Lax' | 'Strict'
    secure?: boolean
    path?: string
    domain?: string
  } = {}
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`]
  parts.push(`Path=${opts.path || '/'}`)
  const domain = (opts.domain ?? process.env.CMS_COOKIE_DOMAIN ?? '').trim()
  if (domain) parts.push(`Domain=${domain}`)
  if (opts.maxAgeSec !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSec))}`)
  if (opts.httpOnly !== false) parts.push('HttpOnly')
  parts.push(`SameSite=${opts.sameSite || 'Lax'}`)
  if (opts.secure) parts.push('Secure')
  return parts.join('; ')
}

const DEFAULT_PROD_ORIGINS = ['https://smrikaamworkforce.com', 'https://www.smrikaamworkforce.com']
const DEFAULT_DEV_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173']

export function getAllowedCorsOrigins(): Set<string> {
  const raw = (process.env.CORS_ALLOWED_ORIGINS || '').trim()
  if (raw) {
    return new Set(
      raw
        .split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    )
  }
  const origins = [...DEFAULT_PROD_ORIGINS]
  if (process.env.NODE_ENV !== 'production') {
    origins.push(...DEFAULT_DEV_ORIGINS)
  }
  return new Set(origins)
}

/**
 * Applies strict allowlisted CORS headers when the request carries an Origin header.
 * Never returns wildcard `*` so credentialed session cookies remain protected.
 */
export function applyCorsHeaders(req: IncomingMessage, res: ServerResponse): { originPresent: boolean; allowed: boolean } {
  const originRaw = req.headers.origin
  if (!originRaw || typeof originRaw !== 'string') {
    return { originPresent: false, allowed: true }
  }
  const origin = originRaw.trim().replace(/\/+$/, '')
  const allowedOrigins = getAllowedCorsOrigins()
  const host = String(req.headers.host || '').trim()
  const sameOrigin = host && (origin === `https://${host}` || origin === `http://${host}`)

  res.setHeader('Vary', 'Origin')
  if (sameOrigin || allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, X-CSRF-Token')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    res.setHeader('Access-Control-Max-Age', '600')
    return { originPresent: true, allowed: true }
  }
  return { originPresent: true, allowed: false }
}

export function isHttpsRequest(req: IncomingMessage): boolean {
  const proto = req.headers['x-forwarded-proto']
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true
  }
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted)
}

export function setSecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
}

export function sendJson(
  res: ServerResponse,
  status: number,
  data: unknown,
  extraHeaders: Record<string, string | string[]> = {}
): void {
  setSecurityHeaders(res)
  const body = JSON.stringify(data)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v)
  }
  res.end(body)
}

export function sendError(
  res: ServerResponse,
  status: number,
  message: string,
  code?: string,
  extraHeaders: Record<string, string> = {}
): void {
  sendJson(res, status, { error: message, ...(code ? { code } : {}) }, extraHeaders)
}

export async function readRawBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let done = false

    req.on('data', (chunk: Buffer) => {
      if (done) return
      total += chunk.length
      if (total > maxBytes) {
        done = true
        reject(Object.assign(new Error('Request body too large.'), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      if (done) return
      done = true
      resolve(Buffer.concat(chunks))
    })

    req.on('error', (err) => {
      if (done) return
      done = true
      reject(err)
    })
  })
}

export async function readJsonBody<T = Record<string, unknown>>(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<T> {
  const buf = await readRawBody(req, maxBytes)
  if (buf.length === 0) return {} as T
  try {
    const parsed = JSON.parse(buf.toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Expected JSON object')
    }
    return parsed as T
  } catch {
    throw Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 })
  }
}

export interface MultipartFile {
  fieldName: string
  filename: string
  contentType: string
  data: Buffer
}

export interface ParsedMultipart {
  fields: Record<string, string>
  files: MultipartFile[]
}

export async function readMultipartFormData(req: IncomingMessage, maxBytes = 12 * 1024 * 1024): Promise<ParsedMultipart> {
  const ct = req.headers['content-type'] || ''
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(ct)
  if (!boundaryMatch) {
    throw Object.assign(new Error('Missing multipart boundary.'), { statusCode: 400 })
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2]
  const raw = await readRawBody(req, maxBytes)

  const fields: Record<string, string> = {}
  const files: MultipartFile[] = []

  const delim = Buffer.from(`--${boundary}`)
  let pos = raw.indexOf(delim)
  if (pos === -1) return { fields, files }

  while (pos !== -1) {
    const partStart = pos + delim.length
    if (raw[partStart] === 0x2d && raw[partStart + 1] === 0x2d) break

    const headerStart = raw[partStart] === 0x0d && raw[partStart + 1] === 0x0a ? partStart + 2 : partStart
    const headerEnd = raw.indexOf(Buffer.from('\r\n\r\n'), headerStart)
    if (headerEnd === -1) break

    const headerStr = raw.subarray(headerStart, headerEnd).toString('utf8')
    const bodyStart = headerEnd + 4
    const nextDelim = raw.indexOf(delim, bodyStart)
    if (nextDelim === -1) break

    let bodyEnd = nextDelim
    if (bodyEnd >= 2 && raw[bodyEnd - 2] === 0x0d && raw[bodyEnd - 1] === 0x0a) {
      bodyEnd -= 2
    }
    const body = raw.subarray(bodyStart, bodyEnd)

    const nameMatch = /name="([^"]+)"/i.exec(headerStr)
    const fileMatch = /filename="([^"]*)"/i.exec(headerStr)
    const typeMatch = /content-type:\s*([^\r\n;]+)/i.exec(headerStr)

    if (nameMatch) {
      const fieldName = nameMatch[1]
      if (fileMatch) {
        files.push({
          fieldName,
          filename: fileMatch[1] || 'upload.bin',
          contentType: (typeMatch?.[1] || 'application/octet-stream').trim(),
          data: Buffer.from(body)
        })
      } else {
        fields[fieldName] = body.toString('utf8')
      }
    }

    pos = nextDelim
  }

  return { fields, files }
}
