import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { env } from '../config/env.js'
import type { StorageObjectMetadata } from '../types/index.js'
import { AppError, badRequest } from './errors.js'
import { sha256Hex } from './crypto.js'
import { sanitizeFilename } from './slug.js'

export interface StorageAdapter {
  driver: 'local' | 'r2' | 's3_compatible'
  putPrivateObject(file: { originalFilename: string; mimeType: string; data: Buffer }): Promise<StorageObjectMetadata>
  getPrivateObject(storageKey: string): Promise<Buffer>
  getPrivateSignedUrl?(storageKey: string, expiresInSec?: number): Promise<string>
  deletePrivateObject(storageKey: string): Promise<void>
  putPublicObject(file: { originalFilename: string; mimeType: string; data: Buffer }): Promise<StorageObjectMetadata & { publicUrl: string }>
  deletePublicObject(storageKey: string): Promise<void>
}

const ALLOWED_RESUME_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
])
const ALLOWED_RESUME_EXTS = new Set(['.pdf', '.doc', '.docx'])

const ALLOWED_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'application/pdf'
])
const ALLOWED_MEDIA_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.pdf'])

export function validateResumeFile(file: { originalname: string; mimetype: string; buffer: Buffer }): void {
  const ext = path.extname(file.originalname || '').toLowerCase()
  if (!ALLOWED_RESUME_EXTS.has(ext) || !ALLOWED_RESUME_MIMES.has(file.mimetype)) {
    throw badRequest('Invalid resume file type. Allowed formats: PDF, DOC, DOCX.', 'INVALID_FILE_TYPE')
  }
  if (file.buffer.length === 0) {
    throw badRequest('Resume file cannot be empty.', 'EMPTY_FILE')
  }
  if (file.buffer.length > env.MAX_RESUME_BYTES) {
    throw badRequest(`Resume exceeds maximum size of ${Math.round(env.MAX_RESUME_BYTES / (1024 * 1024))} MB.`, 'FILE_TOO_LARGE')
  }
}

export function validateMediaFile(file: { originalname: string; mimetype: string; buffer: Buffer }): void {
  const ext = path.extname(file.originalname || '').toLowerCase()
  if (!ALLOWED_MEDIA_EXTS.has(ext) || !ALLOWED_MEDIA_MIMES.has(file.mimetype)) {
    throw badRequest('Invalid media file type. Allowed: JPG, PNG, WEBP, GIF, SVG, PDF.', 'INVALID_FILE_TYPE')
  }
  if (file.buffer.length === 0) {
    throw badRequest('Uploaded file cannot be empty.', 'EMPTY_FILE')
  }
  if (file.buffer.length > env.MAX_MEDIA_BYTES) {
    throw badRequest(`Media file exceeds maximum size of ${Math.round(env.MAX_MEDIA_BYTES / (1024 * 1024))} MB.`, 'FILE_TOO_LARGE')
  }
}

function buildSafeStorageKey(prefix: string, originalFilename: string): string {
  const ext = path.extname(sanitizeFilename(originalFilename)).toLowerCase()
  const unique = `${Date.now()}-${crypto.randomUUID()}`
  return `${prefix}/${unique}${ext}`
}

function assertSafeKey(storageKey: string): void {
  if (!storageKey || storageKey.includes('..') || storageKey.startsWith('/') || storageKey.includes('\\')) {
    throw badRequest('Invalid storage key.', 'INVALID_STORAGE_KEY')
  }
}

function resolveContainedPath(rootDir: string, storageKey: string): string {
  assertSafeKey(storageKey)
  const base = path.resolve(rootDir)
  const resolved = path.resolve(base, storageKey)
  if (!resolved.startsWith(base + path.sep)) {
    throw badRequest('Invalid storage key.', 'INVALID_STORAGE_KEY')
  }
  return resolved
}

export class LocalStorageAdapter implements StorageAdapter {
  public readonly driver = 'local' as const
  private readonly mediaDir: string
  private readonly resumesDir: string

  constructor(mediaDir = env.LOCAL_MEDIA_DIR, resumesDir = env.LOCAL_RESUMES_DIR) {
    this.mediaDir = path.resolve(mediaDir)
    this.resumesDir = path.resolve(resumesDir)
  }

  async putPrivateObject(file: { originalFilename: string; mimeType: string; data: Buffer }): Promise<StorageObjectMetadata> {
    const storageKey = buildSafeStorageKey('resumes', file.originalFilename)
    const fullPath = resolveContainedPath(this.resumesDir, storageKey)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, file.data)
    return {
      storageKey,
      storageDriver: 'local',
      originalFilename: sanitizeFilename(file.originalFilename),
      mimeType: file.mimeType,
      sizeBytes: file.data.length,
      sha256: sha256Hex(file.data)
    }
  }

  async getPrivateObject(storageKey: string): Promise<Buffer> {
    const fullPath = resolveContainedPath(this.resumesDir, storageKey)
    return fs.readFile(fullPath)
  }

  async deletePrivateObject(storageKey: string): Promise<void> {
    const fullPath = resolveContainedPath(this.resumesDir, storageKey)
    await fs.rm(fullPath, { force: true })
  }

  async putPublicObject(file: { originalFilename: string; mimeType: string; data: Buffer }): Promise<StorageObjectMetadata & { publicUrl: string }> {
    const storageKey = buildSafeStorageKey('media', file.originalFilename)
    const fullPath = resolveContainedPath(this.mediaDir, storageKey)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, file.data)
    return {
      storageKey,
      storageDriver: 'local',
      originalFilename: sanitizeFilename(file.originalFilename),
      mimeType: file.mimeType,
      sizeBytes: file.data.length,
      sha256: sha256Hex(file.data),
      publicUrl: `/api/public/media/${encodeURIComponent(path.basename(storageKey))}`
    }
  }

  async deletePublicObject(storageKey: string): Promise<void> {
    const fullPath = resolveContainedPath(this.mediaDir, storageKey)
    await fs.rm(fullPath, { force: true })
  }
}

