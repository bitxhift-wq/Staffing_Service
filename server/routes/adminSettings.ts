import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { hasPermission, logActivity, requireAuth, requirePermission } from '../auth.ts'
import type { PublicContentCache } from '../cache.ts'
import { getClientIp, readJsonBody, sendError, sendJson } from '../http.ts'
import { isSafeUrl } from '../security.ts'

function getSetting(db: DatabaseSync, key: string): Record<string, unknown> {
  const row = db.prepare('SELECT value_json FROM website_settings WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined
  if (!row) return {}
  try {
    return JSON.parse(row.value_json) as Record<string, unknown>
  } catch {
    return {}
  }
}

function saveSetting(db: DatabaseSync, key: string, value: unknown, adminId: number): void {
  db.prepare(`
    INSERT INTO website_settings (key, value_json, updated_by, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `).run(key, JSON.stringify(value), adminId)
}

export async function handleAdminSettingsRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  cache: PublicContentCache
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)

  if (pathname === '/api/admin/settings' && method === 'GET') {
    const admin = requireAuth(db, req, res)
    if (!admin) return true

    const canSettings = hasPermission(admin, 'settings.read')
    const canHeaderFooter = canSettings || hasPermission(admin, 'header_footer.read')
    const canNav = canSettings || hasPermission(admin, 'navigation.read')
    const canSeo = canSettings || hasPermission(admin, 'seo.read')

    if (!canSettings && !canHeaderFooter && !canNav && !canSeo) {
      sendError(res, 403, 'Forbidden.')
      return true
    }

    sendJson(res, 200, {
      headerFooter: canHeaderFooter ? getSetting(db, 'header_footer') : undefined,
      navigationMenus: canNav ? getSetting(db, 'navigation_menus') : undefined,
      seoDefaults: canSeo ? getSetting(db, 'seo_defaults') : undefined,
      siteGeneral: canSettings ? getSetting(db, 'site_general') : undefined
    })
    return true
  }

  if (pathname === '/api/admin/settings/header-footer' && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'header_footer.write')
    if (!admin) return true

    const body = await readJsonBody<Record<string, unknown>>(req)
    if (typeof body.logoUrl === 'string' && !isSafeUrl(body.logoUrl)) {
      sendError(res, 400, 'Invalid logo URL.')
      return true
    }
    if (typeof body.ctaHref === 'string' && !isSafeUrl(body.ctaHref)) {
      sendError(res, 400, 'Invalid CTA URL.')
      return true
    }
    if (Array.isArray(body.socialLinks)) {
      for (const link of body.socialLinks) {
        if (link && typeof link === 'object' && typeof (link as Record<string, unknown>).url === 'string') {
          if (!isSafeUrl(String((link as Record<string, unknown>).url))) {
            sendError(res, 400, 'Invalid social link URL.')
            return true
          }
        }
      }
    }

    const current = getSetting(db, 'header_footer')
    const next = { ...current, ...body }
    saveSetting(db, 'header_footer', next, admin.id)
    cache.invalidate()

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'settings.header_footer_updated',
      resourceType: 'website_settings',
      resourceId: 'header_footer',
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true, headerFooter: next })
    return true
  }

  if (pathname === '/api/admin/settings/navigation' && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'navigation.write')
    if (!admin) return true

    const body = await readJsonBody<{ headerItems?: Array<Record<string, unknown>> }>(req)
    if (!Array.isArray(body.headerItems)) {
      sendError(res, 400, 'headerItems array is required.')
      return true
    }

    const sanitizedItems = body.headerItems.map((item, idx) => {
      const href = String(item.href || '#').trim()
      if (!isSafeUrl(href)) {
        throw Object.assign(new Error(`Unsafe navigation URL: ${href}`), { statusCode: 400 })
      }
      return {
        id: String(item.id || `nav-${idx + 1}`),
        label: String(item.label || 'LINK').trim().slice(0, 60),
        target: String(item.target || '').trim(),
        href,
        isVisible: item.isVisible !== false,
        sortOrder: idx + 1
      }
    })

    const next = { headerItems: sanitizedItems }
    saveSetting(db, 'navigation_menus', next, admin.id)
    cache.invalidate()

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'settings.navigation_updated',
      resourceType: 'website_settings',
      resourceId: 'navigation_menus',
      details: { count: sanitizedItems.length },
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true, navigationMenus: next })
    return true
  }

  if (pathname === '/api/admin/settings/seo' && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'seo.write')
    if (!admin) return true

    const body = await readJsonBody<Record<string, unknown>>(req)
    if (typeof body.defaultOgImage === 'string' && !isSafeUrl(body.defaultOgImage)) {
      sendError(res, 400, 'Invalid OG image URL.')
      return true
    }

    const current = getSetting(db, 'seo_defaults')
    const next = { ...current, ...body }
    saveSetting(db, 'seo_defaults', next, admin.id)
    cache.invalidate()

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'settings.seo_updated',
      resourceType: 'website_settings',
      resourceId: 'seo_defaults',
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true, seoDefaults: next })
    return true
  }

  if (pathname === '/api/admin/settings/general' && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'settings.write')
    if (!admin) return true

    const body = await readJsonBody<Record<string, unknown>>(req)
    const current = getSetting(db, 'site_general')
    const next = { ...current, ...body }
    saveSetting(db, 'site_general', next, admin.id)
    cache.invalidate()

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'settings.general_updated',
      resourceType: 'website_settings',
      resourceId: 'site_general',
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true, siteGeneral: next })
    return true
  }

  return false
}
