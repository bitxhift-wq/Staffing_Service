import React, { useCallback, useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { apiUrl } from '../apiUrl'

export interface RecruitmentJob {
  id: string | number
  jobRefId: string
  title: string
  slug: string
  summary: string
  descriptionHtml: string
  clientName: string
  isClientConfidential: boolean
  categoryId: string | number | null
  categoryName: string | null
  industry: string
  jobFunction: string
  location: string
  country: string
  employmentType: string
  workMode?: string
  shift?: string
  experienceMin: number
  experienceMax: number
  experienceLabel: string
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string
  skills: string[]
  qualifications: string
  responsibilities: string | string[]
  openingsCount: number
  deadline: string | null
  isFeatured: boolean
  assignedTo: string | number | null
  assignedToName: string | null
  seoTitle: string
  seoDescription: string
  status: 'draft' | 'pending_approval' | 'published' | 'closed' | 'archived' | string
  publishedAt: string | null
  applicationsCount?: number
  createdAt: string
  updatedAt: string
}

export interface RecruitmentDashboard {
  kpis: {
    totalJobs: number
    publishedJobs: number
    draftJobs: number
    pendingApprovalJobs: number
    closedJobs: number
    archivedJobs: number
    totalApplications: number
    newApplications: number
    shortlistedCount: number
    interviewCount: number
    selectedCount: number
    totalResumes: number
  }
  applicationFunnel: Array<{ status: string; count: number }>
}

export interface CandidateApplication {
  id: string | number
  applicationRef: string
  jobId: string | number | null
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
  hasCrmResume?: boolean
  crmSyncStatus?: string
  crmReferenceId?: string
  crmSyncError?: string
  status: string
  assignedTo: string | number | null
  assignedToName: string | null
  internalNotes: string
  notesHistory: Array<{ author: string; text: string; createdAt: string }>
  createdAt: string
  updatedAt: string
}

interface AdminLite {
  id: string | number
  fullName: string
  email: string
}

const EMPLOYMENT_TYPES = ['Full-time', 'Contract', 'Contract-to-Hire', 'Part-time', 'Remote', 'Hybrid']
const APP_STATUSES = ['New', 'Screening', 'Shortlisted', 'Interview', 'Selected', 'Rejected', 'Withdrawn']

function jobStatusBadge(status: string): string {
  switch (status) {
    case 'published':
      return 'cms-badge-green'
    case 'draft':
      return 'cms-badge-slate'
    case 'pending_approval':
      return 'cms-badge-amber'
    case 'closed':
      return 'cms-badge-red'
    case 'archived':
      return 'cms-badge-slate'
    default:
      return 'cms-badge-blue'
  }
}

function appStatusBadge(status: string): string {
  switch (status) {
    case 'New':
      return 'cms-badge-orange'
    case 'Screening':
      return 'cms-badge-blue'
    case 'Shortlisted':
      return 'cms-badge-amber'
    case 'Interview':
      return 'cms-badge-blue'
    case 'Selected':
      return 'cms-badge-green'
    case 'Rejected':
      return 'cms-badge-red'
    default:
      return 'cms-badge-slate'
  }
}

function emptyJobDraft() {
  return {
    title: '',
    jobRefId: '',
    summary: '',
    descriptionHtml: '',
    clientName: '',
    isClientConfidential: true,
    industry: 'IT & Technology',
    jobFunction: 'Engineering & Technical',
    location: 'Coimbatore',
    country: 'India',
    employmentType: 'Full-time',
    workMode: '',
    shift: '',
    experienceMin: 0,
    experienceMax: 0,
    salaryMin: '' as string | number,
    salaryMax: '' as string | number,
    salaryCurrency: 'INR',
    skills: '',
    qualifications: '',
    responsibilities: '',
    openingsCount: 1,
    deadline: '',
    isFeatured: false,
    seoTitle: '',
    seoDescription: '',
    status: 'draft'
  }
}

export function JobsManagementView({
  permissions,
  onToast,
  onNavigate,
  autoOpenCreate = false,
  onConsumedCreate
}: {
  permissions: string[]
  onToast: (msg: string) => void
  onNavigate: (module: string) => void
  autoOpenCreate?: boolean
  onConsumedCreate?: () => void
}) {
  const canWrite = permissions.includes('jobs.write') || permissions.includes('*')
  const canPublish = permissions.includes('jobs.publish') || permissions.includes('*')

  const [jobs, setJobs] = useState<RecruitmentJob[]>([])
  const [stats, setStats] = useState<RecruitmentDashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')

  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | number | null>(null)
  const [formTab, setFormTab] = useState<'core' | 'details' | 'seo'>('core')
  const [draft, setDraft] = useState(emptyJobDraft())
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set('q', search.trim())
      if (statusFilter) qs.set('status', statusFilter)
      if (typeFilter) qs.set('employmentType', typeFilter)

      const [jobsRes, dashRes] = await Promise.all([
        apiRequest<{ jobs: RecruitmentJob[] }>(`/api/admin/jobs${qs.toString() ? `?${qs.toString()}` : ''}`),
        apiRequest<RecruitmentDashboard>('/api/admin/recruitment/dashboard')
      ])
      setJobs(jobsRes.jobs || [])
      setStats(dashRes)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter, typeFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const openCreateModal = useCallback(() => {
    setEditingId(null)
    setDraft(emptyJobDraft())
    setFormTab('core')
    setFormError('')
    setModalOpen(true)
  }, [])

  useEffect(() => {
    if (autoOpenCreate) {
      openCreateModal()
      onConsumedCreate?.()
    }
  }, [autoOpenCreate, openCreateModal, onConsumedCreate])

  const openEditModal = (job: RecruitmentJob) => {
    setEditingId(job.id)
    const normalizedSkills = Array.isArray(job.skills) ? job.skills.join(', ') : String(job.skills || '')
    const normalizedResp = Array.isArray(job.responsibilities)
      ? job.responsibilities.join('\n')
      : String(job.responsibilities || '')
    setDraft({
      title: job.title || '',
      jobRefId: job.jobRefId || '',
      summary: job.summary || '',
      descriptionHtml: job.descriptionHtml || '',
      clientName: job.clientName || '',
      isClientConfidential: job.isClientConfidential ?? true,
      industry: job.industry || '',
      jobFunction: job.jobFunction || '',
      location: job.location || '',
      country: job.country || 'India',
      employmentType: job.employmentType || 'Full-time',
      workMode: job.workMode || '',
      shift: job.shift || '',
      experienceMin: Number(job.experienceMin) || 0,
      experienceMax: Number(job.experienceMax) || 0,
      salaryMin: job.salaryMin ?? '',
      salaryMax: job.salaryMax ?? '',
      salaryCurrency: job.salaryCurrency || 'INR',
      skills: normalizedSkills,
      qualifications: job.qualifications || '',
      responsibilities: normalizedResp,
      openingsCount: Math.max(1, Number(job.openingsCount) || 1),
      deadline: job.deadline ? String(job.deadline).slice(0, 10) : '',
      isFeatured: Boolean(job.isFeatured),
      seoTitle: job.seoTitle || '',
      seoDescription: job.seoDescription || '',
      status: job.status || 'draft'
    })
    setFormTab('core')
    setFormError('')
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.title.trim()) {
      setFormTab('core')
      setFormError('Position title is required.')
      return
    }
    const expMin = Number(draft.experienceMin)
    const expMax = Number(draft.experienceMax)
    if (!Number.isFinite(expMin) || expMin < 0) {
      setFormTab('core')
      setFormError('Minimum experience must be 0 or greater.')
      return
    }
    if (!Number.isFinite(expMax) || expMax < 0) {
      setFormTab('core')
      setFormError('Maximum experience must be 0 or greater.')
      return
    }
    if (expMax < expMin) {
      setFormTab('core')
      setFormError('Maximum experience cannot be less than minimum experience.')
      return
    }
    const salMin = draft.salaryMin === '' ? null : Number(draft.salaryMin)
    const salMax = draft.salaryMax === '' ? null : Number(draft.salaryMax)
    if (salMin !== null && salMax !== null && salMax < salMin) {
      setFormTab('seo')
      setFormError('Maximum salary cannot be less than minimum salary.')
      return
    }

    setSaving(true)
    setFormError('')
    try {
      const skillsArray = draft.skills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const responsibilitiesArray = draft.responsibilities
        .split(/\r?\n/)
        .map((line) => line.replace(/^[-•*]\s*/, '').trim())
        .filter(Boolean)

      const payload = {
        ...draft,
        title: draft.title.trim(),
        department: draft.jobFunction.trim(),
        description: draft.summary.trim(),
        experienceMin: expMin,
        experienceMax: expMax,
        openingsCount: Math.max(1, Number(draft.openingsCount) || 1),
        salaryMin: salMin,
        salaryMax: salMax,
        skills: skillsArray,
        requirements: skillsArray,
        responsibilities: responsibilitiesArray,
        deadline: draft.deadline || null,
        applicationDeadline: draft.deadline || null
      }

      if (editingId) {
        await apiRequest(`/api/admin/jobs/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        })
        onToast('Job requisition updated.')
      } else {
        await apiRequest('/api/admin/jobs', {
          method: 'POST',
          body: JSON.stringify(payload)
        })
        onToast('New job requisition created.')
      }
      setModalOpen(false)
      await loadData()
    } catch (err) {
      setFormError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (job: RecruitmentJob, nextStatus: string) => {
    try {
      await apiRequest(`/api/admin/jobs/${job.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus })
      })
      onToast(`${job.jobRefId} marked as ${nextStatus}.`)
      await loadData()
    } catch (err) {
      onToast((err as Error).message)
    }
  }

  const handleDuplicate = async (job: RecruitmentJob) => {
    try {
      await apiRequest(`/api/admin/jobs/${job.id}/duplicate`, { method: 'POST' })
      onToast(`Duplicated ${job.jobRefId} as a new draft.`)
      await loadData()
    } catch (err) {
      onToast((err as Error).message)
    }
  }

  const kpis = stats?.kpis

  return (
    <div>
      {/* 6 Recruitment KPI Cards */}
      <div className="cms-kpi-grid cols-6">
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Jobs</span>
            <span className="cms-kpi-dot" />
          </div>
          <div className="cms-kpi-value">{kpis?.totalJobs ?? '—'}</div>
          <div className="cms-kpi-foot">All requisitions</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Active Jobs</span>
            <span className="cms-kpi-dot green" />
          </div>
          <div className="cms-kpi-value">{kpis?.publishedJobs ?? '—'}</div>
          <div className="cms-kpi-foot">Live on careers</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Draft Jobs</span>
            <span className="cms-kpi-dot muted" />
          </div>
          <div className="cms-kpi-value">{kpis?.draftJobs ?? '—'}</div>
          <div className="cms-kpi-foot">Unpublished drafts</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Closed Jobs</span>
            <span className="cms-kpi-dot amber" />
          </div>
          <div className="cms-kpi-value">{kpis?.closedJobs ?? '—'}</div>
          <div className="cms-kpi-foot">Completed mandates</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Applications</span>
            <span className="cms-kpi-dot" />
          </div>
          <div className="cms-kpi-value">{kpis?.totalApplications ?? '—'}</div>
          <div className="cms-kpi-foot">Candidate pipeline</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Pending Reviews</span>
            <span className="cms-kpi-dot amber" />
          </div>
          <div className="cms-kpi-value">{kpis?.newApplications ?? '—'}</div>
          <div className="cms-kpi-foot">Awaiting screening</div>
        </div>
      </div>

      {/* Job Table Card */}
      <div className="cms-card">
        <div className="cms-toolbar-row">
          <div className="cms-filter-group">
            <input
              type="search"
              className="cms-input"
              style={{ width: 250 }}
              placeholder="Search ID, position, location, skills..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="cms-select"
              style={{ width: 170 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="published">Active / Published</option>
              <option value="draft">Draft</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="closed">Closed</option>
              <option value="archived">Archived</option>
            </select>
            <select
              className="cms-select"
              style={{ width: 170 }}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">All Employment Types</option>
              {EMPLOYMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="cms-filter-group">
            <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => onNavigate('applications')}>
              Candidate Applications
            </button>
            {canWrite && (
              <button type="button" className="cms-btn cms-btn-primary cms-btn-sm" onClick={openCreateModal}>
                + Create Job
              </button>
            )}
          </div>
        </div>

        {error && <div className="cms-alert cms-alert-error">{error}</div>}

        {loading ? (
          <div className="cms-loading-block" style={{ padding: '12px 0' }}>
            <div className="cms-skeleton" style={{ width: '100%', height: 34 }} />
            <div className="cms-skeleton" style={{ width: '100%', height: 44 }} />
            <div className="cms-skeleton" style={{ width: '100%', height: 44 }} />
            <div className="cms-skeleton" style={{ width: '92%', height: 44 }} />
          </div>
        ) : jobs.length === 0 ? (
          <div className="cms-empty-state">
            <h4 className="cms-empty-title">No Job Requisitions Found</h4>
            <p className="cms-empty-desc">
              {search || statusFilter || typeFilter
                ? 'Adjust your filters or search query to view matching roles.'
                : 'Create your first role requisition to publish openings to the SMRIKAAM Careers page.'}
            </p>
            {canWrite && (
              <button type="button" className="cms-btn cms-btn-primary" onClick={openCreateModal}>
                + Create First Job
              </button>
            )}
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th>Job ID</th>
                  <th>Position</th>
                  <th>Location</th>
                  <th>Employment Type</th>
                  <th>Experience</th>
                  <th>Applications</th>
                  <th>Status</th>
                  <th>Deadline</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <span className="cms-mono" style={{ fontWeight: 600 }}>
                        {job.jobRefId}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--sw-black)' }}>{job.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--sw-ink-muted)' }}>
                        {job.industry} · {job.openingsCount} opening{job.openingsCount === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td>{job.location || '—'}</td>
                    <td>{job.employmentType}</td>
                    <td>{job.experienceLabel || (job.experienceMin === 0 && job.experienceMax === 0 ? '0 Years (Fresher)' : '—')}</td>
                    <td>
                      <span className="cms-mono" style={{ fontWeight: 600 }}>
                        {job.applicationsCount ?? 0}
                      </span>
                    </td>
                    <td>
                      <span className={`cms-badge ${jobStatusBadge(job.status)}`}>
                        {job.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="cms-mono" style={{ fontSize: 11.5, color: 'var(--sw-ink-muted)' }}>
                      {job.deadline ? job.deadline.slice(0, 10) : 'Open'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, flexWrap: 'nowrap' }}>
                        {canWrite && (
                          <button type="button" className="cms-btn cms-btn-ghost cms-btn-sm" onClick={() => openEditModal(job)}>
                            Edit
                          </button>
                        )}
                        {canPublish && job.status !== 'published' && (
                          <button
                            type="button"
                            className="cms-btn cms-btn-primary cms-btn-sm"
                            onClick={() => handleStatusChange(job, 'published')}
                          >
                            Publish
                          </button>
                        )}
                        {canPublish && job.status === 'published' && (
                          <button
                            type="button"
                            className="cms-btn cms-btn-secondary cms-btn-sm"
                            onClick={() => handleStatusChange(job, 'closed')}
                          >
                            Close
                          </button>
                        )}
                        {canWrite && (
                          <button
                            type="button"
                            className="cms-btn cms-btn-ghost cms-btn-sm"
                            title="Duplicate as draft"
                            onClick={() => handleDuplicate(job)}
                          >
                            Copy
                          </button>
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

      {/* Create / Edit Job Modal */}
      {modalOpen && (
        <div className="cms-modal-backdrop" onClick={() => !saving && setModalOpen(false)}>
          <div className="cms-modal wide" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <div>
                <h3>{editingId ? 'Edit Job Requisition' : 'Create New Job Requisition'}</h3>
                <div className="cms-card-sub">
                  {editingId ? `Updating ${draft.jobRefId}` : 'Publish structured openings directly to /careers'}
                </div>
              </div>
              <button type="button" className="cms-btn cms-btn-ghost cms-btn-sm" onClick={() => setModalOpen(false)}>
                Close ✕
              </button>
            </div>

            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="cms-modal-body">
                {formError && <div className="cms-alert cms-alert-error">{formError}</div>}

                <div className="cms-tabs">
                  <button type="button" className={`cms-tab ${formTab === 'core' ? 'active' : ''}`} onClick={() => setFormTab('core')}>
                    1. Role &amp; Logistics
                  </button>
                  <button type="button" className={`cms-tab ${formTab === 'details' ? 'active' : ''}`} onClick={() => setFormTab('details')}>
                    2. Description &amp; Skills
                  </button>
                  <button type="button" className={`cms-tab ${formTab === 'seo' ? 'active' : ''}`} onClick={() => setFormTab('seo')}>
                    3. Compensation &amp; SEO
                  </button>
                </div>

                {formTab === 'core' && (
                  <div className="cms-form-grid">
                    <div className="cms-field cms-field-full">
                      <label>Position Title *</label>
                      <input
                        type="text"
                        className="cms-input"
                        required
                        placeholder="e.g. Senior React & TypeScript Engineer"
                        value={draft.title}
                        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Job ID (optional auto-generated)</label>
                      <input
                        type="text"
                        className="cms-input cms-mono"
                        placeholder="SW-2026-0001"
                        disabled={Boolean(editingId)}
                        value={draft.jobRefId}
                        onChange={(e) => setDraft({ ...draft, jobRefId: e.target.value.toUpperCase() })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Publication Status</label>
                      <select
                        className="cms-select"
                        value={draft.status}
                        onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                      >
                        <option value="draft">Draft</option>
                        <option value="pending_approval">Pending Approval</option>
                        {canPublish && <option value="published">Published (Live)</option>}
                        <option value="closed">Closed</option>
                        <option value="archived">Archived</option>
                      </select>
                    </div>
                    <div className="cms-field">
                      <label>Location</label>
                      <input
                        type="text"
                        className="cms-input"
                        placeholder="Coimbatore / Bengaluru / Remote"
                        value={draft.location}
                        onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Employment Type</label>
                      <select
                        className="cms-select"
                        value={draft.employmentType}
                        onChange={(e) => setDraft({ ...draft, employmentType: e.target.value })}
                      >
                        {EMPLOYMENT_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="cms-field">
                      <label>Min Experience (Years — 0 = Fresher, 0.5 = 6 months)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className="cms-input"
                        value={draft.experienceMin}
                        onChange={(e) => setDraft({ ...draft, experienceMin: Number(e.target.value) })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Max Experience (Years)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className="cms-input"
                        value={draft.experienceMax}
                        onChange={(e) => setDraft({ ...draft, experienceMax: Number(e.target.value) })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Industry / Sector</label>
                      <input
                        type="text"
                        className="cms-input"
                        value={draft.industry}
                        onChange={(e) => setDraft({ ...draft, industry: e.target.value })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Job Function</label>
                      <input
                        type="text"
                        className="cms-input"
                        value={draft.jobFunction}
                        onChange={(e) => setDraft({ ...draft, jobFunction: e.target.value })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Number of Openings</label>
                      <input
                        type="number"
                        min={1}
                        className="cms-input"
                        value={draft.openingsCount}
                        onChange={(e) => setDraft({ ...draft, openingsCount: Number(e.target.value) })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Application Deadline</label>
                      <input
                        type="date"
                        className="cms-input"
                        value={draft.deadline}
                        onChange={(e) => setDraft({ ...draft, deadline: e.target.value })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Work Mode</label>
                      <select
                        className="cms-select"
                        value={draft.workMode}
                        onChange={(e) => setDraft({ ...draft, workMode: e.target.value })}
                      >
                        <option value="">Not specified</option>
                        <option value="Work from Office">Work from Office</option>
                        <option value="Hybrid">Hybrid</option>
                        <option value="Remote">Remote</option>
                      </select>
                    </div>
                    <div className="cms-field">
                      <label>Shift Timing</label>
                      <input
                        type="text"
                        className="cms-input"
                        placeholder="e.g. Day Shift, US & UK, Rotational"
                        value={draft.shift}
                        onChange={(e) => setDraft({ ...draft, shift: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {formTab === 'details' && (
                  <div className="cms-form-grid">
                    <div className="cms-field cms-field-full">
                      <label>Executive Summary</label>
                      <textarea
                        className="cms-textarea"
                        rows={2}
                        placeholder="Concise 1–2 sentence overview displayed on the careers card."
                        value={draft.summary}
                        onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                      />
                    </div>
                    <div className="cms-field cms-field-full">
                      <label>Core Skills (comma-separated)</label>
                      <input
                        type="text"
                        className="cms-input"
                        placeholder="React, TypeScript, Node.js, AWS, PostgreSQL"
                        value={draft.skills}
                        onChange={(e) => setDraft({ ...draft, skills: e.target.value })}
                      />
                    </div>
                    <div className="cms-field cms-field-full">
                      <label>Key Responsibilities</label>
                      <textarea
                        className="cms-textarea"
                        rows={4}
                        placeholder="List core responsibilities and mandate expectations."
                        value={draft.responsibilities}
                        onChange={(e) => setDraft({ ...draft, responsibilities: e.target.value })}
                      />
                    </div>
                    <div className="cms-field cms-field-full">
                      <label>Qualifications</label>
                      <textarea
                        className="cms-textarea"
                        rows={3}
                        placeholder="Required degrees, certifications, and domain background."
                        value={draft.qualifications}
                        onChange={(e) => setDraft({ ...draft, qualifications: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {formTab === 'seo' && (
                  <div className="cms-form-grid">
                    <div className="cms-field">
                      <label>Salary Min</label>
                      <input
                        type="number"
                        className="cms-input"
                        placeholder="Optional"
                        value={draft.salaryMin}
                        onChange={(e) => setDraft({ ...draft, salaryMin: e.target.value })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Salary Max</label>
                      <input
                        type="number"
                        className="cms-input"
                        placeholder="Optional"
                        value={draft.salaryMax}
                        onChange={(e) => setDraft({ ...draft, salaryMax: e.target.value })}
                      />
                    </div>
                    <div className="cms-field">
                      <label>Currency</label>
                      <select
                        className="cms-select"
                        value={draft.salaryCurrency}
                        onChange={(e) => setDraft({ ...draft, salaryCurrency: e.target.value })}
                      >
                        <option value="INR">INR</option>
                        <option value="USD">USD</option>
                        <option value="GBP">GBP</option>
                        <option value="EUR">EUR</option>
                        <option value="AED">AED</option>
                      </select>
                    </div>
                    <div className="cms-field">
                      <label>Client Name (Internal)</label>
                      <input
                        type="text"
                        className="cms-input"
                        value={draft.clientName}
                        onChange={(e) => setDraft({ ...draft, clientName: e.target.value })}
                      />
                    </div>
                    <div className="cms-field cms-field-full">
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none', letterSpacing: 0 }}>
                        <input
                          type="checkbox"
                          checked={draft.isClientConfidential}
                          onChange={(e) => setDraft({ ...draft, isClientConfidential: e.target.checked })}
                        />
                        Keep client confidential on public careers page
                      </label>
                    </div>
                    <div className="cms-field cms-field-full">
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none', letterSpacing: 0 }}>
                        <input
                          type="checkbox"
                          checked={draft.isFeatured}
                          onChange={(e) => setDraft({ ...draft, isFeatured: e.target.checked })}
                        />
                        Feature this requisition at top of Careers listings
                      </label>
                    </div>
                    <div className="cms-field cms-field-full">
                      <label>SEO Title</label>
                      <input
                        type="text"
                        className="cms-input"
                        placeholder="Defaults to Position Title | SMRIKAAM WORKFORCE"
                        value={draft.seoTitle}
                        onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })}
                      />
                    </div>
                    <div className="cms-field cms-field-full">
                      <label>SEO Description</label>
                      <textarea
                        className="cms-textarea"
                        rows={2}
                        value={draft.seoDescription}
                        onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setModalOpen(false)} disabled={saving}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Requisition'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export function CandidateApplicationsView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('applications.write') || permissions.includes('*')

  const [applications, setApplications] = useState<CandidateApplication[]>([])
  const [jobs, setJobs] = useState<Array<{ id: number; job_ref_id: string; title: string }>>([])
  const [admins, setAdmins] = useState<AdminLite[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [jobFilter, setJobFilter] = useState('')

  const [selected, setSelected] = useState<CandidateApplication | null>(null)
  const [noteInput, setNoteInput] = useState('')
  const [updating, setUpdating] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set('q', search.trim())
      if (statusFilter) qs.set('status', statusFilter)
      if (jobFilter) qs.set('jobId', jobFilter)

      const res = await apiRequest<{
        applications: CandidateApplication[]
        jobs: Array<{ id: number; job_ref_id: string; title: string }>
        admins: AdminLite[]
      }>(`/api/admin/applications${qs.toString() ? `?${qs.toString()}` : ''}`)
      setApplications(res.applications || [])
      setJobs(res.jobs || [])
      setAdmins(res.admins || [])
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter, jobFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const updateApplication = async (
    id: string | number,
    patch: { status?: string; assignedTo?: string | number | null; appendNote?: string }
  ) => {
    setUpdating(true)
    try {
      await apiRequest(`/api/admin/applications/${id}`, {
        method: 'PUT',
        body: JSON.stringify(patch)
      })
      onToast('Application updated.')
      setNoteInput('')
      await loadData()
      if (selected && selected.id === id) {
        setSelected(null)
      }
    } catch (err) {
      onToast((err as Error).message)
    } finally {
      setUpdating(false)
    }
  }

  const retryCrmSync = async (id: string | number) => {
    setUpdating(true)
    try {
      const res = await apiRequest<{ ok: boolean; skipped?: boolean; crmSyncStatus?: string; message?: string }>(
        `/api/admin/applications/${id}/crm-sync`,
        { method: 'POST' }
      )
      onToast(res.skipped ? 'Already synced to Frappe CRM.' : res.ok ? 'Synced to Frappe CRM.' : res.message || 'CRM sync failed.')
      await loadData()
    } catch (err) {
      onToast((err as Error).message)
    } finally {
      setUpdating(false)
    }
  }

  const countBy = (st: string) =>
    applications.filter((a) => (a.status || '').toLowerCase() === st.toLowerCase()).length

  return (
    <div>
      <div className="cms-kpi-grid cols-6">
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Candidates</span>
            <span className="cms-kpi-dot" />
          </div>
          <div className="cms-kpi-value">{applications.length}</div>
          <div className="cms-kpi-foot">Current view</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">New</span>
            <span className="cms-kpi-dot" />
          </div>
          <div className="cms-kpi-value">{countBy('New')}</div>
          <div className="cms-kpi-foot">Pending review</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Screening</span>
            <span className="cms-kpi-dot muted" />
          </div>
          <div className="cms-kpi-value">{countBy('Screening')}</div>
          <div className="cms-kpi-foot">Initial checks</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Shortlisted</span>
            <span className="cms-kpi-dot amber" />
          </div>
          <div className="cms-kpi-value">{countBy('Shortlisted')}</div>
          <div className="cms-kpi-foot">Client-ready</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Interview</span>
            <span className="cms-kpi-dot" />
          </div>
          <div className="cms-kpi-value">{countBy('Interview')}</div>
          <div className="cms-kpi-foot">Active rounds</div>
        </div>
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Selected</span>
            <span className="cms-kpi-dot green" />
          </div>
          <div className="cms-kpi-value">{countBy('Selected')}</div>
          <div className="cms-kpi-foot">Offered / Hired</div>
        </div>
      </div>

      <div className="cms-card">
        <div className="cms-toolbar-row">
          <div className="cms-filter-group">
            <input
              type="search"
              className="cms-input"
              style={{ width: 250 }}
              placeholder="Search candidate, email, ref ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="cms-select"
              style={{ width: 165 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Stages</option>
              {APP_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              className="cms-select"
              style={{ width: 210 }}
              value={jobFilter}
              onChange={(e) => setJobFilter(e.target.value)}
            >
              <option value="">All Requisitions</option>
              <option value="general">General Resume Pool</option>
              {jobs.map((j) => (
                <option key={j.id} value={String(j.id)}>
                  {j.job_ref_id} — {j.title}
                </option>
              ))}
            </select>
          </div>

          <a href={apiUrl('/api/admin/applications/export')} className="cms-btn cms-btn-secondary cms-btn-sm">
            Export CSV ↓
          </a>
        </div>

        {error && <div className="cms-alert cms-alert-error">{error}</div>}

        {loading ? (
          <div className="cms-loading-block" style={{ padding: '12px 0' }}>
            <div className="cms-skeleton" style={{ width: '100%', height: 34 }} />
            <div className="cms-skeleton" style={{ width: '100%', height: 44 }} />
            <div className="cms-skeleton" style={{ width: '94%', height: 44 }} />
          </div>
        ) : applications.length === 0 ? (
          <div className="cms-empty-state">
            <h4 className="cms-empty-title">No Candidate Applications</h4>
            <p className="cms-empty-desc">Applications submitted through the public Careers portal will appear here.</p>
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th>Ref ID</th>
                  <th>Candidate</th>
                  <th>Position</th>
                  <th>Experience</th>
                  <th>Notice</th>
                  <th>Stage</th>
                  <th>Submitted</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((app) => (
                  <tr key={app.id}>
                    <td className="cms-mono" style={{ fontWeight: 600 }}>
                      {app.applicationRef}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--sw-black)' }}>{app.fullName}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--sw-ink-muted)' }}>{app.email}</div>
                    </td>
                    <td>
                      <div>{app.jobTitle}</div>
                      {app.jobRefId && <div className="cms-mono" style={{ fontSize: 10.5, color: 'var(--sw-ink-muted)' }}>{app.jobRefId}</div>}
                    </td>
                    <td>{app.totalExperience || '—'}</td>
                    <td>{app.noticePeriod || '—'}</td>
                    <td>
                      <span className={`cms-badge ${appStatusBadge(app.status)}`}>{app.status}</span>
                    </td>
                    <td className="cms-mono" style={{ fontSize: 11, color: 'var(--sw-ink-muted)' }}>
                      {app.createdAt.slice(0, 10)}
                    </td>
                    <td>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        {app.resumePublicId && (
                          <>
                            <a
                              href={apiUrl(`/api/admin/resumes/${app.resumePublicId}/download?inline=1`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="cms-btn cms-btn-ghost cms-btn-sm"
                            >
                              View
                            </a>
                            <a
                              href={apiUrl(`/api/admin/resumes/${app.resumePublicId}/download`)}
                              className="cms-btn cms-btn-ghost cms-btn-sm"
                            >
                              Download
                            </a>
                          </>
                        )}
                        {canWrite && app.crmSyncStatus === 'failed' && (
                          <button
                            type="button"
                            className="cms-btn cms-btn-secondary cms-btn-sm"
                            disabled={updating}
                            onClick={() => void retryCrmSync(app.id)}
                          >
                            Retry CRM
                          </button>
                        )}
                        <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setSelected(app)}>
                          Review
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Candidate Review Modal */}
      {selected && (
        <div className="cms-modal-backdrop" onClick={() => !updating && setSelected(null)}>
          <div className="cms-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <div>
                <h3>{selected.fullName}</h3>
                <div className="cms-card-sub">
                  {selected.applicationRef} · {selected.jobTitle}
                </div>
              </div>
              <button type="button" className="cms-btn cms-btn-ghost cms-btn-sm" onClick={() => setSelected(null)}>
                Close ✕
              </button>
            </div>
            <div className="cms-modal-body">
              <div className="cms-form-grid" style={{ marginBottom: 16 }}>
                <div>
                  <div className="cms-kpi-label">Contact</div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>{selected.email}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--sw-ink-muted)' }}>{selected.phone || '—'}</div>
                </div>
                <div>
                  <div className="cms-kpi-label">Current Role &amp; Location</div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>{selected.currentEmployer || '—'}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--sw-ink-muted)' }}>{selected.currentLocation || '—'}</div>
                </div>
                <div>
                  <div className="cms-kpi-label">Experience &amp; Notice</div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    {selected.totalExperience || '—'} · {selected.noticePeriod || '—'}
                  </div>
                </div>
                <div>
                  <div className="cms-kpi-label">Compensation</div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>
                    Current: {selected.currentCtc || '—'} / Expected: {selected.expectedCtc || '—'}
                  </div>
                </div>
              </div>

              {selected.coverLetter && (
                <div style={{ marginBottom: 16, padding: 12, border: '1px solid var(--sw-border)', background: 'var(--sw-subtle-grey)' }}>
                  <div className="cms-kpi-label" style={{ marginBottom: 6 }}>Cover Note</div>
                  <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{selected.coverLetter}</div>
                </div>
              )}

              {canWrite && (
                <div className="cms-form-grid" style={{ borderTop: '1px solid var(--sw-border)', paddingTop: 14 }}>
                  <div className="cms-field">
                    <label>Update Pipeline Stage</label>
                    <select
                      className="cms-select"
                      defaultValue={selected.status}
                      disabled={updating}
                      onChange={(e) => void updateApplication(selected.id, { status: e.target.value })}
                    >
                      {APP_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cms-field">
                    <label>Assign Recruiter</label>
                    <select
                      className="cms-select"
                      defaultValue={selected.assignedTo ? String(selected.assignedTo) : ''}
                      disabled={updating}
                      onChange={(e) =>
                        void updateApplication(selected.id, {
                          assignedTo: e.target.value || null
                        })
                      }
                    >
                      <option value="">Unassigned</option>
                      {admins.map((a) => (
                        <option key={a.id} value={String(a.id)}>
                          {a.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Add Internal Screening Note</label>
                    <textarea
                      className="cms-textarea"
                      rows={2}
                      placeholder="Record interview feedback or screening summary..."
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {selected.notesHistory && selected.notesHistory.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div className="cms-kpi-label" style={{ marginBottom: 8 }}>Notes History</div>
                  <div className="cms-timeline">
                    {selected.notesHistory.map((n, idx) => (
                      <div key={idx} className="cms-timeline-item">
                        <div className="cms-timeline-dot" />
                        <div>
                          <div className="cms-timeline-title">{n.text}</div>
                          <div className="cms-timeline-meta">
                            {n.author} · {n.createdAt.slice(0, 16).replace('T', ' ')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="cms-modal-foot">
              {selected.resumePublicId && (
                <a
                  href={apiUrl(`/api/admin/resumes/${selected.resumePublicId}/download`)}
                  className="cms-btn cms-btn-secondary"
                >
                  Download Resume ↓
                </a>
              )}
              {canWrite && noteInput.trim() && (
                <button
                  type="button"
                  className="cms-btn cms-btn-primary"
                  disabled={updating}
                  onClick={() => void updateApplication(selected.id, { appendNote: noteInput })}
                >
                  Save Note
                </button>
              )}
              <button type="button" className="cms-btn cms-btn-ghost" onClick={() => setSelected(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
