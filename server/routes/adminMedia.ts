import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { logActivity, requirePermission } from '../auth.ts'
import type { PublicContentCache } from '../cache.ts'
import { getClientIp, readJsonBody, readMultipartFormData, sendError, sendJson, setSecurityHeaders } from '../http.ts'
import { inspectUploadedFile } from '../security.ts'

export async function handleAdminMediaRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
  uploadsDir: string,
  cache: PublicContentCache
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)

  // Public media file streaming (never exposes internal disk paths)
  const publicFileMatch = /^\/api\/media\/file\/([a-zA-Z0-9_-]+)$/.exec(pathname)
  if (publicFileMatch && method === 'GET') {
    const publicId = publicFileMatch[1]
    const row = db
      .prepare('SELECT stored_filename, mime_type, original_name, updated_at FROM media_assets WHERE public_id = ?')
      .get(publicId) as
      | { stored_filename: string; mime_type: string; original_name: string; updated_at: string }
      | undefined
    if (!row) {
      sendError(res, 404, 'Media asset not found.')
      return true
    }

    const safeFileName = path.basename(row.stored_filename)
    const fullPath = path.resolve(uploadsDir, safeFileName)
    if (!fullPath.startsWith(path.resolve(uploadsDir)) || !fs.existsSync(fullPath)) {
      sendError(res, 404, 'Media binary not found.')
      return true
    }

    const data = fs.readFileSync(fullPath)
    setSecurityHeaders(res)
    res.statusCode = 200
    res.setHeader('Content-Type', row.mime_type)
    res.setHeader('Content-Length', String(data.length))
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.setHeader('Content-Disposition', row.mime_type === 'application/pdf' ? 'inline' : 'inline')
    res.end(data)
    return true
  }

  // GET /api/admin/media
  if (pathname === '/api/admin/media' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'media.read', false)
    if (!admin) return true

    const search = (url.searchParams.get('q') || '').trim().toLowerCase()
    const category = (url.searchParams.get('category') || '').trim()

    const where: string[] = []
    const params: Array<string | number> = []
    if (search) {
      where.push('(LOWER(original_name) LIKE ? OR LOWER(alt_text) LIKE ? OR LOWER(category) LIKE ?)')
      const like = `%${search}%`
      params.push(like, like, like)
    }
    if (category && category !== 'all') {
      where.push('category = ?')
      params.push(category)
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''

    const rows = db
      .prepare(`
        SELECT m.id, m.public_id, m.original_name, m.public_url, m.mime_type, m.file_size,
               m.width, m.height, m.category, m.alt_text, m.created_at, m.updated_at,
               u.full_name AS uploaded_by_name
        FROM media_assets m
        LEFT JOIN admin_users u ON u.id = m.uploaded_by
        ${whereSql}
        ORDER BY m.id DESC
      `)
      .all(...params) as Array<Record<string, unknown>>

    sendJson(res, 200, {
      assets: rows.map(mapMediaRow)
    })
    return true
  }

  // POST /api/admin/media/upload
  if (pathname === '/api/admin/media/upload' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'media.write')
    if (!admin) return true

    const parsed = await readMultipartFormData(req, 12 * 1024 * 1024)
    const file = parsed.files.find((f) => f.fieldName === 'file') || parsed.files[0]
    if (!file) {
      sendError(res, 400, 'No file uploaded.')
      return true
    }

    let inspected
    try {
      inspected = inspectUploadedFile(file.data, file.filename)
    } catch (err) {
      sendError(res, 400, (err as Error).message)
      return true
    }

    const publicId = crypto.randomBytes(12).toString('hex')
    const storedFilename = `${publicId}.${inspected.extension}`
    const targetPath = path.resolve(uploadsDir, storedFilename)
    fs.writeFileSync(targetPath, file.data)

    const publicUrl = `/api/media/file/${publicId}`
    const category = (parsed.fields.category || 'general').trim().toLowerCase().slice(0, 40) || 'general'
    const altText = (parsed.fields.altText || '').trim().slice(0, 240)
    const originalName = path.basename(file.filename || `asset.${inspected.extension}`).slice(0, 180)

    const ins = db.prepare(`
      INSERT INTO media_assets (
        public_id, original_name, stored_filename, public_url, mime_type, file_size, width, height, category, alt_text, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      publicId,
      originalName,
      storedFilename,
      publicUrl,
      inspected.mimeType,
      file.data.length,
      inspected.width,
      inspected.height,
      category,
      altText,
      admin.id
    )

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'media.uploaded',
      resourceType: 'media_asset',
      resourceId: publicId,
      details: { originalName, mimeType: inspected.mimeType, fileSize: file.data.length, category },
      ipAddress: ip
    })

    const created = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(Number(ins.lastInsertRowid)) as Record<
      string,
      unknown
    >
    sendJson(res, 201, { asset: mapMediaRow(created) })
    return true
  }

  // POST /api/admin/media/:id/replace (replace binary keeping same publicUrl!)
  const replaceMatch = /^\/api\/admin\/media\/(\d+)\/replace$/.exec(pathname)
  if (replaceMatch && method === 'POST') {
    const admin = requirePermission(db, req, res, 'media.write')
    if (!admin) return true

    const id = Number(replaceMatch[1])
    const existing = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Media asset not found.')
      return true
    }

    const parsed = await readMultipartFormData(req, 12 * 1024 * 1024)
    const file = parsed.files.find((f) => f.fieldName === 'file') || parsed.files[0]
    if (!file) {
      sendError(res, 400, 'Replacement file is required.')
      return true
    }

    let inspected
    try {
      inspected = inspectUploadedFile(file.data, file.filename)
    } catch (err) {
      sendError(res, 400, (err as Error).message)
      return true
    }

    const oldFile = path.resolve(uploadsDir, path.basename(String(existing.stored_filename)))
    const newStored = `${String(existing.public_id)}.${inspected.extension}`
    const newPath = path.resolve(uploadsDir, newStored)
    fs.writeFileSync(newPath, file.data)
    if (oldFile !== newPath && fs.existsSync(oldFile)) {
      fs.rmSync(oldFile, { force: true })
    }

    const originalName = path.basename(file.filename || String(existing.original_name)).slice(0, 180)
    db.prepare(`
      UPDATE media_assets SET
        original_name = ?, stored_filename = ?, mime_type = ?, file_size = ?, width = ?, height = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(originalName, newStored, inspected.mimeType, file.data.length, inspected.width, inspected.height, id)

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'media.replaced',
      resourceType: 'media_asset',
      resourceId: String(existing.public_id),
      details: { originalName, fileSize: file.data.length },
      ipAddress: ip
    })

    const updated = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as Record<string, unknown>
    sendJson(res, 200, { asset: mapMediaRow(updated) })
    return true
  }

  // PUT /api/admin/media/:id (metadata update)
  const mediaIdMatch = /^\/api\/admin\/media\/(\d+)$/.exec(pathname)
  if (mediaIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'media.write')
    if (!admin) return true
    const id = Number(mediaIdMatch[1])
    const existing = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Media asset not found.')
      return true
    }
    const body = await readJsonBody<{ category?: string; altText?: string }>(req)
    const category =
      body.category !== undefined ? String(body.category).trim().toLowerCase().slice(0, 40) : String(existing.category)
    const altText = body.altText !== undefined ? String(body.altText).trim().slice(0, 240) : String(existing.alt_text)

    db.prepare("UPDATE media_assets SET category = ?, alt_text = ?, updated_at = datetime('now') WHERE id = ?").run(
      category || 'general',
      altText,
      id
    )
    sendJson(res, 200, { ok: true })
    return true
  }

  // DELETE /api/admin/media/:id
  if (mediaIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'media.write')
    if (!admin) return true

    const id = Number(mediaIdMatch[1])
    const existing = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Media asset not found.')
      return true
    }

    const publicUrl = String(existing.public_url)
    const force = url.searchParams.get('force') === '1'
    if (!force && isMediaReferenced(db, publicUrl)) {
      sendError(
        res,
        409,
        'This media asset is currently referenced in published or draft content. Remove references first or confirm forced deletion.',
        'MEDIA_IN_USE'
      )
      return true
    }

    const filePath = path.resolve(uploadsDir, path.basename(String(existing.stored_filename)))
    if (filePath.startsWith(path.resolve(uploadsDir)) && fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true })
    }
    db.prepare('DELETE FROM media_assets WHERE id = ?').run(id)
    cache.invalidate()

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'media.deleted',
      resourceType: 'media_asset',
      resourceId: String(existing.public_id),
      details: { originalName: existing.original_name },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  return false
}