export interface R2AdapterConfig {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucketName: string
  publicBaseUrl?: string
  client?: S3Client
}

/**
 * Production Cloudflare R2 storage adapter (S3-compatible API via AWS SDK v3).
 * Stores `storageDriver: 's3_compatible'` to remain compatible with the PostgreSQL CHECK constraint.
 * Private resumes live under `resumes/` and are served only via authorized streaming or short-lived signed URLs.
 */
export class R2StorageAdapter implements StorageAdapter {
  public readonly driver = 's3_compatible' as const
  private readonly bucket: string
  private readonly publicBaseUrl: string
  private readonly client: S3Client

  constructor(config: R2AdapterConfig) {
    if (!config.client && (!config.accountId || !config.accessKeyId || !config.secretAccessKey || !config.bucketName)) {
      throw new AppError(
        500,
        'Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.',
        'R2_NOT_CONFIGURED'
      )
    }
    this.bucket = config.bucketName
    this.publicBaseUrl = (config.publicBaseUrl || '').trim().replace(/\/+$/, '')
    this.client =
      config.client ||
      new S3Client({
        region: 'auto',
        endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey
        }
      })
  }

  async putPrivateObject(file: { originalFilename: string; mimeType: string; data: Buffer }): Promise<StorageObjectMetadata> {
    const storageKey = buildSafeStorageKey('resumes', file.originalFilename)
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: file.data,
        ContentType: file.mimeType,
        ContentDisposition: `attachment; filename="${sanitizeFilename(file.originalFilename)}"`,
        CacheControl: 'private, no-store'
      })
    )
    return {
      storageKey,
      storageDriver: 's3_compatible',
      originalFilename: sanitizeFilename(file.originalFilename),
      mimeType: file.mimeType,
      sizeBytes: file.data.length,
      sha256: sha256Hex(file.data)
    }
  }

  async getPrivateObject(storageKey: string): Promise<Buffer> {
    assertSafeKey(storageKey)
    const resp = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: storageKey
      })
    )
    if (!resp.Body) {
      throw new AppError(404, 'Resume object not found in storage.', 'OBJECT_NOT_FOUND')
    }
    const bytes = await resp.Body.transformToByteArray()
    return Buffer.from(bytes)
  }

  async getPrivateSignedUrl(storageKey: string, expiresInSec = 300): Promise<string> {
    assertSafeKey(storageKey)
    const ttl = Math.min(3600, Math.max(60, expiresInSec))
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: storageKey
      }),
      { expiresIn: ttl }
    )
  }

  async deletePrivateObject(storageKey: string): Promise<void> {
    assertSafeKey(storageKey)
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }))
  }

  async putPublicObject(file: { originalFilename: string; mimeType: string; data: Buffer }): Promise<StorageObjectMetadata & { publicUrl: string }> {
    const storageKey = buildSafeStorageKey('media', file.originalFilename)
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: file.data,
        ContentType: file.mimeType,
        CacheControl: 'public, max-age=31536000, immutable'
      })
    )
    const publicUrl = this.publicBaseUrl
      ? `${this.publicBaseUrl}/${storageKey}`
      : `/api/public/media/${encodeURIComponent(path.basename(storageKey))}`
    return {
      storageKey,
      storageDriver: 's3_compatible',
      originalFilename: sanitizeFilename(file.originalFilename),
      mimeType: file.mimeType,
      sizeBytes: file.data.length,
      sha256: sha256Hex(file.data),
      publicUrl
    }
  }

  async deletePublicObject(storageKey: string): Promise<void> {
    assertSafeKey(storageKey)
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }))
  }
}

let activeAdapter: StorageAdapter | null = null

export function getStorageAdapter(): StorageAdapter {
  if (!activeAdapter) {
    const r2Configured = Boolean(
      env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET_NAME
    )
    if (env.STORAGE_DRIVER === 'r2' || env.STORAGE_DRIVER === 's3_compatible' || r2Configured) {
      activeAdapter = new R2StorageAdapter({
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucketName: env.R2_BUCKET_NAME,
        publicBaseUrl: env.R2_PUBLIC_BASE_URL
      })
    } else if (process.env.VERCEL) {
      throw new AppError(
        503,
        'Cloudflare R2 object storage is required on Vercel serverless deployments. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.',
        'R2_NOT_CONFIGURED'
      )
    } else {
      activeAdapter = new LocalStorageAdapter()
    }
  }
  return activeAdapter
}

export function setStorageAdapterForTests(adapter: StorageAdapter | null): void {
  activeAdapter = adapter
}
