import crypto from 'node:crypto'

const SCRYPT_KEYLEN = 64
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 }

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex')
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err) return reject(err)
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`)
    })
  })
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split('$')
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return resolve(false)
    }
    const [, salt, hexHash] = parts
    if (!salt || !hexHash) return resolve(false)
    const expected = Buffer.from(hexHash, 'hex')
    crypto.scrypt(password, salt, expected.length, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err || derivedKey.length !== expected.length) return resolve(false)
      resolve(crypto.timingSafeEqual(derivedKey, expected))
    })
  })
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 10) {
    return 'Password must be at least 10 characters long.'
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.'
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.'
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.'
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.'
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character.'
  }
  return null
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url')
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export function safeEqualString(a: string, b: string): boolean {
  if (!a || !b) return false
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export function isValidEmail(email: string): boolean {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

export function slugify(input: string): string {
  return (input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

export function isSafeUrl(url: string): boolean {
  if (!url) return true
  const trimmed = url.trim()
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true
  if (trimmed.startsWith('#')) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:' || parsed.protocol === 'tel:'
  } catch {
    return false
  }
}

/**
 * Sanitizes rich HTML for blog articles and page sections.
 * Removes executable tags, inline event handlers, and unsafe URI schemes.
 */
export function sanitizeRichHtml(input: string): string {
  if (typeof input !== 'string') return ''
  let html = input

  // Strip dangerous block tags and their contents
  html = html.replace(/<\s*(script|style|iframe|object|embed|svg|math|noscript|template|form|textarea|input|select|button)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  // Strip self-closing or unclosed dangerous tags
  html = html.replace(/<\s*(script|style|iframe|object|embed|svg|math|meta|link|base|form|input|textarea|select|button)\b[^>]*\/?>/gi, '')

  // Remove HTML comments
  html = html.replace(/<!--[\s\S]*?-->/g, '')

  const allowedTags = new Set([
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr',
    'a', 'img', 'span', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td'
  ])

  html = html.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase()
    if (!allowedTags.has(tag)) return ''
    if (full.startsWith('</')) return `</${tag}>`

    const keptAttrs: string[] = []
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
    let match: RegExpExecArray | null
    while ((match = attrRe.exec(rawAttrs)) !== null) {
      const attrName = match[1].toLowerCase()
      const attrVal = match[2] ?? match[3] ?? match[4] ?? ''
      if (attrName.startsWith('on') || attrName === 'style' || attrName === 'srcdoc') continue

      if (tag === 'a') {
        if (attrName === 'href') {
          if (!isSafeUrl(attrVal)) continue
          keptAttrs.push(`href="${escapeAttr(attrVal)}"`)
        } else if (attrName === 'target' && (attrVal === '_blank' || attrVal === '_self')) {
          keptAttrs.push(`target="${attrVal}"`)
          if (attrVal === '_blank') keptAttrs.push('rel="noopener noreferrer"')
        } else if (attrName === 'title') {
          keptAttrs.push(`title="${escapeAttr(attrVal)}"`)
        }
      } else if (tag === 'img') {
        if (attrName === 'src' && isSafeUrl(attrVal)) {
          keptAttrs.push(`src="${escapeAttr(attrVal)}"`)
        } else if (attrName === 'alt' || attrName === 'title') {
          keptAttrs.push(`${attrName}="${escapeAttr(attrVal)}"`)
        } else if ((attrName === 'width' || attrName === 'height') && /^\d{1,4}$/.test(attrVal)) {
          keptAttrs.push(`${attrName}="${attrVal}"`)
        }
      } else if (attrName === 'class') {
        const safeClass = attrVal.replace(/[^a-zA-Z0-9 _-]/g, '').trim()
        if (safeClass) keptAttrs.push(`class="${safeClass}"`)
      }
    }

    const uniqueAttrs = Array.from(new Set(keptAttrs))
    const selfClosing = tag === 'br' || tag === 'hr' || tag === 'img'
    const attrStr = uniqueAttrs.length > 0 ? ` ${uniqueAttrs.join(' ')}` : ''
    return selfClosing ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`
  })

  return html.trim()
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export interface InspectedMedia {
  mimeType: string
  extension: string
  width: number | null
  height: number | null
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

/**
 * Validates uploaded media strictly using magic bytes (never trusting client extension/MIME alone)
 * and extracts pixel dimensions for raster images.
 */
export function inspectUploadedFile(buf: Buffer, originalName: string): InspectedMedia {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    throw new Error('Uploaded file is empty.')
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    if (buf.length > MAX_IMAGE_BYTES) throw new Error('Image exceeds 5 MB limit.')
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    return { mimeType: 'image/png', extension: 'png', width, height }
  }

  // JPEG: FF D8 FF
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    if (buf.length > MAX_IMAGE_BYTES) throw new Error('Image exceeds 5 MB limit.')
    const dims = parseJpegDimensions(buf)
    return { mimeType: 'image/jpeg', extension: 'jpg', width: dims.width, height: dims.height }
  }

  // GIF: GIF87a or GIF89a
  if (
    buf.length >= 10 &&
    buf.subarray(0, 4).toString('ascii') === 'GIF8' &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    if (buf.length > MAX_IMAGE_BYTES) throw new Error('Image exceeds 5 MB limit.')
    const width = buf.readUInt16LE(6)
    const height = buf.readUInt16LE(8)
    return { mimeType: 'image/gif', extension: 'gif', width, height }
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 30 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    if (buf.length > MAX_IMAGE_BYTES) throw new Error('Image exceeds 5 MB limit.')
    const dims = parseWebpDimensions(buf)
    return { mimeType: 'image/webp', extension: 'webp', width: dims.width, height: dims.height }
  }

  // PDF: %PDF-
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    if (buf.length > MAX_DOCUMENT_BYTES) throw new Error('PDF document exceeds 10 MB limit.')
    return { mimeType: 'application/pdf', extension: 'pdf', width: null, height: null }
  }

  const ext = (originalName.split('.').pop() || '').toLowerCase()
  if (ext === 'svg') {
    throw new Error('SVG uploads are blocked for XSS safety. Please upload PNG, JPG, WebP, GIF, or PDF.')
  }
  throw new Error('Unsupported or invalid file signature. Allowed formats: PNG, JPG, WebP, GIF, PDF.')
}