function isMediaReferenced(db: DatabaseSync, publicUrl: string): boolean {
  const like = `%${publicUrl}%`
  const checks = [
    db.prepare('SELECT 1 FROM website_pages WHERE banner_image_url LIKE ? OR og_image LIKE ? LIMIT 1').get(like, like),
    db.prepare('SELECT 1 FROM page_sections WHERE content_json LIKE ? LIMIT 1').get(like),
    db.prepare('SELECT 1 FROM services WHERE image_url LIKE ? LIMIT 1').get(like),
    db
      .prepare('SELECT 1 FROM blog_posts WHERE featured_image_url LIKE ? OR og_image LIKE ? OR content_html LIKE ? LIMIT 1')
      .get(like, like, like),
    db.prepare('SELECT 1 FROM testimonials WHERE avatar_url LIKE ? LIMIT 1').get(like),
    db.prepare('SELECT 1 FROM website_settings WHERE value_json LIKE ? LIMIT 1').get(like)
  ]
  return checks.some(Boolean)
}

function mapMediaRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    publicId: String(row.public_id),
    originalName: String(row.original_name),
    publicUrl: String(row.public_url),
    mimeType: String(row.mime_type),
    fileSize: Number(row.file_size),
    width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
    height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
    category: String(row.category || 'general'),
    altText: String(row.alt_text || ''),
    uploadedByName: row.uploaded_by_name ? String(row.uploaded_by_name) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}
