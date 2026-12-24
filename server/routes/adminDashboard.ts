import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { requirePermission } from '../auth.ts'
import { sendJson } from '../http.ts'

export async function handleAdminDashboardRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()

  if (pathname === '/api/admin/dashboard' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'dashboard.view', false)
    if (!admin) return true

    // Auto-promote due scheduled blog posts before counting
    db.prepare(`
      UPDATE blog_posts
      SET status = 'published', published_at = COALESCE(published_at, scheduled_at, datetime('now')), updated_at = datetime('now')
      WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND datetime(scheduled_at) <= datetime('now')
    `).run()

    const pagesStats = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published,
        SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft
      FROM website_pages
    `).get() as { total: number; published: number | null; draft: number | null }

    const blogStats = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published,
        SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft,
        SUM(CASE WHEN status = 'scheduled' THEN 1 ELSE 0 END) AS scheduled
      FROM blog_posts
    `).get() as { total: number; published: number | null; draft: number | null; scheduled: number | null }

    const serviceStats = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published,
        SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft
      FROM services
    `).get() as { total: number; published: number | null; draft: number | null }

    const enquiryStats = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status IN ('New', 'In Progress') THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END) AS new_count,
        SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress,
        SUM(CASE WHEN status = 'Contacted' THEN 1 ELSE 0 END) AS contacted,
        SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status = 'Closed' THEN 1 ELSE 0 END) AS closed
      FROM contact_enquiries
    `).get() as {
      total: number
      pending: number | null
      new_count: number | null
      in_progress: number | null
      contacted: number | null
      completed: number | null
      closed: number | null
    }

    const adminStats = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active
      FROM admin_users
    `).get() as { total: number; active: number | null }

    const mediaCount = (db.prepare('SELECT COUNT(*) AS total FROM media_assets').get() as { total: number }).total
    const testimonialsCount = (
      db.prepare("SELECT COUNT(*) AS total FROM testimonials WHERE status = 'published'").get() as { total: number }
    ).total

    const recentActivities = db.prepare(`
      SELECT id, actor_id, actor_name, actor_email, action, resource_type, resource_id, details_json, ip_address, created_at
      FROM admin_activity_logs
      ORDER BY id DESC
      LIMIT 12
    `).all() as Array<{
      id: number
      actor_id: number | null
      actor_name: string
      actor_email: string
      action: string
      resource_type: string
      resource_id: string
      details_json: string
      ip_address: string
      created_at: string
    }>

    const recentlyUpdatedPages = db.prepare(`
      SELECT p.id, p.title, p.slug, p.page_type, p.status, p.updated_at, u.full_name AS updated_by_name
      FROM website_pages p
      LEFT JOIN admin_users u ON u.id = p.updated_by
      ORDER BY p.updated_at DESC, p.id DESC
      LIMIT 8
    `).all() as Array<{
      id: number
      title: string
      slug: string
      page_type: string
      status: string
      updated_at: string
      updated_by_name: string | null
    }>

    const contentBreakdown = [
      { label: 'Pages', published: pagesStats.published || 0, draft: pagesStats.draft || 0, scheduled: 0 },
      {
        label: 'Blog Posts',
        published: blogStats.published || 0,
        draft: blogStats.draft || 0,
        scheduled: blogStats.scheduled || 0
      },
      { label: 'Services', published: serviceStats.published || 0, draft: serviceStats.draft || 0, scheduled: 0 }
    ]

    const enquiryBreakdown = [
      { status: 'New', count: enquiryStats.new_count || 0 },
      { status: 'In Progress', count: enquiryStats.in_progress || 0 },
      { status: 'Contacted', count: enquiryStats.contacted || 0 },
      { status: 'Completed', count: enquiryStats.completed || 0 },
      { status: 'Closed', count: enquiryStats.closed || 0 }
    ]

    sendJson(res, 200, {
      kpis: {
        totalPages: pagesStats.total || 0,
        publishedPages: pagesStats.published || 0,
        draftPages: pagesStats.draft || 0,
        totalBlogPosts: blogStats.total || 0,
        publishedBlogPosts: blogStats.published || 0,
        totalServices: serviceStats.total || 0,
        publishedServices: serviceStats.published || 0,
        totalEnquiries: enquiryStats.total || 0,
        pendingEnquiries: enquiryStats.pending || 0,
        totalAdmins: adminStats.total || 0,
        activeAdmins: adminStats.active || 0,
        totalMedia: mediaCount || 0,
        publishedTestimonials: testimonialsCount || 0
      },
      publishingStats: {
        contentBreakdown,
        enquiryBreakdown
      },
      recentActivities: recentActivities.map((a) => ({
        id: a.id,
        actorName: a.actor_name,
        actorEmail: a.actor_email,
        action: a.action,
        resourceType: a.resource_type,
        resourceId: a.resource_id,
        details: safeJsonParse(a.details_json, {}),
        ipAddress: a.ip_address,
        createdAt: a.created_at
      })),
      recentlyUpdatedPages: recentlyUpdatedPages.map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        pageType: p.page_type,
        status: p.status,
        updatedAt: p.updated_at,
        updatedByName: p.updated_by_name || 'System'
      }))
    })
    return true
  }

  if (pathname === '/api/admin/audit-logs' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'audit.read', false)
    if (!admin) return true

    const search = (url.searchParams.get('q') || '').trim().toLowerCase()
    const resourceType = (url.searchParams.get('resourceType') || '').trim()
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit') || 60)))

    const where: string[] = []
    const params: Array<string | number> = []

    if (search) {
      where.push('(LOWER(actor_name) LIKE ? OR LOWER(actor_email) LIKE ? OR LOWER(action) LIKE ? OR LOWER(resource_id) LIKE ?)')
      const like = `%${search}%`
      params.push(like, like, like, like)
    }
    if (resourceType) {
      where.push('resource_type = ?')
      params.push(resourceType)
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const rows = db
      .prepare(`
        SELECT id, actor_id, actor_name, actor_email, action, resource_type, resource_id, details_json, ip_address, created_at
        FROM admin_activity_logs
        ${whereSql}
        ORDER BY id DESC
        LIMIT ?
      `)
      .all(...params, limit) as Array<{
      id: number
      actor_id: number | null
      actor_name: string
      actor_email: string
      action: string
      resource_type: string
      resource_id: string
      details_json: string
      ip_address: string
      created_at: string
    }>

    sendJson(res, 200, {
      logs: rows.map((r) => ({
        id: r.id,
        actorId: r.actor_id,
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        action: r.action,
        resourceType: r.resource_type,
        resourceId: r.resource_id,
        details: safeJsonParse(r.details_json, {}),
        ipAddress: r.ip_address,
        createdAt: r.created_at
      }))
    })
    return true
  }

  return false
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}
