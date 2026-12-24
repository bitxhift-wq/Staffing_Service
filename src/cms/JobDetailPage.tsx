import React, { useEffect, useState, FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { BUSINESS } from '../seo'
import { apiUrl } from './apiUrl'
import './job-detail.css'

interface PublicJobDetail {
  id: number
  jobRefId: string
  title: string
  slug: string
  summary: string
  descriptionHtml: string
  clientName: string
  isClientConfidential: boolean
  categoryName: string | null
  industry: string
  jobFunction: string
  location: string
  country: string
  employmentType: string
  experienceLabel: string
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string
  skills: string[]
  qualifications: string
  responsibilities: string | string[]
  workMode?: string
  shift?: string
  openingsCount: number
  deadline: string | null
  isFeatured: boolean
  seoTitle: string
  seoDescription: string
  status: string
  publishedAt: string | null
}

const MAX_RESUME_BYTES = 4 * 1024 * 1024
const ALLOWED_RESUME_EXT = /\.(pdf|doc|docx)$/i

function detectMetadataValue(job: PublicJobDetail, kind: 'workMode' | 'shift'): string | null {
  if (kind === 'workMode' && job.workMode) return job.workMode
  if (kind === 'shift' && job.shift) return job.shift
  const skillsList = Array.isArray(job.skills) ? job.skills : []
  const hay = `${job.descriptionHtml || ''} ${job.summary || ''} ${job.qualifications || ''} ${skillsList.join(' ')}`
  if (kind === 'workMode') {
    if (/work\s*from\s*office|\bwfo\b|\bon-?site\b/i.test(hay)) return 'Work from Office'
    if (/\bhybrid\b/i.test(hay)) return 'Hybrid'
    if (/work\s*from\s*home|\bremote\b/i.test(hay)) return 'Remote'
    return null
  }
  const shiftMatch = /US\s*(?:&amp;|&|and)\s*UK\s*Shifts?/i.exec(hay)
  if (shiftMatch) return 'US & UK Shifts'
  if (/\bUS\s*Shifts?\b/i.test(hay)) return 'US Shift'
  if (/\bUK\s*Shifts?\b/i.test(hay)) return 'UK Shift'
  if (/\bRotational\s*Shifts?\b/i.test(hay)) return 'Rotational Shift'
  if (/\bDay\s*Shifts?\b/i.test(hay)) return 'Day Shift'
  return null
}

export function JobDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const location = useLocation()
  const isPreview = new URLSearchParams(location.search).get('preview') === '1'

  const [job, setJob] = useState<PublicJobDetail | null>(null)
  const [relatedJobs, setRelatedJobs] = useState<PublicJobDetail[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)

  const [applyOpen, setApplyOpen] = useState(false)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [currentLocation, setCurrentLocation] = useState('')
  const [totalExperience, setTotalExperience] = useState('')
  const [currentEmployer, setCurrentEmployer] = useState('')
  const [currentCtc, setCurrentCtc] = useState('')
  const [expectedCtc, setExpectedCtc] = useState('')
  const [noticePeriod, setNoticePeriod] = useState('')
  const [linkedinUrl, setLinkedinUrl] = useState('')
  const [coverLetter, setCoverLetter] = useState('')
  const [consentPrivacy, setConsentPrivacy] = useState(true)
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle')
  const [submitMsg, setSubmitMsg] = useState('')

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    setLoading(true)
    setError('')
    fetch(apiUrl(`/api/public/jobs/${encodeURIComponent(slug)}${isPreview ? '?preview=1' : ''}`), {
      credentials: 'include'
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('This job opening is no longer active or could not be found.')
        return res.json()
      })
      .then((data) => {
        if (!cancelled) {
          setJob(data.job)
          if (data.job?.seoTitle || data.job?.title) {
            document.title = data.job.seoTitle || `${data.job.title} | SMRIKAAM WORKFORCE`
          }
          // Load related published openings from live backend API
          fetch(apiUrl('/api/public/jobs?pageSize=6'))
            .then((r) => (r.ok ? r.json() : { jobs: [] }))
            .then((rel) => {
              if (!cancelled && Array.isArray(rel?.jobs)) {
                setRelatedJobs(rel.jobs.filter((j: PublicJobDetail) => j.slug !== slug).slice(0, 4))
              }
            })
            .catch(() => {})
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, isPreview])

  const handleCopyShare = () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.href.split('?')[0] : ''
    if (shareUrl && navigator.clipboard) {
      void navigator.clipboard.writeText(shareUrl).then(() => {
        setCopiedLink(true)
        setTimeout(() => setCopiedLink(false), 2200)
      })
    }
  }

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null
    if (!file) {
      setResumeFile(null)
      return
    }
    if (!ALLOWED_RESUME_EXT.test(file.name)) {
      setSubmitStatus('error')
      setSubmitMsg('Please upload your resume in PDF, DOC, or DOCX format.')
      e.target.value = ''
      return
    }
    if (file.size > MAX_RESUME_BYTES) {
      setSubmitStatus('error')
      setSubmitMsg('Resume file size must be 4 MB or smaller.')
      e.target.value = ''
      return
    }
    setSubmitStatus('idle')
    setSubmitMsg('')
    setResumeFile(file)
  }

  const handleApply = async (e: FormEvent) => {
    e.preventDefault()
    if (!job || submitStatus === 'submitting') return
    if (!resumeFile) {
      setSubmitStatus('error')
      setSubmitMsg('Please attach your resume (PDF, DOC, or DOCX, max 4 MB).')
      return
    }
    if (!consentPrivacy) {
      setSubmitStatus('error')
      setSubmitMsg('Please confirm consent to our privacy policy.')
      return
    }

    setSubmitStatus('submitting')
    setSubmitMsg('')

    const fd = new FormData()
    fd.append('jobId', String(job.id))
    fd.append('jobSlug', job.slug)
    fd.append('fullName', fullName.trim())
    fd.append('email', email.trim())
    fd.append('phone', phone.trim())
    fd.append('location', currentLocation.trim())
    fd.append('experience', totalExperience.trim())
    fd.append('currentEmployer', currentEmployer.trim())
    fd.append('currentCtc', currentCtc.trim())
    fd.append('expectedCtc', expectedCtc.trim())
    fd.append('noticePeriod', noticePeriod.trim())
    fd.append('linkedinUrl', linkedinUrl.trim())
    fd.append('coverNote', coverLetter.trim())
    fd.append('consentPrivacy', consentPrivacy ? 'true' : 'false')
    fd.append('resume', resumeFile)

    try {
      const res = await fetch(apiUrl('/api/public/jobs/apply'), { method: 'POST', body: fd })
      const json = (await res.json()) as { status?: string; message?: string; error?: string; applicationRef?: string }
      if (!res.ok) {
        setSubmitStatus('error')
        setSubmitMsg(json.error || `Submission failed (${res.status}). Please email ${BUSINESS.email}.`)
        return
      }
      setSubmitStatus('success')
      setSubmitMsg(json.message || `Application submitted successfully. Reference: ${json.applicationRef}`)
      setFullName('')
      setEmail('')
      setPhone('')
      setCurrentLocation('')
      setTotalExperience('')
      setCurrentEmployer('')
      setCurrentCtc('')
      setExpectedCtc('')
      setNoticePeriod('')
      setLinkedinUrl('')
      setCoverLetter('')
      setResumeFile(null)
    } catch {
      setSubmitStatus('error')
      setSubmitMsg(`Network error while submitting application. Please try again or email ${BUSINESS.email}.`)
    }
  }

  if (loading) {
    return (
      <div className="sw-job-page">
        <div className="sw-job-container">
          <div className="sw-job-section">Loading job opening...</div>
        </div>
      </div>
    )
  }

  if (error || !job) {
    return (
      <div className="sw-job-page">
        <div className="sw-job-container">
          <div className="sw-job-section">
            <h1 className="sw-job-title">Job Opening Not Found</h1>
            <p className="sw-job-summary" style={{ marginBottom: 22 }}>{error}</p>
            <Link to="/careers" className="talento-btn talento-btn-primary">← BACK TO ALL CAREERS</Link>
          </div>
        </div>
      </div>
    )
  }

  const salaryDisplay =
    job.salaryMin !== null || job.salaryMax !== null
      ? `${job.salaryCurrency} ${job.salaryMin ?? ''} ${job.salaryMax ? `– ${job.salaryMax}` : '+'}`.trim()
      : null
  const workMode = detectMetadataValue(job, 'workMode')
  const shift = detectMetadataValue(job, 'shift')
  const shareUrl = typeof window !== 'undefined' ? window.location.href.split('?')[0] : ''
  const mailShareHref = `mailto:?subject=${encodeURIComponent(`${job.title} — SMRIKAAM WORKFORCE`)}&body=${encodeURIComponent(`Check out this opportunity: ${shareUrl}`)}`
  const linkedinShareHref = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`

  return (
    <div className="sw-job-page">
      <div className="sw-job-container">
        {isPreview && job.status !== 'published' && (
          <div className="sw-job-preview-banner">
            <strong>Preview Mode:</strong> This job posting is currently in <em>{job.status}</em> status and is not publicly listed on /careers yet.
          </div>
        )}

        <nav className="sw-job-breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <span>/</span>
          <Link to="/careers">Careers</Link>
          <span>/</span>
          <span>{job.title}</span>
        </nav>

        {/* Full-Width Job Header */}
        <header className="sw-job-header">
          <div className="sw-job-header-main">
            <div className="sw-job-eyebrow">
              <span>{job.jobRefId}</span>
              <span>·</span>
              <span>{job.industry}</span>
              {job.isFeatured && <span className="sw-job-featured-badge">Featured Role</span>}
            </div>
            <h1 className="sw-job-title">{job.title}</h1>
            <div className="sw-job-meta-row">
              <span className="sw-job-meta-chip">{job.location}, {job.country}</span>
              <span className="sw-job-meta-chip">{job.experienceLabel}</span>
              <span className="sw-job-meta-chip">{job.employmentType}</span>
              <span className="sw-job-meta-chip">{job.jobFunction}</span>
              {workMode && <span className="sw-job-meta-chip">{workMode}</span>}
              {shift && <span className="sw-job-meta-chip">{shift}</span>}
              {salaryDisplay && <span className="sw-job-meta-chip">{salaryDisplay}</span>}
              {job.deadline && <span className="sw-job-meta-chip">Apply by {String(job.deadline).slice(0, 10)}</span>}
            </div>
          </div>

          <div className="sw-job-header-cta">
            <button
              type="button"
              className="talento-btn talento-btn-primary"
              style={{ justifyContent: 'center' }}
              onClick={() => setApplyOpen(true)}
            >
              APPLY NOW <span className="talento-arrow">↗</span>
            </button>
            <button
              type="button"
              className="talento-btn talento-btn-secondary"
              style={{ justifyContent: 'center' }}
              onClick={handleCopyShare}
            >
              {copiedLink ? 'LINK COPIED ✓' : 'SHARE JOB'}
            </button>
          </div>
        </header>

        {/* Main 68% / 32% Two-Column Layout */}
        <div className="sw-job-layout">
          {/* LEFT COLUMN (68%) */}
          <main className="sw-job-main-col">
            {job.summary && (
              <section className="sw-job-section sw-job-section-muted">
                <h2 className="sw-job-section-title">Role Summary</h2>
                <p className="sw-job-summary">{job.summary}</p>
              </section>
            )}

            {job.descriptionHtml && (
              <section className="sw-job-section">
                <h2 className="sw-job-section-title">About the Role</h2>
                <div
                  className="sw-job-prose"
                  dangerouslySetInnerHTML={{ __html: job.descriptionHtml }}
                />
              </section>
            )}

            {(() => {
              const respLines = Array.isArray(job.responsibilities)
                ? job.responsibilities.map((s) => String(s).trim()).filter(Boolean)
                : String(job.responsibilities || '').split('\n').map((s) => s.trim()).filter(Boolean)
              if (respLines.length === 0) return null
              return (
                <section className="sw-job-section">
                  <h2 className="sw-job-section-title">Key Responsibilities</h2>
                  <ul className="sw-job-list">
                    {respLines.map((line, i) => (
                      <li key={i}>{line.replace(/^[-•*]\s*/, '')}</li>
                    ))}
                  </ul>
                </section>
              )
            })()}

            {job.skills.length > 0 && (
              <section className="sw-job-section">
                <h2 className="sw-job-section-title">Required Skills</h2>
                <div className="sw-job-skills-grid">
                  {job.skills.map((skill) => (
                    <span key={skill} className="sw-job-skill-tag">{skill}</span>
                  ))}
                </div>
              </section>
            )}

            {job.qualifications && (
              <section className="sw-job-section">
                <h2 className="sw-job-section-title">Qualifications</h2>
                <ul className="sw-job-list">
                  {job.qualifications.split('\n').filter(Boolean).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="sw-job-section sw-job-section-muted">
              <h2 className="sw-job-section-title">Additional Job Information</h2>
              <div className="sw-job-info-grid">
                <div className="sw-job-info-item">
                  <span className="sw-job-info-label">Reference ID</span>
                  <div className="sw-job-info-val">{job.jobRefId}</div>
                </div>
                <div className="sw-job-info-item">
                  <span className="sw-job-info-label">Organization / Client</span>
                  <div className="sw-job-info-val">{job.isClientConfidential ? 'Confidential Client' : job.clientName || 'Confidential Client'}</div>
                </div>
                <div className="sw-job-info-item">
                  <span className="sw-job-info-label">Industry</span>
                  <div className="sw-job-info-val">{job.industry}</div>
                </div>
                <div className="sw-job-info-item">
                  <span className="sw-job-info-label">Job Function</span>
                  <div className="sw-job-info-val">{job.jobFunction}</div>
                </div>
                <div className="sw-job-info-item">
                  <span className="sw-job-info-label">Location</span>
                  <div className="sw-job-info-val">{job.location}, {job.country}</div>
                </div>
                <div className="sw-job-info-item">
                  <span className="sw-job-info-label">Employment Type</span>
                  <div className="sw-job-info-val">{job.employmentType}</div>
                </div>
                {workMode && (
                  <div className="sw-job-info-item">
                    <span className="sw-job-info-label">Work Mode</span>
                    <div className="sw-job-info-val">{workMode}</div>
                  </div>
                )}
                {shift && (
                  <div className="sw-job-info-item">
                    <span className="sw-job-info-label">Shift</span>
                    <div className="sw-job-info-val">{shift}</div>
                  </div>
                )}
                {salaryDisplay && (
                  <div className="sw-job-info-item">
                    <span className="sw-job-info-label">Compensation</span>
                    <div className="sw-job-info-val">{salaryDisplay}</div>
                  </div>
                )}
                {job.deadline && (
                  <div className="sw-job-info-item">
                    <span className="sw-job-info-label">Application Deadline</span>
                    <div className="sw-job-info-val">{String(job.deadline).slice(0, 10)}</div>
                  </div>
                )}
              </div>
            </section>
          </main>

          {/* RIGHT STICKY SIDEBAR (32%) */}
          <aside className="sw-job-sidebar" aria-label="Position Snapshot and Actions">
            <div className="sw-job-side-card">
              <h3 className="sw-job-side-title">Position Snapshot</h3>
              <div className="sw-job-snapshot-list">
                <div className="sw-job-snapshot-row">
                  <span>Openings</span>
                  <strong>{job.openingsCount}</strong>
                </div>
                <div className="sw-job-snapshot-row">
                  <span>Location</span>
                  <strong>{job.location}</strong>
                </div>
                <div className="sw-job-snapshot-row">
                  <span>Employment</span>
                  <strong>{job.employmentType}</strong>
                </div>
                <div className="sw-job-snapshot-row">
                  <span>Experience</span>
                  <strong>{job.experienceLabel}</strong>
                </div>
                {workMode && (
                  <div className="sw-job-snapshot-row">
                    <span>Work Mode</span>
                    <strong>{workMode}</strong>
                  </div>
                )}
                {shift && (
                  <div className="sw-job-snapshot-row">
                    <span>Shift</span>
                    <strong>{shift}</strong>
                  </div>
                )}
                {salaryDisplay && (
                  <div className="sw-job-snapshot-row">
                    <span>Salary</span>
                    <strong>{salaryDisplay}</strong>
                  </div>
                )}
                {job.deadline && (
                  <div className="sw-job-snapshot-row">
                    <span>Deadline</span>
                    <strong>{String(job.deadline).slice(0, 10)}</strong>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="talento-btn talento-btn-primary"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => setApplyOpen(true)}
              >
                APPLY NOW <span className="talento-arrow">↗</span>
              </button>

              <div className="sw-job-share-row">
                <button type="button" className="sw-job-share-btn" onClick={handleCopyShare}>
                  {copiedLink ? 'Copied ✓' : 'Copy Link'}
                </button>
                <a href={linkedinShareHref} target="_blank" rel="noopener noreferrer" className="sw-job-share-btn">
                  LinkedIn
                </a>
                <a href={mailShareHref} className="sw-job-share-btn">
                  Email
                </a>
              </div>
            </div>

            {job.skills.length > 0 && (
              <div className="sw-job-side-card plain">
                <h3 className="sw-job-side-title">Key Skills</h3>
                <div className="sw-job-skills-grid">
                  {job.skills.map((skill) => (
                    <span key={skill} className="sw-job-skill-tag">{skill}</span>
                  ))}
                </div>
              </div>
            )}

            {relatedJobs.length > 0 && (
              <div className="sw-job-side-card plain">
                <h3 className="sw-job-side-title">Related Job Openings</h3>
                <div className="sw-job-related-list">
                  {relatedJobs.slice(0, 3).map((rel) => (
                    <Link key={rel.id} to={`/careers/${rel.slug}`} className="sw-job-related-item">
                      <h4>{rel.title}</h4>
                      <div className="sw-job-related-meta">
                        {rel.location} · {rel.experienceLabel} · {rel.employmentType}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>

        {/* Bottom Prominent CTA Band */}
        <section className="sw-job-bottom-cta" aria-label="Apply for this opportunity">
          <div>
            <h2>Interested in {job.title}?</h2>
            <p>
              Submit your resume directly to the SMRIKAAM WORKFORCE recruitment team. Your profile is reviewed confidentially against this active mandate.
            </p>
          </div>
          <button type="button" className="talento-btn sw-cta-inv" onClick={() => setApplyOpen(true)}>
            APPLY NOW <span className="talento-arrow">↗</span>
          </button>
        </section>

        {/* Bottom Related Job Opportunities (from live published jobs) */}
        {relatedJobs.length > 0 && (
          <section className="sw-job-bottom-related" aria-label="Related Job Opportunities">
            <h2 className="sw-job-section-title">Related Job Opportunities</h2>
            <div className="sw-job-related-grid">
              {relatedJobs.map((rel) => (
                <Link key={rel.id} to={`/careers/${rel.slug}`} className="sw-job-related-item" style={{ padding: 20 }}>
                  <div className="sw-job-related-meta" style={{ marginBottom: 6 }}>
                    {rel.jobRefId} · {rel.industry}
                  </div>
                  <h4 style={{ fontSize: 17, marginBottom: 8 }}>{rel.title}</h4>
                  <div className="sw-job-related-meta">
                    {rel.location} · {rel.experienceLabel} · {rel.employmentType}
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="sw-job-back-row">
          <Link to="/careers" className="talento-btn talento-btn-secondary">
            ← BACK TO ALL CAREERS
          </Link>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: '#777777' }}>
            Questions? Email <a href={`mailto:${BUSINESS.email}`} style={{ color: '#111111', textDecoration: 'underline' }}>{BUSINESS.email}</a>
          </span>
        </div>
      </div>

      {/* Application Modal */}
      {applyOpen && (
        <div className="talento-modal-backdrop" onClick={() => setApplyOpen(false)}>
          <div className="talento-modal-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="talento-modal-header">
              <div>
                <span className="talento-modal-eyebrow">{job.jobRefId} · SMRIKAAM WORKFORCE CAREERS</span>
                <h3 className="talento-modal-title">Apply: {job.title}</h3>
                <p className="talento-modal-sub">
                  Submit your profile and resume securely. Your personal data is protected and accessible only to authorized recruiters.
                </p>
              </div>
              <button type="button" className="talento-modal-close" onClick={() => setApplyOpen(false)} aria-label="Close">✕</button>
            </div>
            <div className="talento-modal-body">
              <form onSubmit={handleApply}>
                <div className="talento-form-grid">
                  <div className="talento-field"><label>Full Name *</label><input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
                  <div className="talento-field"><label>Email *</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                  <div className="talento-field"><label>Phone *</label><input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
                  <div className="talento-field"><label>Current Location *</label><input type="text" required value={currentLocation} onChange={(e) => setCurrentLocation(e.target.value)} /></div>
                  <div className="talento-field"><label>Total Experience *</label><input type="text" required placeholder="e.g. 2 Years" value={totalExperience} onChange={(e) => setTotalExperience(e.target.value)} /></div>
                  <div className="talento-field"><label>Notice Period</label><input type="text" placeholder="e.g. Immediate / 30 Days" value={noticePeriod} onChange={(e) => setNoticePeriod(e.target.value)} /></div>
                  <div className="talento-field"><label>Current Employer (Optional)</label><input type="text" value={currentEmployer} onChange={(e) => setCurrentEmployer(e.target.value)} /></div>
                  <div className="talento-field"><label>Current CTC (Optional)</label><input type="text" value={currentCtc} onChange={(e) => setCurrentCtc(e.target.value)} /></div>
                  <div className="talento-field"><label>Expected CTC (Optional)</label><input type="text" value={expectedCtc} onChange={(e) => setExpectedCtc(e.target.value)} /></div>
                  <div className="talento-field"><label>LinkedIn URL (Optional)</label><input type="url" placeholder="https://linkedin.com/in/..." value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} /></div>
                  <div className="talento-field talento-field-full">
                    <label>Resume Upload (PDF, DOC, DOCX — max 4 MB) *</label>
                    <input type="file" required accept=".pdf,.doc,.docx" onChange={handleFile} />
                  </div>
                  <div className="talento-field talento-field-full">
                    <label>Cover Letter (Optional)</label>
                    <textarea rows={3} value={coverLetter} onChange={(e) => setCoverLetter(e.target.value)} />
                  </div>
                  <div className="talento-field talento-field-full">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none' }}>
                      <input type="checkbox" checked={consentPrivacy} onChange={(e) => setConsentPrivacy(e.target.checked)} required />
                      I consent to SMRIKAAM WORKFORCE processing my application and resume for recruitment purposes.
                    </label>
                  </div>
                </div>
                {submitMsg && (
                  <div className={`talento-alert ${submitStatus === 'error' ? 'talento-alert-error' : 'talento-alert-success'}`}>
                    {submitMsg}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                  <button type="button" className="talento-btn talento-btn-secondary" onClick={() => setApplyOpen(false)}>Close</button>
                  <button type="submit" disabled={submitStatus === 'submitting'} className="talento-btn talento-btn-primary">
                    {submitStatus === 'submitting' ? 'SUBMITTING...' : 'SUBMIT APPLICATION ↗'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
