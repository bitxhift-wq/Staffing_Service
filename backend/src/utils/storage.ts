import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { env } from '../config/env.js'
import type { StorageObjectMetadata } from '../types/index.js'
import { AppError, badRequest } from './errors.js'
import { sha256Hex } from './crypto.js'
import { sanitizeFilename } from './slug.js'

export interface StorageAdapter {
  driver: 'local' | 's3_compatible'
  putPrivateObject(file: { originalFilename: string; mimeType: string; data: Buffer }): Promise<StorageObjectMetadata>
  getPrivateObject(storageKey: string): Promise<Buffer>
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

function resolveContainedPath(rootDir: string, storageKey: string): string {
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

/**
 * Production S3-compatible adapter placeholder (Cloudflare R2 / AWS S3 / Backblaze B2).
 * Configure OBJECT_STORAGE_* env vars and plug in `@aws-sdk/client-s3` when provisioning object storage.
 */
export class S3CompatibleStorageAdapter implements StorageAdapter {
  public readonly driver = 's3_compatible' as const

  private notConfigured(): never {
    throw new AppError(
      501,
      'S3-compatible object storage adapter is selected (STORAGE_DRIVER=s3_compatible) but not yet wired with provider credentials.',
      'OBJECT_STORAGE_NOT_CONFIGURED'
    )
  }

  async putPrivateObject(): Promise<StorageObjectMetadata> {
    this.notConfigured()
  }
  async getPrivateObject(): Promise<Buffer> {
    this.notConfigured()
  }
  async deletePrivateObject(): Promise<void> {
    this.notConfigured()
  }
  async putPublicObject(): Promise<StorageObjectMetadata & { publicUrl: string }> {
    this.notConfigured()
  }
  async deletePublicObject(): Promise<void> {
    this.notConfigured()
  }
}

let activeAdapter: StorageAdapter | null = null

export function getStorageAdapter(): StorageAdapter {
  if (!activeAdapter) {
    activeAdapter =
      env.STORAGE_DRIVER === 's3_compatible'
        ? new S3CompatibleStorageAdapter()
        : new LocalStorageAdapter()
  }
  return activeAdapter
}

export function setStorageAdapterForTests(adapter: StorageAdapter | null): void {
  activeAdapter = adapter
}
