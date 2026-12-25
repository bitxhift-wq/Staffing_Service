import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { authenticateRequest, hasPermission, logActivity, requirePermission } from '../auth.ts'
import type { PublicContentCache } from '../cache.ts'
import {
  getClientIp,
  readJsonBody,
  readMultipartFormData,
  sendError,
  sendJson,
  setSecurityHeaders
} from '../http.ts'
import {
  RateLimiter,
  inspectResumeFile,
  isSafeUrl,
  isValidEmail,
  sanitizeRichHtml,
  slugify
} from '../security.ts'

const JOB_STATUSES = new Set(['draft', 'pending_approval', 'published', 'closed', 'archived'])
const APPLICATION_STATUSES = new Set([
  'New',
  'Screening',
  'Shortlisted',
  'Interview',
  'Selected',
  'Rejected',
  'Withdrawn'
])

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw || '')) as T
  } catch {
    return fallback
  }
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '')
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

function generateJobRefId(db: DatabaseSync): string {
  const year = new Date().getFullYear()
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM jobs WHERE job_ref_id LIKE ?')
    .get(`SW-${year}-%`) as { cnt: number }
  let seq = (row?.cnt || 0) + 1
  let candidate = `SW-${year}-${String(seq).padStart(4, '0')}`
  while (db.prepare('SELECT 1 FROM jobs WHERE job_ref_id = ?').get(candidate)) {
    seq += 1
    candidate = `SW-${year}-${String(seq).padStart(4, '0')}`
  }
  return candidate
}

function generateUniqueJobSlug(db: DatabaseSync, rawInput: string, excludeId?: number): string {
  const base = slugify(rawInput) || `job-${Date.now()}`
  let slug = base
  let n = 1
  while (true) {
    const found = excludeId
      ? db.prepare('SELECT id FROM jobs WHERE slug = ? AND id != ?').get(slug, excludeId)
      : db.prepare('SELECT id FROM jobs WHERE slug = ?').get(slug)
    if (!found) return slug
    n += 1
    slug = `${base}-${n}`
  }
}

function matchesExperienceBand(expMin: number, expMax: number, band: string): boolean {
  const norm = band.trim().toLowerCase()
  if (!norm) return true
  if (norm.includes('0') && norm.includes('2')) return expMin <= 2 && expMax >= 0
  if (norm.includes('2') && norm.includes('5')) return expMin <= 5 && (expMax === 0 || expMax >= 2)
  if (norm.includes('5') && norm.includes('8')) return expMin <= 8 && (expMax === 0 || expMax >= 5)
  if (norm.includes('8')) return expMax >= 8 || expMin >= 8
  return true
}

export function mapJobRow(row: Record<string, unknown>, includeConfidential = false) {
  const isConf = Number(row.is_client_confidential ?? 1) === 1
  return {
    id: Number(row.id),
    jobRefId: String(row.job_ref_id),
    title: String(row.title),
    slug: String(row.slug),
    summary: String(row.summary || ''),
    descriptionHtml: String(row.description_html || ''),
    clientName: includeConfidential || !isConf ? String(row.client_name || '') : 'Confidential Client',
    isClientConfidential: isConf,
    categoryId: row.category_id ? Number(row.category_id) : null,
    categoryName: row.category_name ? String(row.category_name) : null,
    industry: String(row.industry || ''),
    jobFunction: String(row.job_function || ''),
    location: String(row.location || ''),
    country: String(row.country || 'India'),
    employmentType: String(row.employment_type || 'Full-time'),
    experienceMin: Number(row.experience_min || 0),
    experienceMax: Number(row.experience_max || 0),
    experienceLabel: formatExperience(Number(row.experience_min || 0), Number(row.experience_max || 0)),
    salaryMin: row.salary_min !== null && row.salary_min !== undefined ? Number(row.salary_min) : null,
    salaryMax: row.salary_max !== null && row.salary_max !== undefined ? Number(row.salary_max) : null,
    salaryCurrency: String(row.salary_currency || 'INR'),
    skills: safeJsonParse<string[]>(row.skills_json, []),
    qualifications: String(row.qualifications || ''),
    responsibilities: String(row.responsibilities || ''),
    openingsCount: Number(row.openings_count || 1),
    deadline: row.deadline ? String(row.deadline) : null,
    isFeatured: Number(row.is_featured || 0) === 1,
    assignedTo: includeConfidential && row.assigned_to ? Number(row.assigned_to) : null,
    assignedToName: includeConfidential && row.assigned_to_name ? String(row.assigned_to_name) : null,
    seoTitle: String(row.seo_title || ''),
    seoDescription: String(row.seo_description || ''),
    status: String(row.status),
    publishedAt: row.published_at ? String(row.published_at) : null,
    applicationsCount: includeConfidential ? Number(row.applications_count || 0) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  }
}

function formatExperience(min: number, max: number): string {
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1))))
  if (min <= 0 && max <= 0) return '0 Years (Fresher)'
  if (min === 0.5 && max === 0.5) return '6 Months'
  if (max > min) return `${fmt(min)}–${fmt(max)} Years`
  if (min === max) return `${fmt(min)} Year${min === 1 ? '' : 's'}`
  if (min > 0) return `${fmt(min)}+ Years`
  return `0–${fmt(max)} Years`
}

function parseExperienceRange(
  rawMin: unknown,
  rawMax: unknown,
  fallbackMin = 0,
  fallbackMax = 0
): { min: number; max: number } | { error: string } {
  const parseVal = (val: unknown, fallback: number, label: string): number | { error: string } => {
    if (val === undefined || val === null || val === '') return fallback
    const num = Number(val)
    if (!Number.isFinite(num)) return { error: `${label} must be a valid number.` }
    if (num < 0) return { error: `${label} cannot be negative.` }
    if (num > 100) return { error: `${label} cannot exceed 100 years.` }
    return num
  }
  const min = parseVal(rawMin, fallbackMin, 'Minimum experience')
  if (typeof min === 'object') return min
  const max = parseVal(rawMax, fallbackMax, 'Maximum experience')
  if (typeof max === 'object') return max
  if (max < min) return { error: 'Maximum experience cannot be less than minimum experience.' }
  return { min, max }
}