const MAX_RESUME_BYTES = 5 * 1024 * 1024

/**
 * Validates candidate resume files (PDF, DOC, DOCX) strictly using magic bytes.
 */
export function inspectResumeFile(buf: Buffer, originalName: string): { mimeType: string; extension: string } {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    throw new Error('Resume file is empty.')
  }
  if (buf.length > MAX_RESUME_BYTES) {
    throw new Error('Resume file size must be 5 MB or smaller.')
  }

  const ext = (originalName.split('.').pop() || '').toLowerCase()

  // PDF: %PDF-
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', extension: 'pdf' }
  }

  // DOCX (ZIP archive): PK\x03\x04
  if (
    ext === 'docx' &&
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04
  ) {
    return {
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx'
    }
  }

  // DOC (OLE2 Compound Document): D0 CF 11 E0 A1 B1 1A E1
  if (
    ext === 'doc' &&
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  ) {
    return { mimeType: 'application/msword', extension: 'doc' }
  }

  throw new Error('Invalid resume file format. Please upload a valid PDF, DOC, or DOCX file (max 5 MB).')
}

function parseJpegDimensions(buf: Buffer): { width: number | null; height: number | null } {
  let offset = 2
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break
    const marker = buf[offset + 1]
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    const segLen = buf.readUInt16BE(offset + 2)
    if (segLen < 2 || offset + 2 + segLen > buf.length) break
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 <= buf.length) {
        const height = buf.readUInt16BE(offset + 5)
        const width = buf.readUInt16BE(offset + 7)
        return { width, height }
      }
      break
    }
    offset += 2 + segLen
  }
  return { width: null, height: null }
}

function parseWebpDimensions(buf: Buffer): { width: number | null; height: number | null } {
  const chunk = buf.subarray(12, 16).toString('ascii')
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16))
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
    return { width, height }
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff
    const height = buf.readUInt16LE(28) & 0x3fff
    return { width, height }
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const b0 = buf[21]
    const b1 = buf[22]
    const b2 = buf[23]
    const b3 = buf[24]
    const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)
    const width = (bits & 0x3fff) + 1
    const height = ((bits >> 14) & 0x3fff) + 1
    return { width, height }
  }
  return { width: null, height: null }
}

export class RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>()

  check(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now()
    if (this.buckets.size > 5000) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.resetAt <= now) this.buckets.delete(k)
      }
    }
    const existing = this.buckets.get(key)
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs })
      return { allowed: true, retryAfterSec: 0 }
    }
    existing.count += 1
    if (existing.count > maxRequests) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) }
    }
    return { allowed: true, retryAfterSec: 0 }
  }
}
