import path from 'node:path'
import fs from 'node:fs'
import { Router } from 'express'
import multer from 'multer'
import { env } from '../../config/env.js'
import { query } from '../../config/database.js'
import { requireAuth, requireCsrf } from '../../middleware/auth.middleware.js'
import { requirePermission } from '../../middleware/rbac.middleware.js'
import { badRequest, notFound } from '../../utils/errors.js'
import { getStorageAdapter, validateMediaFile } from '../../utils/storage.js'
import { recordAuditLog } from '../audit/audit.service.js'

export const publicMediaRouter = Router()
export const adminMediaRouter = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_MEDIA_BYTES }
})

// GET /api/public/media/:filename (local storage only; never serves resumes!)
publicMediaRouter.get('/:filename', (req, res, next) => {
  const filename = path.basename(req.params.filename)
  if (!filename || filename.includes('..')) {
    next(badRequest('Invalid media filename.'))
    return
  }
  const fullPath = path.resolve(env.LOCAL_MEDIA_DIR, 'media', filename)
  const base = path.resolve(env.LOCAL_MEDIA_DIR, 'media')
  if (!fullPath.startsWith(base + path.sep) || !fs.existsSync(fullPath)) {
    next(notFound('Media asset not found.'))
    return
  }
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'public, max-age=86400')
  res.sendFile(fullPath)
})

// GET /api/admin/media
adminMediaRouter.get('/', requireAuth, requirePermission('media.read'), async (_req, res, next) => {
  try {
    const result = await query(
      `
      SELECT id, storage_driver AS "storageDriver", public_url AS "publicUrl",
             original_filename AS "originalFilename", original_filename AS "originalName",
             mime_type AS "mimeType",
             size_bytes AS "sizeBytes", size_bytes AS "fileSize",
             'general' AS category,
             alt_text AS "altText", created_at AS "createdAt"
      FROM media_assets
      ORDER BY created_at DESC
      `
    )
    res.json({ media: result.rows, assets: result.rows })
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/media and POST /api/admin/media/upload
const handleMediaUpload: import('express').RequestHandler = async (req, res, next) => {
  try {
    if (!req.file) throw badRequest('No media file provided.')
    validateMediaFile(req.file)

    const storage = getStorageAdapter()
    const stored = await storage.putPublicObject({
      originalFilename: req.file.originalname,
      mimeType: req.file.mimetype,
      data: req.file.buffer
    })

    const altText = typeof req.body?.altText === 'string' ? req.body.altText.trim().slice(0, 255) : ''
    const result = await query(
      `
      INSERT INTO media_assets (
        storage_driver, storage_key, public_url, original_filename, mime_type, size_bytes, sha256, alt_text, uploaded_by
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      RETURNING id, public_url AS "publicUrl", original_filename AS "originalFilename", mime_type AS "mimeType", size_bytes AS "sizeBytes", alt_text AS "altText"
      `,
      [
        stored.storageDriver,
        stored.storageKey,
        stored.publicUrl,
        stored.originalFilename,
        stored.mimeType,
        stored.sizeBytes,
        stored.sha256,
        altText,
        req.admin!.id
      ]
    )

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'media.upload',
      resourceType: 'media_asset',
      resourceId: String(result.rows[0].id),
      ipAddress: req.ip || ''
    })

    res.status(201).json({ media: result.rows[0], asset: result.rows[0] })
  } catch (err) {
    next(err)
  }
}

adminMediaRouter.post('/', requireAuth, requireCsrf, requirePermission('media.write'), upload.single('file'), handleMediaUpload)
adminMediaRouter.post('/upload', requireAuth, requireCsrf, requirePermission('media.write'), upload.single('file'), handleMediaUpload)

// DELETE /api/admin/media/:id
adminMediaRouter.delete('/:id', requireAuth, requireCsrf, requirePermission('media.delete'), async (req, res, next) => {
  try {
    const result = await query<{ id: string; storage_key: string }>(
      'DELETE FROM media_assets WHERE id = $1 RETURNING id, storage_key',
      [req.params.id]
    )
    if (result.rows.length === 0) throw notFound('Media asset not found.')

    await getStorageAdapter().deletePublicObject(result.rows[0].storage_key).catch(() => {})

    await recordAuditLog({
      actorId: req.admin!.id,
      actorEmail: req.admin!.email,
      action: 'media.delete',
      resourceType: 'media_asset',
      resourceId: req.params.id,
      ipAddress: req.ip || ''
    })

    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})