export async function handleRecruitmentRoutes(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
  resumesDir: string,
  cache: PublicContentCache,
  publicLimiter: RateLimiter
): Promise<boolean> {
  const method = (req.method || 'GET').toUpperCase()
  const ip = getClientIp(req)

  // =========================================================================
  // PUBLIC CAREERS & JOB APPLICATION APIS
  // =========================================================================
  if (pathname === '/api/public/jobs' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase()
    const location = (url.searchParams.get('location') || '').trim().toLowerCase()
    const industry = (url.searchParams.get('industry') || '').trim().toLowerCase()
    const jobFunction = (url.searchParams.get('jobFunction') || '').trim().toLowerCase()
    const experience = (url.searchParams.get('experience') || '').trim()
    const employmentType = (url.searchParams.get('employmentType') || '').trim().toLowerCase()
    const page = Math.max(1, Number(url.searchParams.get('page') || 1))
    const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize') || 12)))

    const allPublished = (
      db
        .prepare(`
          SELECT j.*, jc.name AS category_name
          FROM jobs j
          LEFT JOIN job_categories jc ON jc.id = j.category_id
          WHERE j.status = 'published' AND j.deleted_at IS NULL
            AND (j.deadline IS NULL OR j.deadline = '' OR date(j.deadline) >= date('now'))
          ORDER BY j.is_featured DESC, COALESCE(j.published_at, j.created_at) DESC, j.id DESC
        `)
        .all() as Array<Record<string, unknown>>
    ).map((r) => mapJobRow(r, false))

    const filtered = allPublished.filter((job) => {
      if (q) {
        const hay = `${job.title} ${job.jobRefId} ${job.summary} ${job.descriptionHtml} ${job.industry} ${job.jobFunction} ${job.skills.join(' ')} ${job.location}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      if (location && !job.location.toLowerCase().includes(location) && !job.country.toLowerCase().includes(location)) {
        return false
      }
      if (industry && job.industry.toLowerCase() !== industry) return false
      if (jobFunction && job.jobFunction.toLowerCase() !== jobFunction) return false
      if (employmentType && job.employmentType.toLowerCase() !== employmentType) return false
      if (experience && !matchesExperienceBand(job.experienceMin, job.experienceMax, experience)) return false
      return true
    })

    const total = filtered.length
    const totalPages = Math.max(1, Math.ceil(total / pageSize))
    const safePage = Math.min(page, totalPages)
    const offset = (safePage - 1) * pageSize
    const items = filtered.slice(offset, offset + pageSize)

    const facets = {
      locations: Array.from(new Set(allPublished.map((j) => j.location).filter(Boolean))).sort(),
      industries: Array.from(new Set(allPublished.map((j) => j.industry).filter(Boolean))).sort(),
      jobFunctions: Array.from(new Set(allPublished.map((j) => j.jobFunction).filter(Boolean))).sort(),
      employmentTypes: Array.from(new Set(allPublished.map((j) => j.employmentType).filter(Boolean))).sort()
    }

    sendJson(
      res,
      200,
      {
        jobs: items,
        total,
        page: safePage,
        pageSize,
        totalPages,
        facets
      },
      { 'Cache-Control': 'public, max-age=30, must-revalidate' }
    )
    return true
  }

  // Public Job Detail (supports ?preview=1 with authenticated admin session)
  const publicJobMatch = /^\/api\/public\/jobs\/([a-zA-Z0-9_-]+)$/.exec(pathname)
  if (publicJobMatch && method === 'GET') {
    const slug = publicJobMatch[1].toLowerCase()
    const isPreview = url.searchParams.get('preview') === '1'

    if (isPreview) {
      const admin = authenticateRequest(db, req)
      if (!admin || !hasPermission(admin, 'jobs.read')) {
        sendError(res, 403, 'Preview requires authenticated recruitment access.')
        return true
      }
      const row = db
        .prepare(`
          SELECT j.*, jc.name AS category_name
          FROM jobs j
          LEFT JOIN job_categories jc ON jc.id = j.category_id
          WHERE j.slug = ? AND j.deleted_at IS NULL
        `)
        .get(slug) as Record<string, unknown> | undefined
      if (!row) {
        sendError(res, 404, 'Job posting not found.')
        return true
      }
      sendJson(res, 200, { job: mapJobRow(row, true), isPreview: true })
      return true
    }

    const row = db
      .prepare(`
        SELECT j.*, jc.name AS category_name
        FROM jobs j
        LEFT JOIN job_categories jc ON jc.id = j.category_id
        WHERE j.slug = ? AND j.status = 'published' AND j.deleted_at IS NULL
      `)
      .get(slug) as Record<string, unknown> | undefined
    if (!row) {
      sendError(res, 404, 'Job opening not found or no longer active.')
      return true
    }
    sendJson(res, 200, { job: mapJobRow(row, false), isPreview: false })
    return true
  }

  // Public Candidate Application Submission (multipart/form-data with private resume storage)
  if ((pathname === '/api/public/jobs/apply' || pathname === '/api/public/applications') && method === 'POST') {
    const limit = publicLimiter.check(`apply:${ip}`, 15, 15 * 60 * 1000)
    if (!limit.allowed) {
      sendError(res, 429, 'Too many applications submitted. Please wait and try again.', 'RATE_LIMITED', {
        'Retry-After': String(limit.retryAfterSec)
      })
      return true
    }

    const parsed = await readMultipartFormData(req, 7 * 1024 * 1024)
    const f = parsed.fields

    const fullName = String(f.fullName || f.applicant_name || '').trim().slice(0, 120)
    const email = String(f.email || '').trim().toLowerCase().slice(0, 200)
    const phone = String(f.phone || '').trim().slice(0, 40)
    const currentLocation = String(f.currentLocation || f.current_location || '').trim().slice(0, 120)
    const totalExperience = String(f.totalExperience || f.experience || '').trim().slice(0, 80)
    const currentEmployer = String(f.currentEmployer || '').trim().slice(0, 140)
    const currentCtc = String(f.currentCtc || '').trim().slice(0, 80)
    const expectedCtc = String(f.expectedCtc || '').trim().slice(0, 80)
    const noticePeriod = String(f.noticePeriod || '').trim().slice(0, 80)
    const linkedinUrl = String(f.linkedinUrl || '').trim().slice(0, 300)
    const coverLetter = String(f.coverLetter || f.additionalInfo || f.additional_information || '').trim().slice(0, 4000)
    const preferredFunction = String(f.preferredFunction || f.preferred_job_function || '').trim().slice(0, 120)
    const preferredIndustry = String(f.preferredIndustry || f.preferred_industry || '').trim().slice(0, 120)
    const consentPrivacy = f.consentPrivacy !== 'false' && f.consentPrivacy !== '0'

    if (!fullName || !email || !phone || !currentLocation || !totalExperience) {
      sendError(res, 400, 'Full name, email, phone, current location, and experience are required.')
      return true
    }
    if (!isValidEmail(email)) {
      sendError(res, 400, 'Please enter a valid email address.')
      return true
    }
    if (linkedinUrl && !isSafeUrl(linkedinUrl)) {
      sendError(res, 400, 'Invalid LinkedIn URL.')
      return true
    }
    if (!consentPrivacy) {
      sendError(res, 400, 'Please confirm consent to the privacy policy.')
      return true
    }

    const resumeFile = parsed.files.find((x) => x.fieldName === 'resume') || parsed.files[0]
    if (!resumeFile) {
      sendError(res, 400, 'Please attach your resume (PDF, DOC, or DOCX, max 5 MB).')
      return true
    }

    let inspected
    try {
      inspected = inspectResumeFile(resumeFile.data, resumeFile.filename)
    } catch (err) {
      sendError(res, 400, (err as Error).message)
      return true
    }

    let jobId: number | null = null
    let assignedTo: number | null = null
    let jobTitle = ''
    if (f.jobId && /^\d+$/.test(f.jobId)) {
      const jobRow = db
        .prepare("SELECT id, title, assigned_to FROM jobs WHERE id = ? AND status = 'published' AND deleted_at IS NULL")
        .get(Number(f.jobId)) as { id: number; title: string; assigned_to: number | null } | undefined
      if (!jobRow) {
        sendError(res, 404, 'The selected job opening is no longer accepting applications.')
        return true
      }
      jobId = jobRow.id
      assignedTo = jobRow.assigned_to
      jobTitle = jobRow.title
    } else if (f.jobSlug) {
      const jobRow = db
        .prepare("SELECT id, title, assigned_to FROM jobs WHERE slug = ? AND status = 'published' AND deleted_at IS NULL")
        .get(String(f.jobSlug).trim().toLowerCase()) as
        | { id: number; title: string; assigned_to: number | null }
        | undefined
      if (jobRow) {
        jobId = jobRow.id
        assignedTo = jobRow.assigned_to
        jobTitle = jobRow.title
      }
    }

    const resumePublicId = crypto.randomBytes(12).toString('hex')
    const storedFilename = `${resumePublicId}.${inspected.extension}`
    fs.mkdirSync(resumesDir, { recursive: true })
    fs.writeFileSync(path.resolve(resumesDir, storedFilename), resumeFile.data)

    const applicationRef = `APP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
    const safeOrigName = path.basename(resumeFile.filename || `resume.${inspected.extension}`).slice(0, 180)

    db.exec('BEGIN IMMEDIATE')
    try {
      const candRes = db.prepare(`
        INSERT INTO candidate_profiles (
          full_name, email, phone, current_location, total_experience,
          current_employer, current_ctc, expected_ctc, notice_period, linkedin_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        fullName,
        email,
        phone,
        currentLocation,
        totalExperience,
        currentEmployer,
        currentCtc,
        expectedCtc,
        noticePeriod,
        linkedinUrl
      )
      const candidateId = Number(candRes.lastInsertRowid)

      const resInsert = db.prepare(`
        INSERT INTO resume_assets (public_id, original_name, stored_filename, mime_type, file_size, uploaded_by_ip)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(resumePublicId, safeOrigName, storedFilename, inspected.mimeType, resumeFile.data.length, ip)
      const resumeId = Number(resInsert.lastInsertRowid)

      db.prepare(`
        INSERT INTO job_applications (
          application_ref, job_id, candidate_id, resume_id, cover_letter,
          preferred_function, preferred_industry, consent_privacy, status, assigned_to, source
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'New', ?, ?)
      `).run(
        applicationRef,
        jobId,
        candidateId,
        resumeId,
        coverLetter,
        preferredFunction,
        preferredIndustry,
        assignedTo,
        jobId ? 'job_detail' : 'careers_general'
      )

      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      fs.rmSync(path.resolve(resumesDir, storedFilename), { force: true })
      throw err
    }

    logActivity(db, {
      actorName: fullName,
      actorEmail: email,
      action: 'application.submitted',
      resourceType: 'job_application',
      resourceId: applicationRef,
      details: { jobId, jobTitle: jobTitle || 'General Resume Pool' },
      ipAddress: ip
    })

    sendJson(res, 201, {
      status: 'success',
      applicationRef,
      message: jobTitle
        ? `Your application for "${jobTitle}" has been submitted successfully. Reference ID: ${applicationRef}.`
        : `Your resume and profile have been submitted to SMRIKAAM WORKFORCE. Reference ID: ${applicationRef}.`
    })
    return true
  }

  // =========================================================================
  // ADMIN RECRUITMENT DASHBOARD & ANALYTICS
  // =========================================================================
  if (pathname === '/api/admin/recruitment/dashboard' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'jobs.read', false)
    if (!admin) return true

    const jobCounts = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS published,
        SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft,
        SUM(CASE WHEN status = 'pending_approval' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS closed,
        SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END) AS archived
      FROM jobs
      WHERE deleted_at IS NULL
    `).get() as Record<string, number | null>

    const appCounts = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END) AS new_cnt,
        SUM(CASE WHEN status = 'Screening' THEN 1 ELSE 0 END) AS screening,
        SUM(CASE WHEN status = 'Shortlisted' THEN 1 ELSE 0 END) AS shortlisted,
        SUM(CASE WHEN status = 'Interview' THEN 1 ELSE 0 END) AS interview,
        SUM(CASE WHEN status = 'Selected' THEN 1 ELSE 0 END) AS selected,
        SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejected,
        SUM(CASE WHEN status = 'Withdrawn' THEN 1 ELSE 0 END) AS withdrawn
      FROM job_applications
    `).get() as Record<string, number | null>

    const resumeCount = (db.prepare('SELECT COUNT(*) AS cnt FROM resume_assets').get() as { cnt: number }).cnt

    const topJobs = db.prepare(`
      SELECT j.id, j.job_ref_id, j.title, j.location, j.status,
             (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.id) AS applications_count
      FROM jobs j
      WHERE j.deleted_at IS NULL
      ORDER BY applications_count DESC, j.id DESC
      LIMIT 8
    `).all()

    const byIndustry = db.prepare(`
      SELECT industry, COUNT(*) AS count
      FROM jobs
      WHERE deleted_at IS NULL
      GROUP BY industry
      ORDER BY count DESC
      LIMIT 8
    `).all()

    const recentApps = db.prepare(`
      SELECT a.id, a.application_ref, a.status, a.created_at,
             c.full_name, c.email, c.total_experience,
             j.title AS job_title
      FROM job_applications a
      JOIN candidate_profiles c ON c.id = a.candidate_id
      LEFT JOIN jobs j ON j.id = a.job_id
      ORDER BY a.id DESC
      LIMIT 8
    `).all()

    sendJson(res, 200, {
      kpis: {
        totalJobs: jobCounts.total || 0,
        publishedJobs: jobCounts.published || 0,
        draftJobs: jobCounts.draft || 0,
        pendingApprovalJobs: jobCounts.pending || 0,
        closedJobs: jobCounts.closed || 0,
        archivedJobs: jobCounts.archived || 0,
        totalApplications: appCounts.total || 0,
        newApplications: appCounts.new_cnt || 0,
        shortlistedCount: appCounts.shortlisted || 0,
        interviewCount: appCounts.interview || 0,
        selectedCount: appCounts.selected || 0,
        totalResumes: resumeCount || 0
      },
      applicationFunnel: [
        { status: 'New', count: appCounts.new_cnt || 0 },
        { status: 'Screening', count: appCounts.screening || 0 },
        { status: 'Shortlisted', count: appCounts.shortlisted || 0 },
        { status: 'Interview', count: appCounts.interview || 0 },
        { status: 'Selected', count: appCounts.selected || 0 },
        { status: 'Rejected', count: appCounts.rejected || 0 },
        { status: 'Withdrawn', count: appCounts.withdrawn || 0 }
      ],
      topJobs,
      byIndustry,
      recentApplications: recentApps
    })
    return true
  }

  // =========================================================================
  // ADMIN JOB CATEGORIES
  // =========================================================================
  if (pathname === '/api/admin/job-categories' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'jobs.read', false)
    if (!admin) return true
    const rows = db.prepare(`
      SELECT jc.*, (SELECT COUNT(*) FROM jobs j WHERE j.category_id = jc.id AND j.deleted_at IS NULL) AS job_count
      FROM job_categories jc
      ORDER BY jc.name ASC
    `).all()
    sendJson(res, 200, { categories: rows })
    return true
  }

  if (pathname === '/api/admin/job-categories' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'jobs.write')
    if (!admin) return true
    const body = await readJsonBody<{ name?: string; description?: string }>(req)
    const name = String(body.name || '').trim()
    const slug = slugify(name)
    if (!name || !slug) {
      sendError(res, 400, 'Category name is required.')
      return true
    }
    if (db.prepare('SELECT id FROM job_categories WHERE slug = ?').get(slug)) {
      sendError(res, 409, 'Job category already exists.')
      return true
    }
    const r = db
      .prepare('INSERT INTO job_categories (name, slug, description) VALUES (?, ?, ?)')
      .run(name, slug, String(body.description || '').trim())
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'job_category.created',
      resourceType: 'job_category',
      resourceId: Number(r.lastInsertRowid),
      details: { name },
      ipAddress: ip
    })
    sendJson(res, 201, { id: Number(r.lastInsertRowid), name, slug })
    return true
  }

  const jcIdMatch = /^\/api\/admin\/job-categories\/(\d+)$/.exec(pathname)
  if (jcIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'jobs.write')
    if (!admin) return true
    const id = Number(jcIdMatch[1])
    const body = await readJsonBody<{ name?: string; description?: string }>(req)
    const name = String(body.name || '').trim()
    if (!name) {
      sendError(res, 400, 'Category name is required.')
      return true
    }
    const slug = slugify(name)
    db.prepare('UPDATE job_categories SET name = ?, slug = ?, description = ? WHERE id = ?').run(
      name,
      slug,
      String(body.description || '').trim(),
      id
    )
    sendJson(res, 200, { ok: true })
    return true
  }

  if (jcIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'jobs.write')
    if (!admin) return true
    db.prepare('DELETE FROM job_categories WHERE id = ?').run(Number(jcIdMatch[1]))
    sendJson(res, 200, { ok: true })
    return true
  }

  // =========================================================================
  // ADMIN JOB MANAGEMENT CRUD & WORKFLOW
  // =========================================================================
  if (pathname === '/api/admin/jobs' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'jobs.read', false)
    if (!admin) return true

    const q = (url.searchParams.get('q') || '').trim().toLowerCase()
    const status = (url.searchParams.get('status') || '').trim()
    const industry = (url.searchParams.get('industry') || '').trim()
    const location = (url.searchParams.get('location') || '').trim().toLowerCase()
    const employmentType = (url.searchParams.get('employmentType') || '').trim()

    const where: string[] = ['j.deleted_at IS NULL']
    const params: Array<string | number> = []

    if (q) {
      where.push('(LOWER(j.title) LIKE ? OR LOWER(j.job_ref_id) LIKE ? OR LOWER(j.location) LIKE ? OR LOWER(j.skills_json) LIKE ?)')
      const like = `%${q}%`
      params.push(like, like, like, like)
    }
    if (status && JOB_STATUSES.has(status)) {
      where.push('j.status = ?')
      params.push(status)
    }
    if (industry) {
      where.push('j.industry = ?')
      params.push(industry)
    }
    if (location) {
      where.push('LOWER(j.location) LIKE ?')
      params.push(`%${location}%`)
    }
    if (employmentType) {
      where.push('j.employment_type = ?')
      params.push(employmentType)
    }

    const rows = db
      .prepare(`
        SELECT j.*,
               jc.name AS category_name,
               u.full_name AS assigned_to_name,
               (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.id) AS applications_count
        FROM jobs j
        LEFT JOIN job_categories jc ON jc.id = j.category_id
        LEFT JOIN admin_users u ON u.id = j.assigned_to
        WHERE ${where.join(' AND ')}
        ORDER BY j.updated_at DESC, j.id DESC
      `)
      .all(...params) as Array<Record<string, unknown>>

    const admins = db
      .prepare('SELECT id, full_name, email FROM admin_users WHERE is_active = 1 ORDER BY full_name ASC')
      .all() as Array<{ id: number; full_name: string; email: string }>

    sendJson(res, 200, {
      jobs: rows.map((r) => mapJobRow(r, true)),
      admins: admins.map((a) => ({ id: a.id, fullName: a.full_name, email: a.email }))
    })
    return true
  }

  const jobIdMatch = /^\/api\/admin\/jobs\/(\d+)$/.exec(pathname)
  if (jobIdMatch && method === 'GET') {
    const admin = requirePermission(db, req, res, 'jobs.read', false)
    if (!admin) return true
    const row = db
      .prepare(`
        SELECT j.*,
               jc.name AS category_name,
               u.full_name AS assigned_to_name,
               (SELECT COUNT(*) FROM job_applications a WHERE a.job_id = j.id) AS applications_count
        FROM jobs j
        LEFT JOIN job_categories jc ON jc.id = j.category_id
        LEFT JOIN admin_users u ON u.id = j.assigned_to
        WHERE j.id = ? AND j.deleted_at IS NULL
      `)
      .get(Number(jobIdMatch[1])) as Record<string, unknown> | undefined
    if (!row) {
      sendError(res, 404, 'Job posting not found.')
      return true
    }
    sendJson(res, 200, { job: mapJobRow(row, true) })
    return true
  }

  if (pathname === '/api/admin/jobs' && method === 'POST') {
    const admin = requirePermission(db, req, res, 'jobs.write')
    if (!admin) return true

    const body = await readJsonBody<Record<string, unknown>>(req)
    const title = String(body.title || '').trim()
    if (!title) {
      sendError(res, 400, 'Job title is required.')
      return true
    }

    const location = String(body.location || 'Coimbatore').trim()
    const allowDuplicate = Boolean(body.allowDuplicate)
    if (!allowDuplicate) {
      const dup = db
        .prepare("SELECT job_ref_id FROM jobs WHERE LOWER(title) = LOWER(?) AND LOWER(location) = LOWER(?) AND status IN ('draft','published') AND deleted_at IS NULL")
        .get(title, location) as { job_ref_id: string } | undefined
      if (dup) {
        sendError(
          res,
          409,
          `An active job with the same title and location already exists (${dup.job_ref_id}). Rename or duplicate explicitly if intentional.`,
          'DUPLICATE_JOB'
        )
        return true
      }
    }

    const jobRefId = body.jobRefId ? String(body.jobRefId).trim().toUpperCase() : generateJobRefId(db)
    if (db.prepare('SELECT 1 FROM jobs WHERE job_ref_id = ?').get(jobRefId)) {
      sendError(res, 409, `Job Reference ID "${jobRefId}" already exists.`)
      return true
    }

    const slug = generateUniqueJobSlug(db, String(body.slug || title))
    const rawStatus = String(body.status || 'draft')
    let status = JOB_STATUSES.has(rawStatus) ? rawStatus : 'draft'
    if (status === 'published' && !hasPermission(admin, 'jobs.publish')) {
      sendError(res, 403, 'Forbidden: missing permission "jobs.publish".')
      return true
    }

    const expRange = parseExperienceRange(body.experienceMin, body.experienceMax, 0, 0)
    if ('error' in expRange) {
      sendError(res, 400, expRange.error)
      return true
    }

    const skills = Array.isArray(body.skills)
      ? body.skills.map((s) => String(s).trim()).filter(Boolean)
      : String(body.skills || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)

    const descHtml = sanitizeRichHtml(String(body.descriptionHtml || ''))
    const publishedAt = status === 'published' ? new Date().toISOString() : null
    const assignedTo = body.assignedTo ? Number(body.assignedTo) : admin.id

    const ins = db.prepare(`
      INSERT INTO jobs (
        job_ref_id, title, slug, summary, description_html, client_name, is_client_confidential,
        category_id, industry, job_function, location, country, employment_type,
        experience_min, experience_max, salary_min, salary_max, salary_currency,
        skills_json, qualifications, responsibilities, openings_count, deadline,
        is_featured, assigned_to, seo_title, seo_description, status, published_at, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      jobRefId,
      title,
      slug,
      String(body.summary || '').trim(),
      descHtml,
      String(body.clientName || '').trim(),
      body.isClientConfidential === false ? 0 : 1,
      body.categoryId ? Number(body.categoryId) : null,
      String(body.industry || 'IT & Technology').trim(),
      String(body.jobFunction || 'Engineering & Technical').trim(),
      location,
      String(body.country || 'India').trim(),
      String(body.employmentType || 'Full-time').trim(),
      expRange.min,
      expRange.max,
      body.salaryMin !== null && body.salaryMin !== undefined && body.salaryMin !== '' ? Number(body.salaryMin) : null,
      body.salaryMax !== null && body.salaryMax !== undefined && body.salaryMax !== '' ? Number(body.salaryMax) : null,
      String(body.salaryCurrency || 'INR').trim().toUpperCase(),
      JSON.stringify(skills),
      String(body.qualifications || '').trim(),
      String(body.responsibilities || '').trim(),
      Math.max(1, Number(body.openingsCount || 1)),
      body.deadline ? String(body.deadline).trim() : null,
      body.isFeatured ? 1 : 0,
      assignedTo,
      String(body.seoTitle || `${title} | SMRIKAAM WORKFORCE`).trim(),
      String(body.seoDescription || body.summary || '').trim(),
      status,
      publishedAt,
      admin.id,
      admin.id
    )

    const newId = Number(ins.lastInsertRowid)
    if (status === 'published') cache.invalidate()

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'job.created',
      resourceType: 'job',
      resourceId: jobRefId,
      details: { id: newId, title, slug, status },
      ipAddress: ip
    })

    sendJson(res, 201, { id: newId, jobRefId, slug, status })
    return true
  }

  if (jobIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'jobs.write')
    if (!admin) return true

    const id = Number(jobIdMatch[1])
    const existing = db.prepare('SELECT * FROM jobs WHERE id = ? AND deleted_at IS NULL').get(id) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Job posting not found.')
      return true
    }

    const body = await readJsonBody<Record<string, unknown>>(req)
    const title = body.title !== undefined ? String(body.title).trim() : String(existing.title)
    if (!title) {
      sendError(res, 400, 'Job title cannot be empty.')
      return true
    }

    const slug = body.slug !== undefined ? generateUniqueJobSlug(db, String(body.slug), id) : String(existing.slug)
    let status = String(existing.status)
    let publishedAt = existing.published_at ? String(existing.published_at) : null

    if (body.status !== undefined && JOB_STATUSES.has(String(body.status))) {
      const nextStatus = String(body.status)
      if (nextStatus !== status && (nextStatus === 'published' || nextStatus === 'closed' || nextStatus === 'archived')) {
        if (!hasPermission(admin, 'jobs.publish')) {
          sendError(res, 403, 'Forbidden: missing permission "jobs.publish".')
          return true
        }
      }
      status = nextStatus
      if (status === 'published' && !publishedAt) publishedAt = new Date().toISOString()
    }

    const skillsJson =
      body.skills !== undefined
        ? JSON.stringify(
            Array.isArray(body.skills)
              ? body.skills.map((s) => String(s).trim()).filter(Boolean)
              : String(body.skills)
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
          )
        : String(existing.skills_json)

    const expRange = parseExperienceRange(
      body.experienceMin,
      body.experienceMax,
      Number(existing.experience_min ?? 0),
      Number(existing.experience_max ?? 0)
    )
    if ('error' in expRange) {
      sendError(res, 400, expRange.error)
      return true
    }

    const descHtml =
      body.descriptionHtml !== undefined
        ? sanitizeRichHtml(String(body.descriptionHtml))
        : String(existing.description_html)

    db.prepare(`
      UPDATE jobs SET
        title = ?, slug = ?, summary = ?, description_html = ?, client_name = ?, is_client_confidential = ?,
        category_id = ?, industry = ?, job_function = ?, location = ?, country = ?, employment_type = ?,
        experience_min = ?, experience_max = ?, salary_min = ?, salary_max = ?, salary_currency = ?,
        skills_json = ?, qualifications = ?, responsibilities = ?, openings_count = ?, deadline = ?,
        is_featured = ?, assigned_to = ?, seo_title = ?, seo_description = ?, status = ?, published_at = ?,
        updated_by = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      title,
      slug,
      body.summary !== undefined ? String(body.summary).trim() : String(existing.summary),
      descHtml,
      body.clientName !== undefined ? String(body.clientName).trim() : String(existing.client_name),
      body.isClientConfidential !== undefined ? (body.isClientConfidential ? 1 : 0) : Number(existing.is_client_confidential),
      body.categoryId !== undefined ? (body.categoryId ? Number(body.categoryId) : null) : existing.category_id ? Number(existing.category_id) : null,
      body.industry !== undefined ? String(body.industry).trim() : String(existing.industry),
      body.jobFunction !== undefined ? String(body.jobFunction).trim() : String(existing.job_function),
      body.location !== undefined ? String(body.location).trim() : String(existing.location),
      body.country !== undefined ? String(body.country).trim() : String(existing.country),
      body.employmentType !== undefined ? String(body.employmentType).trim() : String(existing.employment_type),
      expRange.min,
      expRange.max,
      body.salaryMin !== undefined ? (body.salaryMin === '' || body.salaryMin === null ? null : Number(body.salaryMin)) : (existing.salary_min === null ? null : Number(existing.salary_min)),
      body.salaryMax !== undefined ? (body.salaryMax === '' || body.salaryMax === null ? null : Number(body.salaryMax)) : (existing.salary_max === null ? null : Number(existing.salary_max)),
      body.salaryCurrency !== undefined ? String(body.salaryCurrency).trim().toUpperCase() : String(existing.salary_currency),
      skillsJson,
      body.qualifications !== undefined ? String(body.qualifications).trim() : String(existing.qualifications),
      body.responsibilities !== undefined ? String(body.responsibilities).trim() : String(existing.responsibilities),
      body.openingsCount !== undefined ? Math.max(1, Number(body.openingsCount)) : Number(existing.openings_count),
      body.deadline !== undefined ? (body.deadline ? String(body.deadline).trim() : null) : (existing.deadline ? String(existing.deadline) : null),
      body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : Number(existing.is_featured),
      body.assignedTo !== undefined ? (body.assignedTo ? Number(body.assignedTo) : null) : (existing.assigned_to ? Number(existing.assigned_to) : null),
      body.seoTitle !== undefined ? String(body.seoTitle).trim() : String(existing.seo_title),
      body.seoDescription !== undefined ? String(body.seoDescription).trim() : String(existing.seo_description),
      status,
      publishedAt,
      admin.id,
      id
    )

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'job.updated',
      resourceType: 'job',
      resourceId: String(existing.job_ref_id),
      details: { id, title, status },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true, slug, status })
    return true
  }

  const jobStatusMatch = /^\/api\/admin\/jobs\/(\d+)\/status$/.exec(pathname)
  if (jobStatusMatch && method === 'POST') {
    const admin = requirePermission(db, req, res, 'jobs.publish')
    if (!admin) return true
    const id = Number(jobStatusMatch[1])
    const body = await readJsonBody<{ status?: string }>(req)
    const nextStatus = String(body.status || '')
    if (!JOB_STATUSES.has(nextStatus)) {
      sendError(res, 400, 'Invalid job status.')
      return true
    }
    const existing = db.prepare('SELECT id, job_ref_id, title FROM jobs WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; job_ref_id: string; title: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Job posting not found.')
      return true
    }
    db.prepare(`
      UPDATE jobs
      SET status = ?,
          published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, datetime('now')) ELSE published_at END,
          updated_by = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, nextStatus, admin.id, id)

    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: `job.${nextStatus}`,
      resourceType: 'job',
      resourceId: existing.job_ref_id,
      details: { id, title: existing.title, status: nextStatus },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true, status: nextStatus })
    return true
  }

  const jobDupMatch = /^\/api\/admin\/jobs\/(\d+)\/duplicate$/.exec(pathname)
  if (jobDupMatch && method === 'POST') {
    const admin = requirePermission(db, req, res, 'jobs.write')
    if (!admin) return true
    const id = Number(jobDupMatch[1])
    const orig = db.prepare('SELECT * FROM jobs WHERE id = ? AND deleted_at IS NULL').get(id) as
      | Record<string, unknown>
      | undefined
    if (!orig) {
      sendError(res, 404, 'Job posting not found.')
      return true
    }
    const newRef = generateJobRefId(db)
    const newTitle = `${String(orig.title)} (Copy)`
    const newSlug = generateUniqueJobSlug(db, String(orig.slug) + '-copy')

    const ins = db.prepare(`
      INSERT INTO jobs (
        job_ref_id, title, slug, summary, description_html, client_name, is_client_confidential,
        category_id, industry, job_function, location, country, employment_type,
        experience_min, experience_max, salary_min, salary_max, salary_currency,
        skills_json, qualifications, responsibilities, openings_count, deadline,
        is_featured, assigned_to, seo_title, seo_description, status, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'draft', ?, ?)
    `).run(
      newRef,
      newTitle,
      newSlug,
      String(orig.summary || ''),
      String(orig.description_html || ''),
      String(orig.client_name || ''),
      Number(orig.is_client_confidential || 1),
      orig.category_id ? Number(orig.category_id) : null,
      String(orig.industry || ''),
      String(orig.job_function || ''),
      String(orig.location || ''),
      String(orig.country || 'India'),
      String(orig.employment_type || 'Full-time'),
      Number(orig.experience_min || 0),
      Number(orig.experience_max || 0),
      orig.salary_min === null ? null : Number(orig.salary_min),
      orig.salary_max === null ? null : Number(orig.salary_max),
      String(orig.salary_currency || 'INR'),
      String(orig.skills_json || '[]'),
      String(orig.qualifications || ''),
      String(orig.responsibilities || ''),
      Number(orig.openings_count || 1),
      orig.deadline ? String(orig.deadline) : null,
      orig.assigned_to ? Number(orig.assigned_to) : admin.id,
      String(orig.seo_title || ''),
      String(orig.seo_description || ''),
      admin.id,
      admin.id
    )

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'job.duplicated',
      resourceType: 'job',
      resourceId: newRef,
      details: { sourceRef: orig.job_ref_id, newId: Number(ins.lastInsertRowid) },
      ipAddress: ip
    })
    sendJson(res, 201, { id: Number(ins.lastInsertRowid), jobRefId: newRef, slug: newSlug })
    return true
  }

  if (jobIdMatch && method === 'DELETE') {
    const admin = requirePermission(db, req, res, 'jobs.delete')
    if (!admin) return true
    const id = Number(jobIdMatch[1])
    const existing = db.prepare('SELECT id, job_ref_id, title FROM jobs WHERE id = ? AND deleted_at IS NULL').get(id) as
      | { id: number; job_ref_id: string; title: string }
      | undefined
    if (!existing) {
      sendError(res, 404, 'Job posting not found.')
      return true
    }
    db.prepare("UPDATE jobs SET deleted_at = datetime('now'), status = 'archived', updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
      admin.id,
      id
    )
    cache.invalidate()
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'job.deleted',
      resourceType: 'job',
      resourceId: existing.job_ref_id,
      details: { id, title: existing.title },
      ipAddress: ip
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  // =========================================================================
  // ADMIN CANDIDATE APPLICATIONS & RESUME MANAGEMENT
  // =========================================================================
  if (pathname === '/api/admin/applications/export' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'applications.export', false)
    if (!admin) return true

    const rows = db.prepare(`
      SELECT a.application_ref, a.status, a.created_at, a.cover_letter, a.internal_notes,
             c.full_name, c.email, c.phone, c.current_location, c.total_experience,
             c.current_employer, c.current_ctc, c.expected_ctc, c.notice_period, c.linkedin_url,
             j.job_ref_id, j.title AS job_title,
             u.full_name AS assigned_to_name
      FROM job_applications a
      JOIN candidate_profiles c ON c.id = a.candidate_id
      LEFT JOIN jobs j ON j.id = a.job_id
      LEFT JOIN admin_users u ON u.id = a.assigned_to
      ORDER BY a.id DESC
    `).all() as Array<Record<string, unknown>>

    const headers = [
      'Application Ref', 'Status', 'Job Ref', 'Job Title', 'Candidate Name', 'Email', 'Phone',
      'Location', 'Experience', 'Current Employer', 'Current CTC', 'Expected CTC', 'Notice Period',
      'LinkedIn', 'Assigned Recruiter', 'Internal Notes', 'Applied At'
    ]
    const csv = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.application_ref, r.status, r.job_ref_id || 'GENERAL', r.job_title || 'General Resume Pool',
          r.full_name, r.email, r.phone, r.current_location, r.total_experience,
          r.current_employer, r.current_ctc, r.expected_ctc, r.notice_period,
          r.linkedin_url, r.assigned_to_name || '', r.internal_notes, r.created_at
        ]
          .map(escapeCsvCell)
          .join(',')
      )
    ].join('\r\n')

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'applications.exported_csv',
      resourceType: 'job_application',
      details: { count: rows.length },
      ipAddress: ip
    })

    setSecurityHeaders(res)
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="smrikaam-applications-export.csv"')
    res.end(csv)
    return true
  }

  if (pathname === '/api/admin/applications' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'applications.read', false)
    if (!admin) return true

    const q = (url.searchParams.get('q') || '').trim().toLowerCase()
    const status = (url.searchParams.get('status') || '').trim()
    const jobId = (url.searchParams.get('jobId') || '').trim()

    const where: string[] = []
    const params: Array<string | number> = []

    if (q) {
      where.push('(LOWER(c.full_name) LIKE ? OR LOWER(c.email) LIKE ? OR LOWER(a.application_ref) LIKE ? OR LOWER(COALESCE(j.title,\'\')) LIKE ?)')
      const like = `%${q}%`
      params.push(like, like, like, like)
    }
    if (status && APPLICATION_STATUSES.has(status)) {
      where.push('a.status = ?')
      params.push(status)
    }
    if (jobId === 'general') {
      where.push('a.job_id IS NULL')
    } else if (jobId && /^\d+$/.test(jobId)) {
      where.push('a.job_id = ?')
      params.push(Number(jobId))
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const rows = db
      .prepare(`
        SELECT a.*,
               c.full_name, c.email, c.phone, c.current_location, c.total_experience,
               c.current_employer, c.current_ctc, c.expected_ctc, c.notice_period, c.linkedin_url,
               j.job_ref_id, j.title AS job_title,
               r.public_id AS resume_public_id, r.original_name AS resume_name, r.file_size AS resume_size, r.mime_type AS resume_mime,
               u.full_name AS assigned_to_name
        FROM job_applications a
        JOIN candidate_profiles c ON c.id = a.candidate_id
        LEFT JOIN jobs j ON j.id = a.job_id
        LEFT JOIN resume_assets r ON r.id = a.resume_id
        LEFT JOIN admin_users u ON u.id = a.assigned_to
        ${whereSql}
        ORDER BY a.id DESC
      `)
      .all(...params) as Array<Record<string, unknown>>

    const jobs = db
      .prepare('SELECT id, job_ref_id, title FROM jobs WHERE deleted_at IS NULL ORDER BY id DESC')
      .all()
    const admins = db
      .prepare('SELECT id, full_name, email FROM admin_users WHERE is_active = 1 ORDER BY full_name ASC')
      .all() as Array<{ id: number; full_name: string; email: string }>

    sendJson(res, 200, {
      applications: rows.map((r) => ({
        id: Number(r.id),
        applicationRef: String(r.application_ref),
        jobId: r.job_id ? Number(r.job_id) : null,
        jobRefId: r.job_ref_id ? String(r.job_ref_id) : null,
        jobTitle: r.job_title ? String(r.job_title) : 'General Resume Pool',
        fullName: String(r.full_name),
        email: String(r.email),
        phone: String(r.phone || ''),
        currentLocation: String(r.current_location || ''),
        totalExperience: String(r.total_experience || ''),
        currentEmployer: String(r.current_employer || ''),
        currentCtc: String(r.current_ctc || ''),
        expectedCtc: String(r.expected_ctc || ''),
        noticePeriod: String(r.notice_period || ''),
        linkedinUrl: String(r.linkedin_url || ''),
        coverLetter: String(r.cover_letter || ''),
        preferredFunction: String(r.preferred_function || ''),
        preferredIndustry: String(r.preferred_industry || ''),
        resumePublicId: r.resume_public_id ? String(r.resume_public_id) : null,
        resumeName: r.resume_name ? String(r.resume_name) : null,
        resumeSize: r.resume_size ? Number(r.resume_size) : 0,
        status: String(r.status),
        assignedTo: r.assigned_to ? Number(r.assigned_to) : null,
        assignedToName: r.assigned_to_name ? String(r.assigned_to_name) : null,
        internalNotes: String(r.internal_notes || ''),
        notesHistory: safeJsonParse<Array<{ author: string; text: string; createdAt: string }>>(
          r.notes_history_json,
          []
        ),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at)
      })),
      jobs,
      admins: admins.map((a) => ({ id: a.id, fullName: a.full_name, email: a.email }))
    })
    return true
  }

  const appIdMatch = /^\/api\/admin\/applications\/(\d+)$/.exec(pathname)
  if (appIdMatch && method === 'PUT') {
    const admin = requirePermission(db, req, res, 'applications.write')
    if (!admin) return true
    const id = Number(appIdMatch[1])
    const existing = db.prepare('SELECT * FROM job_applications WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined
    if (!existing) {
      sendError(res, 404, 'Application not found.')
      return true
    }

    const body = await readJsonBody<{
      status?: string
      assignedTo?: number | null
      appendNote?: string
    }>(req)

    const nextStatus = body.status !== undefined ? String(body.status) : String(existing.status)
    if (!APPLICATION_STATUSES.has(nextStatus)) {
      sendError(res, 400, 'Invalid application status.')
      return true
    }

    const nextAssigned =
      body.assignedTo !== undefined
        ? body.assignedTo
          ? Number(body.assignedTo)
          : null
        : existing.assigned_to
          ? Number(existing.assigned_to)
          : null

    let history = safeJsonParse<Array<{ author: string; text: string; createdAt: string }>>(
      existing.notes_history_json,
      []
    )
    let internalNotes = String(existing.internal_notes || '')
    if (body.appendNote && body.appendNote.trim()) {
      internalNotes = body.appendNote.trim().slice(0, 2000)
      history = [{ author: admin.fullName, text: internalNotes, createdAt: new Date().toISOString() }, ...history]
    }

    db.prepare(`
      UPDATE job_applications
      SET status = ?, assigned_to = ?, internal_notes = ?, notes_history_json = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, nextAssigned, internalNotes, JSON.stringify(history), id)

    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'application.updated',
      resourceType: 'job_application',
      resourceId: String(existing.application_ref),
      details: { status: nextStatus, assignedTo: nextAssigned },
      ipAddress: ip
    })

    sendJson(res, 200, { ok: true })
    return true
  }

  // Admin Resume List (never exposes disk path)
  if (pathname === '/api/admin/resumes' && method === 'GET') {
    const admin = requirePermission(db, req, res, 'resumes.read', false)
    if (!admin) return true

    const q = (url.searchParams.get('q') || '').trim().toLowerCase()
    const rows = db.prepare(`
      SELECT r.id, r.public_id, r.original_name, r.mime_type, r.file_size, r.created_at,
             a.application_ref, a.status AS application_status,
             c.full_name AS candidate_name, c.email AS candidate_email, c.total_experience,
             j.title AS job_title
      FROM resume_assets r
      LEFT JOIN job_applications a ON a.resume_id = r.id
      LEFT JOIN candidate_profiles c ON c.id = a.candidate_id
      LEFT JOIN jobs j ON j.id = a.job_id
      ORDER BY r.id DESC
    `).all() as Array<Record<string, unknown>>

    const filtered = q
      ? rows.filter((r) =>
          `${r.original_name} ${r.candidate_name || ''} ${r.candidate_email || ''} ${r.job_title || ''}`
            .toLowerCase()
            .includes(q)
        )
      : rows

    sendJson(res, 200, { resumes: filtered })
    return true
  }

  // Protected Resume Download (authenticated + resumes.read RBAC + attachment disposition)
  const resumeDlMatch = /^\/api\/admin\/resumes\/([a-zA-Z0-9_-]+)\/download$/.exec(pathname)
  if (resumeDlMatch && method === 'GET') {
    const admin = requirePermission(db, req, res, 'resumes.read', false)
    if (!admin) return true

    const publicId = resumeDlMatch[1]
    const row = db
      .prepare('SELECT stored_filename, original_name, mime_type FROM resume_assets WHERE public_id = ?')
      .get(publicId) as { stored_filename: string; original_name: string; mime_type: string } | undefined
    if (!row) {
      sendError(res, 404, 'Resume not found.')
      return true
    }

    const fullPath = path.resolve(resumesDir, path.basename(row.stored_filename))
    if (!fullPath.startsWith(path.resolve(resumesDir)) || !fs.existsSync(fullPath)) {
      sendError(res, 404, 'Resume file binary not found.')
      return true
    }

    const data = fs.readFileSync(fullPath)
    logActivity(db, {
      actorId: admin.id,
      actorName: admin.fullName,
      actorEmail: admin.email,
      action: 'resume.downloaded',
      resourceType: 'resume_asset',
      resourceId: publicId,
      details: { originalName: row.original_name },
      ipAddress: ip
    })

    const safeDownloadName = row.original_name.replace(/["\r\n]/g, '_')
    setSecurityHeaders(res)
    res.statusCode = 200
    res.setHeader('Content-Type', row.mime_type)
    res.setHeader('Content-Length', String(data.length))
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`)
    res.end(data)
    return true
  }

  return false
}
