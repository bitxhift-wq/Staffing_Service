import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { apiUrl } from '../apiUrl'
import { RichTextEditor } from '../components/RichTextEditor'

export interface JobCategoryItem {
  id: number
  name: string
  slug: string
  description: string
  job_count?: number
}

export interface AdminJob {
  id: number
  jobRefId: string
  title: string
  slug: string
  summary: string
  descriptionHtml: string
  clientName: string
  isClientConfidential: boolean
  categoryId: number | null
  categoryName: string | null
  industry: string
  jobFunction: string
  location: string
  country: string
  employmentType: string
  experienceMin: number
  experienceMax: number
  experienceLabel: string
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string
  skills: string[]
  qualifications: string
  responsibilities: string
  openingsCount: number
  deadline: string | null
  isFeatured: boolean
  assignedTo: number | null
  assignedToName: string | null
  seoTitle: string
  seoDescription: string
  status: 'draft' | 'pending_approval' | 'published' | 'closed' | 'archived' | string
  publishedAt: string | null
  applicationsCount?: number
  createdAt: string
  updatedAt: string
}

export interface AdminApplication {
  id: number
  applicationRef: string
  jobId: number | null
  jobRefId: string | null
  jobTitle: string
  fullName: string
  email: string
  phone: string
  currentLocation: string
  totalExperience: string
  currentEmployer: string
  currentCtc: string
  expectedCtc: string
  noticePeriod: string
  linkedinUrl: string
  coverLetter: string
  preferredFunction: string
  preferredIndustry: string
  resumePublicId: string | null
  resumeName: string | null
  resumeSize: number
  status: string
  assignedTo: number | null
  assignedToName: string | null
  internalNotes: string
  notesHistory: Array<{ author: string; text: string; createdAt: string }>
  createdAt: string
  updatedAt: string
}

const INDUSTRIES = [
  'IT & Technology',
  'Engineering',
  'Manufacturing',
  'Healthcare',
  'Finance & Accounting',
  'Banking & Financial Services',
  'Sales & Marketing',
  'FMCG & Retail',
  'Logistics & Supply Chain',
  'Operations & Administration',
  'Human Resources',
  'Customer Service'
]

const JOB_FUNCTIONS = [
  'Engineering & Technical',
  'IT & Digital',
  'Finance & Accounting',
  'Sales & Marketing',
  'Human Resources & Recruitment',
  'Operations & Administration',
  'Procurement & Supply Chain',
  'Customer Service',
  'Leadership & Executive Search'
]

