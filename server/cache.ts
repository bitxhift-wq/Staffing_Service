import crypto from 'node:crypto'

interface CacheEntry {
  body: string
  etag: string
  contentType: string
  createdAt: number
}

export class PublicContentCache {
  private version = 1
  private entries = new Map<string, CacheEntry>()
  private ttlMs: number

  constructor(ttlMs = 60_000) {
    this.ttlMs = ttlMs
  }

  getVersion(): number {
    return this.version
  }

  get(key: string): CacheEntry | null {
    const entry = this.entries.get(key)
    if (!entry) return null
    if (Date.now() - entry.createdAt > this.ttlMs) {
      this.entries.delete(key)
      return null
    }
    return entry
  }

  set(key: string, body: string, contentType = 'application/json; charset=utf-8'): CacheEntry {
    const etag = `"v${this.version}-${crypto.createHash('sha1').update(body).digest('hex').slice(0, 16)}"`
    const entry: CacheEntry = { body, etag, contentType, createdAt: Date.now() }
    this.entries.set(key, entry)
    return entry
  }

  invalidate(): void {
    this.version += 1
    this.entries.clear()
  }
}