const EMPLOYMENT_TYPES = ['Full-time', 'Contract', 'Executive Search', 'Part-time', 'Internship']
const APP_STATUSES = ['New', 'Screening', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Withdrawn']

function jobStatusBadge(status: string) {
  if (status === 'published') return 'cms-badge-green'
  if (status === 'draft') return 'cms-badge-amber'
  if (status === 'pending_approval') return 'cms-badge-blue'
  if (status === 'closed') return 'cms-badge-red'
  return 'cms-badge-slate'
}

export function RecruitmentDashboardView({
  onNavigate,
  analyticsOnly = false
}: {
  onNavigate: (module: string) => void
  analyticsOnly?: boolean
}) {
  const [data, setData] = useState<{
    kpis: Record<string, number>
    applicationFunnel: Array<{ status: string; count: number }>
    topJobs: Array<{ id: number; job_ref_id: string; title: string; location: string; status: string; applications_count: number }>
    byIndustry: Array<{ industry: string; count: number }>
    recentApplications: Array<{
      id: number
      application_ref: string
      status: string
      created_at: string
      full_name: string
      email: string
      total_experience: string
      job_title: string | null
    }>
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true)
    apiRequest('/api/admin/recruitment/dashboard')
      .then((res) => setData(res as typeof data))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <div className="cms-card">Loading recruitment metrics...</div>
  if (error || !data) return <div className="cms-alert cms-alert-error">{error || 'Unable to load recruitment dashboard.'}</div>

  const k = data.kpis
  const totalApps = Math.max(1, k.totalApplications || 0)

  return (
    <div>
      {!analyticsOnly && (
        <div className="cms-toolbar-row">
          <div style={{ fontSize: 13, color: '#555555' }}>
            Live recruitment metrics synced directly with the public Careers page.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cms-btn cms-btn-secondary" onClick={() => onNavigate('jobs')}>
              Manage Jobs
            </button>
            <button type="button" className="cms-btn cms-btn-primary" onClick={() => onNavigate('create-job')}>
              + Create New Job
            </button>
          </div>
        </div>
      )}

      <div className="cms-kpi-grid">
        <div className="cms-kpi-card">
          <div className="cms-kpi-top"><span className="cms-kpi-label">Total Jobs</span><span className="cms-kpi-dot" /></div>
          <div className="cms-kpi-value">{k.totalJobs}</div>
          <div className="cms-kpi-foot">{k.draftJobs} draft · {k.closedJobs} closed</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top"><span className="cms-kpi-label">Live Published Jobs</span><span className="cms-kpi-dot" /></div>
          <div className="cms-kpi-value">{k.publishedJobs}</div>
          <div className="cms-kpi-foot">Active on /careers</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top"><span className="cms-kpi-label">Candidate Applications</span><span className="cms-kpi-dot" /></div>
          <div className="cms-kpi-value">{k.totalApplications}</div>
          <div className="cms-kpi-foot">{k.newApplications} new awaiting review</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top"><span className="cms-kpi-label">Shortlisted / Interview</span><span className="cms-kpi-dot" /></div>
          <div className="cms-kpi-value">{(k.shortlistedCount || 0) + (k.interviewCount || 0)}</div>
          <div className="cms-kpi-foot">{k.selectedCount} selected · {k.totalResumes} resumes</div>
        </div>
      </div>

      <div className="cms-grid-2">
        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Hiring Pipeline Funnel</h3>
              <p className="cms-card-sub">Candidate distribution across recruitment stages</p>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {data.applicationFunnel.map((item) => {
              const pct = k.totalApplications ? Math.round((item.count / totalApps) * 100) : 0
              return (
                <div key={item.status}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                    <strong style={{ textTransform: 'uppercase', fontFamily: 'var(--font-mono, monospace)', fontSize: 11 }}>{item.status}</strong>
                    <span style={{ color: '#555555' }}>{item.count} ({pct}%)</span>
                  </div>
                  <div style={{ height: 8, background: '#f4f4f4', border: '1px solid #d9d9d9' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: '#000000' }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Jobs by Industry</h3>
              <p className="cms-card-sub">Active and draft requisitions grouped by sector</p>
            </div>
          </div>
          {data.byIndustry.length === 0 ? (
            <p style={{ color: '#555555', fontSize: 13 }}>No jobs created yet. Publish a job to track sector distribution.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.byIndustry.map((row) => (
                <div key={row.industry} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#f9f9f9', border: '1px solid #e5e5e5', fontSize: 13 }}>
                  <strong>{row.industry}</strong>
                  <span className="cms-badge">{row.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="cms-grid-2">
        <div className="cms-card">
          <div className="cms-card-header">
            <h3 className="cms-card-title">Top Performing Job Openings</h3>
          </div>
          {data.topJobs.length === 0 ? (
            <p style={{ color: '#555555', fontSize: 13 }}>No jobs posted yet.</p>
          ) : (
            <div className="cms-table-wrap">
              <table className="cms-table">
                <thead>
                  <tr><th>Job ID</th><th>Title</th><th>Location</th><th>Status</th><th>Apps</th></tr>
                </thead>
                <tbody>
                  {data.topJobs.map((j) => (
                    <tr key={j.id}>
                      <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{j.job_ref_id}</td>
                      <td><strong>{j.title}</strong></td>
                      <td>{j.location}</td>
                      <td><span className={`cms-badge ${jobStatusBadge(j.status)}`}>{j.status}</span></td>
                      <td><strong>{j.applications_count}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="cms-card">
          <div className="cms-card-header">
            <h3 className="cms-card-title">Recent Candidate Applications</h3>
            <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => onNavigate('applications')}>
              View All
            </button>
          </div>
          {data.recentApplications.length === 0 ? (
            <p style={{ color: '#555555', fontSize: 13 }}>No candidate applications received yet.</p>
          ) : (
            <div className="cms-table-wrap">
              <table className="cms-table">
                <thead>
                  <tr><th>Ref</th><th>Candidate</th><th>Role</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.recentApplications.map((a) => (
                    <tr key={a.id}>
                      <td style={{ fontFamily: 'monospace', fontSize: 11.5 }}>{a.application_ref}</td>
                      <td>
                        <div><strong>{a.full_name}</strong></div>
                        <div style={{ fontSize: 11.5, color: '#777777' }}>{a.total_experience}</div>
                      </td>
                      <td>{a.job_title || 'General Pool'}</td>
                      <td><span className="cms-badge">{a.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function JobEditorView({
  initialJob,
  permissions,
  onDone,
  onToast
}: {
  initialJob?: AdminJob | null
  permissions: string[]
  onDone: () => void
  onToast: (msg: string) => void
}) {
  const canPublish = permissions.includes('jobs.publish')
  const [categories, setCategories] = useState<JobCategoryItem[]>([])
  const [admins, setAdmins] = useState<Array<{ id: number; fullName: string; email: string }>>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [form, setForm] = useState({
    id: initialJob?.id,
    jobRefId: initialJob?.jobRefId || '',
    title: initialJob?.title || '',
    slug: initialJob?.slug || '',
    summary: initialJob?.summary || '',
    descriptionHtml: initialJob?.descriptionHtml || '<p></p>',
    clientName: initialJob?.clientName || '',
    isClientConfidential: initialJob?.isClientConfidential ?? true,
    categoryId: initialJob?.categoryId ? String(initialJob.categoryId) : '',
    industry: initialJob?.industry || 'IT & Technology',
    jobFunction: initialJob?.jobFunction || 'Engineering & Technical',
    location: initialJob?.location || 'Coimbatore',
    country: initialJob?.country || 'India',
    employmentType: initialJob?.employmentType || 'Full-time',
    experienceMin: initialJob?.experienceMin ?? 0,
    experienceMax: initialJob?.experienceMax ?? 2,
    salaryMin: initialJob?.salaryMin !== null && initialJob?.salaryMin !== undefined ? String(initialJob.salaryMin) : '',
    salaryMax: initialJob?.salaryMax !== null && initialJob?.salaryMax !== undefined ? String(initialJob.salaryMax) : '',
    salaryCurrency: initialJob?.salaryCurrency || 'INR',
    skillsText: initialJob?.skills ? initialJob.skills.join(', ') : '',
    qualifications: initialJob?.qualifications || '',
    responsibilities: initialJob?.responsibilities || '',
    openingsCount: initialJob?.openingsCount ?? 1,
    deadline: initialJob?.deadline || '',
    isFeatured: initialJob?.isFeatured ?? false,
    assignedTo: initialJob?.assignedTo ? String(initialJob.assignedTo) : '',
    seoTitle: initialJob?.seoTitle || '',
    seoDescription: initialJob?.seoDescription || '',
    status: initialJob?.status || 'draft'
  })

  useEffect(() => {
    Promise.all([
      apiRequest<{ categories: JobCategoryItem[] }>('/api/admin/job-categories'),
      apiRequest<{ admins: Array<{ id: number; fullName: string; email: string }> }>('/api/admin/jobs')
    ])
      .then(([cRes, jRes]) => {
        setCategories(cRes.categories)
        setAdmins(jRes.admins)
      })
      .catch(() => {})
  }, [])

  const submitJob = async (overrideStatus?: string) => {
    const expMin = Number(form.experienceMin)
    const expMax = Number(form.experienceMax)
    if (!Number.isFinite(expMin) || expMin < 0) {
      setError('Minimum experience must be 0 or greater.')
      return
    }
    if (!Number.isFinite(expMax) || expMax < 0) {
      setError('Maximum experience must be 0 or greater.')
      return
    }
    if (expMax < expMin) {
      setError('Maximum experience cannot be less than minimum experience.')
      return
    }

    setSaving(true)
    setError('')
    try {
      const targetStatus = overrideStatus || form.status
      const payload = {
        ...form,
        experienceMin: expMin,
        experienceMax: expMax,
        status: targetStatus,
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        assignedTo: form.assignedTo ? Number(form.assignedTo) : null,
        salaryMin: form.salaryMin === '' ? null : Number(form.salaryMin),
        salaryMax: form.salaryMax === '' ? null : Number(form.salaryMax),
        skills: form.skillsText.split(',').map((s) => s.trim()).filter(Boolean)
      }

      if (form.id) {
        await apiRequest(`/api/admin/jobs/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) })
        onToast(targetStatus === 'published' ? 'Job updated and published live on /careers.' : 'Job posting updated.')
      } else {
        const res = await apiRequest<{ jobRefId: string }>('/api/admin/jobs', { method: 'POST', body: JSON.stringify(payload) })
        onToast(
          targetStatus === 'published'
            ? `Job ${res.jobRefId} published live to /careers.`
            : `Job ${res.jobRefId} saved as ${targetStatus}.`
        )
      }
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">{form.id ? `Edit Job: ${form.jobRefId}` : 'Create New Job Opening'}</h3>
          <p className="cms-card-sub">
            Published jobs appear automatically on the live Careers page and at /careers/&lt;slug&gt;.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="cms-btn cms-btn-secondary" onClick={onDone}>
            Cancel
          </button>
          {form.id && form.slug && (
            <a
              href={`/careers/${form.slug}${form.status !== 'published' ? '?preview=1' : ''}`}
              target="_blank"
              rel="noreferrer"
              className="cms-btn cms-btn-secondary"
            >
              Preview Job ↗
            </a>
          )}
          <button type="button" className="cms-btn cms-btn-secondary" disabled={saving} onClick={() => void submitJob('draft')}>
            Save Draft
          </button>
          {canPublish && form.id && form.status === 'published' && (
            <button type="button" className="cms-btn cms-btn-secondary" disabled={saving} onClick={() => void submitJob('closed')}>
              Close Job
            </button>
          )}
          {canPublish && form.id && form.status !== 'archived' && (
            <button type="button" className="cms-btn cms-btn-secondary" disabled={saving} onClick={() => void submitJob('archived')}>
              Archive Job
            </button>
          )}
          {canPublish && (
            <button type="button" className="cms-btn cms-btn-primary" disabled={saving} onClick={() => void submitJob('published')}>
              {saving ? 'Publishing...' : 'Publish Job ↗'}
            </button>
          )}
        </div>
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-form-grid">
        <div className="cms-field">
          <label>Job Title *</label>
          <input type="text" className="cms-input" required placeholder="e.g. Senior Data Engineer" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </div>
        <div className="cms-field">
          <label>Unique Job Reference ID (leave blank to auto-generate)</label>
          <input type="text" className="cms-input" placeholder="SW-2026-0001" value={form.jobRefId} onChange={(e) => setForm({ ...form, jobRefId: e.target.value })} />
        </div>
        <div className="cms-field">
          <label>URL Slug (SEO friendly)</label>
          <input type="text" className="cms-input" placeholder="data-engineer" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
        </div>
        <div className="cms-field">
          <label>Job Category</label>
          <select className="cms-select" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
            <option value="">Uncategorized</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        <div className="cms-field">
          <label>Industry *</label>
          <select className="cms-select" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })}>
            {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        </div>
        <div className="cms-field">
          <label>Job Function *</label>
          <select className="cms-select" value={form.jobFunction} onChange={(e) => setForm({ ...form, jobFunction: e.target.value })}>
            {JOB_FUNCTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>

        <div className="cms-field">
          <label>Location *</label>
          <input type="text" className="cms-input" placeholder="Coimbatore / Remote / Hybrid" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
        </div>
        <div className="cms-field">
          <label>Country</label>
          <input type="text" className="cms-input" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
        </div>

        <div className="cms-field">
          <label>Employment Type</label>
          <select className="cms-select" value={form.employmentType} onChange={(e) => setForm({ ...form, employmentType: e.target.value })}>
            {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="cms-field">
          <label>Number of Openings</label>
          <input type="number" min={1} className="cms-input" value={form.openingsCount} onChange={(e) => setForm({ ...form, openingsCount: Number(e.target.value) })} />
        </div>

        <div className="cms-field">
          <label>Experience Minimum (Years — 0 = Fresher, 0.5 = 6 months)</label>
          <input type="number" min={0} step="any" className="cms-input" value={form.experienceMin} onChange={(e) => setForm({ ...form, experienceMin: Number(e.target.value) })} />
        </div>
        <div className="cms-field">
          <label>Experience Maximum (Years)</label>
          <input type="number" min={0} step="any" className="cms-input" value={form.experienceMax} onChange={(e) => setForm({ ...form, experienceMax: Number(e.target.value) })} />
        </div>

        <div className="cms-field">
          <label>Salary Range (Min – Max)</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input type="number" className="cms-input" placeholder="Min" value={form.salaryMin} onChange={(e) => setForm({ ...form, salaryMin: e.target.value })} />
            <input type="number" className="cms-input" placeholder="Max" value={form.salaryMax} onChange={(e) => setForm({ ...form, salaryMax: e.target.value })} />
            <select className="cms-select" style={{ width: 96 }} value={form.salaryCurrency} onChange={(e) => setForm({ ...form, salaryCurrency: e.target.value })}>
              <option value="INR">INR</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="AED">AED</option>
              <option value="SGD">SGD</option>
            </select>
          </div>
        </div>
        <div className="cms-field">
          <label>Application Deadline</label>
          <input type="date" className="cms-input" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
        </div>

        <div className="cms-field">
          <label>Client Name (Optional)</label>
          <input type="text" className="cms-input" placeholder="Client organization" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} />
        </div>
        <div className="cms-field">
          <label>Assigned Recruiter / Admin</label>
          <select className="cms-select" value={form.assignedTo} onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}>
            <option value="">Unassigned</option>
            {admins.map((a) => <option key={a.id} value={a.id}>{a.fullName} ({a.email})</option>)}
          </select>
        </div>

        <div className="cms-field">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={form.isClientConfidential} onChange={(e) => setForm({ ...form, isClientConfidential: e.target.checked })} />
            Hide Client Name on Public Careers Page (Confidential)
          </label>
        </div>
        <div className="cms-field">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={form.isFeatured} onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })} />
            Mark as Featured Job
          </label>
        </div>

        <div className="cms-field cms-field-full">
          <label>Required Skills (comma-separated)</label>
          <input type="text" className="cms-input" placeholder="Python, Spark, SQL, AWS, Snowflake" value={form.skillsText} onChange={(e) => setForm({ ...form, skillsText: e.target.value })} />
        </div>

        <div className="cms-field cms-field-full">
          <label>Short Job Summary (displayed on Careers card)</label>
          <textarea className="cms-textarea" rows={2} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
        </div>

        <div className="cms-field cms-field-full">
          <label>Full Job Description (Rich Text)</label>
          <RichTextEditor value={form.descriptionHtml} onChange={(html) => setForm({ ...form, descriptionHtml: html })} />
        </div>

        <div className="cms-field">
          <label>Key Responsibilities (one per line)</label>
          <textarea className="cms-textarea" rows={4} value={form.responsibilities} onChange={(e) => setForm({ ...form, responsibilities: e.target.value })} />
        </div>
        <div className="cms-field">
          <label>Qualifications (one per line)</label>
          <textarea className="cms-textarea" rows={4} value={form.qualifications} onChange={(e) => setForm({ ...form, qualifications: e.target.value })} />
        </div>

        <div className="cms-field">
          <label>SEO Meta Title</label>
          <input type="text" className="cms-input" value={form.seoTitle} onChange={(e) => setForm({ ...form, seoTitle: e.target.value })} />
        </div>
        <div className="cms-field">
          <label>Job Status</label>
          <select className="cms-select" disabled={!canPublish && form.status === 'published'} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            <option value="draft">Draft</option>
            <option value="pending_approval">Pending Approval</option>
            {canPublish && <option value="published">Published</option>}
            {canPublish && <option value="closed">Closed</option>}
            {canPublish && <option value="archived">Archived</option>}
          </select>
        </div>
        <div className="cms-field cms-field-full">
          <label>SEO Meta Description</label>
          <textarea className="cms-textarea" rows={2} value={form.seoDescription} onChange={(e) => setForm({ ...form, seoDescription: e.target.value })} />
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22, paddingTop: 18, borderTop: '1px solid #e5e5e5' }}>
        <button type="button" className="cms-btn cms-btn-secondary" onClick={onDone}>Cancel</button>
        <button type="button" className="cms-btn cms-btn-secondary" disabled={saving} onClick={() => void submitJob('draft')}>
          Save Draft
        </button>
        <button type="button" className="cms-btn cms-btn-primary" disabled={saving} onClick={() => void submitJob()}>
          {saving ? 'Saving...' : 'Save Job Posting'}
        </button>
      </div>
    </div>
  )
}

export function JobManagementView({
  permissions,
  onToast,
  onEditJob,
  onCreateNew
}: {
  permissions: string[]
  onToast: (msg: string) => void
  onEditJob: (job: AdminJob) => void
  onCreateNew: () => void
}) {
  const canWrite = permissions.includes('jobs.write')
  const canPublish = permissions.includes('jobs.publish')
  const canDelete = permissions.includes('jobs.delete')

  const [jobs, setJobs] = useState<AdminJob[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [industryFilter, setIndustryFilter] = useState('')

  const loadJobs = async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set('q', search.trim())
      if (statusFilter) qs.set('status', statusFilter)
      if (industryFilter) qs.set('industry', industryFilter)
      const res = await apiRequest<{ jobs: AdminJob[] }>(`/api/admin/jobs?${qs.toString()}`)
      setJobs(res.jobs)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadJobs()
  }, [statusFilter, industryFilter])

  const changeStatus = async (job: AdminJob, status: string) => {
    try {
      await apiRequest(`/api/admin/jobs/${job.id}/status`, { method: 'POST', body: JSON.stringify({ status }) })
      onToast(`Job ${job.jobRefId} marked as ${status}.`)
      await loadJobs()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const duplicateJob = async (job: AdminJob) => {
    try {
      const res = await apiRequest<{ jobRefId: string }>(`/api/admin/jobs/${job.id}/duplicate`, { method: 'POST' })
      onToast(`Duplicated as draft ${res.jobRefId}.`)
      await loadJobs()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const deleteJob = async (job: AdminJob) => {
    if (!window.confirm(`Archive/delete job "${job.title}" (${job.jobRefId})?`)) return
    try {
      await apiRequest(`/api/admin/jobs/${job.id}`, { method: 'DELETE' })
      onToast(`Job ${job.jobRefId} removed.`)
      await loadJobs()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Job Management</h3>
          <p className="cms-card-sub">Create, edit, duplicate, preview, publish, close, and archive openings shown on /careers.</p>
        </div>
        {canWrite && (
          <button type="button" className="cms-btn cms-btn-primary" onClick={onCreateNew}>
            + Create New Job
          </button>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-toolbar-row">
        <div className="cms-filter-group">
          <input type="search" className="cms-input" style={{ width: 240 }} placeholder="Search title, ID, skills..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void loadJobs()}>Search</button>
          <select className="cms-select" style={{ width: 170 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="pending_approval">Pending Approval</option>
            <option value="published">Published</option>
            <option value="closed">Closed</option>
            <option value="archived">Archived</option>
          </select>
          <select className="cms-select" style={{ width: 190 }} value={industryFilter} onChange={(e) => setIndustryFilter(e.target.value)}>
            <option value="">All Industries</option>
            {INDUSTRIES.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <p>Loading jobs...</p>
      ) : jobs.length === 0 ? (
        <div className="cms-alert cms-alert-info" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <span>
            No job openings created yet. Click <strong>+ Create New Job</strong> to create and publish your first role to the live Careers page.
          </span>
          {canWrite && (
            <button type="button" className="cms-btn cms-btn-primary cms-btn-sm" onClick={onCreateNew}>
              + Create New Job
            </button>
          )}
        </div>
      ) : (
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr>
                <th>Job ID</th>
                <th>Job Title</th>
                <th>Location</th>
                <th>Industry</th>
                <th>Type</th>
                <th>Exp</th>
                <th>Apps</th>
                <th>Deadline</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700 }}>{job.jobRefId}</td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{job.title}</div>
                    <div style={{ fontSize: 11.5, color: '#777777' }}>/careers/{job.slug}</div>
                  </td>
                  <td>{job.location}</td>
                  <td>{job.industry}</td>
                  <td>{job.employmentType}</td>
                  <td>{job.experienceLabel}</td>
                  <td><strong>{job.applicationsCount ?? 0}</strong></td>
                  <td style={{ fontSize: 12 }}>{job.deadline || '—'}</td>
                  <td><span className={`cms-badge ${jobStatusBadge(job.status)}`}>{job.status}</span></td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      <a
                        href={`/careers/${job.slug}${job.status !== 'published' ? '?preview=1' : ''}`}
                        target="_blank"
                        rel="noreferrer"
                        className="cms-btn cms-btn-secondary cms-btn-sm"
                      >
                        {job.status === 'published' ? 'Live' : 'Preview'}
                      </a>
                      {canWrite && (
                        <>
                          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => onEditJob(job)}>Edit</button>
                          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void duplicateJob(job)}>Duplicate</button>
                        </>
                      )}
                      {canPublish && job.status !== 'published' && (
                        <button type="button" className="cms-btn cms-btn-primary cms-btn-sm" onClick={() => void changeStatus(job, 'published')}>Publish</button>
                      )}
                      {canPublish && job.status === 'published' && (
                        <>
                          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void changeStatus(job, 'draft')}>Unpublish</button>
                          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void changeStatus(job, 'closed')}>Close</button>
                        </>
                      )}
                      {canPublish && job.status !== 'archived' && (
                        <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void changeStatus(job, 'archived')}>Archive</button>
                      )}
                      {canDelete && (
                        <button type="button" className="cms-btn cms-btn-danger cms-btn-sm" onClick={() => void deleteJob(job)}>Delete</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function ApplicationsView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('applications.write')
  const canExport = permissions.includes('applications.export')
  const canDownloadResume = permissions.includes('resumes.read')

  const [applications, setApplications] = useState<AdminApplication[]>([])
  const [jobs, setJobs] = useState<Array<{ id: number; job_ref_id: string; title: string }>>([])
  const [admins, setAdmins] = useState<Array<{ id: number; fullName: string; email: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [jobFilter, setJobFilter] = useState('')
  const [selected, setSelected] = useState<AdminApplication | null>(null)
  const [noteInput, setNoteInput] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set('q', search.trim())
      if (statusFilter) qs.set('status', statusFilter)
      if (jobFilter) qs.set('jobId', jobFilter)
      const res = await apiRequest<{
        applications: AdminApplication[]
        jobs: Array<{ id: number; job_ref_id: string; title: string }>
        admins: Array<{ id: number; fullName: string; email: string }>
      }>(`/api/admin/applications?${qs.toString()}`)
      setApplications(res.applications)
      setJobs(res.jobs)
      setAdmins(res.admins)
      if (selected) {
        const refreshed = res.applications.find((a) => a.id === selected.id)
        if (refreshed) setSelected(refreshed)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [statusFilter, jobFilter])

  const updateApp = async (app: AdminApplication, patch: { status?: string; assignedTo?: number | null; appendNote?: string }) => {
    try {
      await apiRequest(`/api/admin/applications/${app.id}`, { method: 'PUT', body: JSON.stringify(patch) })
      if (patch.appendNote) setNoteInput('')
      onToast(`Updated application ${app.applicationRef}.`)
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Candidate Applications</h3>
          <p className="cms-card-sub">Review applicants, update hiring stages, assign recruiters, add notes, and download protected resumes.</p>
        </div>
        {canExport && (
          <a href={apiUrl('/api/admin/applications/export')} className="cms-btn cms-btn-primary">
            Export CSV ↓
          </a>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-toolbar-row">
        <div className="cms-filter-group">
          <input type="search" className="cms-input" style={{ width: 230 }} placeholder="Search candidate, email, ref..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void load()}>Search</button>
          <select className="cms-select" style={{ width: 170 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {APP_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="cms-select" style={{ width: 220 }} value={jobFilter} onChange={(e) => setJobFilter(e.target.value)}>
            <option value="">All Jobs</option>
            <option value="general">General Resume Pool</option>
            {jobs.map((j) => <option key={j.id} value={String(j.id)}>{j.job_ref_id} — {j.title}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <p>Loading applications...</p>
      ) : applications.length === 0 ? (
        <div className="cms-alert cms-alert-info">
          No candidate applications yet. Applications submitted on the public Careers page appear here automatically.
        </div>
      ) : (
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr>
                <th>Ref</th>
                <th>Candidate</th>
                <th>Job Opening</th>
                <th>Exp / Notice</th>
                <th>Assigned</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {applications.map((a) => (
                <tr key={a.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 11.5, fontWeight: 700 }}>{a.applicationRef}</td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{a.fullName}</div>
                    <div style={{ fontSize: 11.5, color: '#555555' }}>{a.email} · {a.phone}</div>
                  </td>
                  <td>{a.jobTitle}</td>
                  <td>
                    <div>{a.totalExperience}</div>
                    <div style={{ fontSize: 11.5, color: '#777777' }}>{a.noticePeriod || '—'}</div>
                  </td>
                  <td>{a.assignedToName || 'Unassigned'}</td>
                  <td><span className={`cms-badge ${a.status === 'Selected' || a.status === 'Shortlisted' ? 'cms-badge-green' : a.status === 'Rejected' ? 'cms-badge-red' : ''}`}>{a.status}</span></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setSelected(a)}>Profile</button>
                      {canDownloadResume && a.resumePublicId && (
                        <a href={apiUrl(`/api/admin/resumes/${a.resumePublicId}/download`)} className="cms-btn cms-btn-primary cms-btn-sm">
                          Resume ↓
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="cms-modal-backdrop" onClick={() => setSelected(null)}>
          <div className="cms-modal wide" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>{selected.fullName} · {selected.applicationRef}</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setSelected(null)}>Close</button>
            </div>
            <div className="cms-modal-body">
              <div className="cms-form-grid" style={{ marginBottom: 16 }}>
                <div className="cms-field"><label>Role Applied For</label><input className="cms-input" readOnly value={selected.jobTitle} /></div>
                <div className="cms-field"><label>Location</label><input className="cms-input" readOnly value={selected.currentLocation} /></div>
                <div className="cms-field"><label>Email &amp; Phone</label><input className="cms-input" readOnly value={`${selected.email} / ${selected.phone}`} /></div>
                <div className="cms-field"><label>Experience &amp; Notice</label><input className="cms-input" readOnly value={`${selected.totalExperience} · ${selected.noticePeriod || 'Not specified'}`} /></div>
                <div className="cms-field"><label>Current Employer</label><input className="cms-input" readOnly value={selected.currentEmployer || '—'} /></div>
                <div className="cms-field"><label>Current / Expected CTC</label><input className="cms-input" readOnly value={`${selected.currentCtc || '—'} / ${selected.expectedCtc || '—'}`} /></div>
                {selected.linkedinUrl && (
                  <div className="cms-field cms-field-full">
                    <label>LinkedIn</label>
                    <a href={selected.linkedinUrl} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline', fontSize: 13 }}>{selected.linkedinUrl}</a>
                  </div>
                )}
                {selected.coverLetter && (
                  <div className="cms-field cms-field-full">
                    <label>Cover Letter / Notes</label>
                    <textarea className="cms-textarea" rows={3} readOnly value={selected.coverLetter} />
                  </div>
                )}
                <div className="cms-field">
                  <label>Application Status</label>
                  <select className="cms-select" disabled={!canWrite} value={selected.status} onChange={(e) => void updateApp(selected, { status: e.target.value })}>
                    {APP_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div className="cms-field">
                  <label>Assign Recruiter</label>
                  <select className="cms-select" disabled={!canWrite} value={selected.assignedTo ?? ''} onChange={(e) => void updateApp(selected, { assignedTo: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Unassigned</option>
                    {admins.map((a) => <option key={a.id} value={a.id}>{a.fullName}</option>)}
                  </select>
                </div>
              </div>

              {canDownloadResume && selected.resumePublicId && (
                <div style={{ marginBottom: 16 }}>
                  <a href={apiUrl(`/api/admin/resumes/${selected.resumePublicId}/download`)} className="cms-btn cms-btn-primary">
                    Download Resume ({selected.resumeName}) ↓
                  </a>
                </div>
              )}

              {canWrite && (
                <div style={{ borderTop: '1px solid #e5e5e5', paddingTop: 14, marginBottom: 14 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input type="text" className="cms-input" placeholder="Add screening note or interview feedback..." value={noteInput} onChange={(e) => setNoteInput(e.target.value)} />
                    <button type="button" className="cms-btn cms-btn-primary" disabled={!noteInput.trim()} onClick={() => void updateApp(selected, { appendNote: noteInput.trim() })}>
                      Save Note
                    </button>
                  </div>
                </div>
              )}

              {selected.notesHistory.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {selected.notesHistory.map((n, i) => (
                    <div key={i} style={{ padding: '8px 12px', background: '#f9f9f9', border: '1px solid #e5e5e5' }}>
                      <div style={{ fontSize: 11, color: '#777777' }}><strong>{n.author}</strong> · {n.createdAt.slice(0, 16).replace('T', ' ')}</div>
                      <div style={{ fontSize: 13 }}>{n.text}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function ResumeManagementView() {
  const [resumes, setResumes] = useState<Array<Record<string, unknown>>>([])
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ resumes: Array<Record<string, unknown>> }>(`/api/admin/resumes?q=${encodeURIComponent(q.trim())}`)
      setResumes(res.resumes)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Resume Management</h3>
          <p className="cms-card-sub">Private, access-controlled candidate resume vault. Files are never exposed publicly.</p>
        </div>
      </div>
      {error && <div className="cms-alert cms-alert-error">{error}</div>}
      <div className="cms-toolbar-row">
        <div className="cms-filter-group">
          <input type="search" className="cms-input" style={{ width: 260 }} placeholder="Search filename, candidate, role..." value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void load()}>Search</button>
        </div>
      </div>
      {loading ? (
        <p>Loading resumes...</p>
      ) : resumes.length === 0 ? (
        <div className="cms-alert cms-alert-info">No candidate resumes uploaded yet.</div>
      ) : (
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr><th>Candidate</th><th>Filename</th><th>Role</th><th>Size</th><th>Uploaded</th><th>Download</th></tr>
            </thead>
            <tbody>
              {resumes.map((r) => (
                <tr key={String(r.public_id)}>
                  <td>
                    <div><strong>{String(r.candidate_name || '—')}</strong></div>
                    <div style={{ fontSize: 11.5, color: '#777777' }}>{String(r.candidate_email || '')}</div>
                  </td>
                  <td>{String(r.original_name)}</td>
                  <td>{String(r.job_title || 'General Resume Pool')}</td>
                  <td>{(Number(r.file_size || 0) / 1024).toFixed(0)} KB</td>
                  <td style={{ fontSize: 12 }}>{String(r.created_at || '').slice(0, 16).replace('T', ' ')}</td>
                  <td>
                    <a href={apiUrl(`/api/admin/resumes/${String(r.public_id)}/download`)} className="cms-btn cms-btn-primary cms-btn-sm">
                      Download ↓
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function JobCategoriesView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('jobs.write')
  const [categories, setCategories] = useState<JobCategoryItem[]>([])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  const load = async () => {
    try {
      const res = await apiRequest<{ categories: JobCategoryItem[] }>('/api/admin/job-categories')
      setCategories(res.categories)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setError('')
    try {
      await apiRequest('/api/admin/job-categories', { method: 'POST', body: JSON.stringify({ name: name.trim(), description: description.trim() }) })
      setName('')
      setDescription('')
      onToast('Job category added.')
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const remove = async (cat: JobCategoryItem) => {
    if (!window.confirm(`Delete job category "${cat.name}"?`)) return
    await apiRequest(`/api/admin/job-categories/${cat.id}`, { method: 'DELETE' })
    onToast('Job category removed.')
    await load()
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Job Categories</h3>
          <p className="cms-card-sub">Organize job openings across technical and functional recruitment domains.</p>
        </div>
      </div>
      {error && <div className="cms-alert cms-alert-error">{error}</div>}
      {canWrite && (
        <form onSubmit={add} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
          <input type="text" className="cms-input" style={{ maxWidth: 260 }} placeholder="Category name..." required value={name} onChange={(e) => setName(e.target.value)} />
          <input type="text" className="cms-input" style={{ flex: 1, minWidth: 220 }} placeholder="Short description..." value={description} onChange={(e) => setDescription(e.target.value)} />
          <button type="submit" className="cms-btn cms-btn-primary">+ Add Category</button>
        </form>
      )}
      <div className="cms-table-wrap">
        <table className="cms-table">
          <thead>
            <tr><th>Category Name</th><th>Slug</th><th>Description</th><th>Jobs</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {categories.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.name}</strong></td>
                <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{c.slug}</td>
                <td style={{ color: '#555555' }}>{c.description || '—'}</td>
                <td>{c.job_count ?? 0}</td>
                <td>
                  {canWrite && (
                    <button type="button" className="cms-btn cms-btn-danger cms-btn-sm" onClick={() => void remove(c)}>
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
