import React, { useState, useEffect, useMemo, FormEvent } from 'react'
import { BUSINESS, CAREERS_FAQ_ITEMS } from './seo'
import { getEnquiryRegion, trackEvent } from './analytics'

export interface JobListing {
  id: string
  title: string
  industry: string
  jobFunction: string
  location: string
  experience: string
  employmentType: string
  summary: string
  responsibilities?: string[]
  skills?: string[]
}

const INDUSTRIES_LIST = [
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

const JOB_FUNCTIONS_LIST = [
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

const LOCATIONS_LIST = ['Coimbatore', 'Chennai', 'Bengaluru', 'Hyderabad', 'Remote / Hybrid', 'International']
const EXPERIENCE_LIST = ['0–2 Years', '2–5 Years', '5–8 Years', '8+ Years']
const EMPLOYMENT_TYPES_LIST = ['Full-time', 'Contract', 'Executive Search']

const MAX_RESUME_BYTES = 5 * 1024 * 1024
const ALLOWED_RESUME_EXT = /\.(pdf|doc|docx)$/i
const PAGE_SIZE = 6

interface CandidateFormState {
  fullName: string
  email: string
  phone: string
  currentLocation: string
  preferredFunction: string
  preferredIndustry: string
  experience: string
  additionalInfo: string
  applyingJob: string
}

const initialCandidateForm: CandidateFormState = {
  fullName: '',
  email: '',
  phone: '',
  currentLocation: '',
  preferredFunction: 'Engineering & Technical',
  preferredIndustry: 'IT & Technology',
  experience: '',
  additionalInfo: '',
  applyingJob: ''
}

export function CareersPage() {
  const [jobs, setJobs] = useState<JobListing[]>([])
  const [jobsLoading, setJobsLoading] = useState(false)
  const [jobsError, setJobsError] = useState('')

  const [query, setQuery] = useState('')
  const [locationFilter, setLocationFilter] = useState('')
  const [industryFilter, setIndustryFilter] = useState('')
  const [functionFilter, setFunctionFilter] = useState('')
  const [experienceFilter, setExperienceFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const [applyOpen, setApplyOpen] = useState(false)
  const [formState, setFormState] = useState<CandidateFormState>(initialCandidateForm)
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [formStatus, setFormStatus] = useState<'idle' | 'submitting' | 'success' | 'fallback' | 'error'>('idle')
  const [formMessage, setFormMessage] = useState('')
  const [uploadProgress, setUploadProgress] = useState(0)
  const [activeFaq, setActiveFaq] = useState<number | null>(0)

  useEffect(() => {
    const endpoint = ((import.meta.env.VITE_CAREERS_JOBS_ENDPOINT as string | undefined) || '').trim()
    if (!endpoint) return

    let cancelled = false
    setJobsLoading(true)
    setJobsError('')
    fetch(endpoint, { headers: { Accept: 'application/json' } })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((data) => {
        if (cancelled) return
        const list = Array.isArray(data) ? data : Array.isArray(data?.jobs) ? data.jobs : []
        setJobs(list)
      })
      .catch(() => {
        if (!cancelled) setJobsError('Unable to load job openings right now. You can still submit your resume below.')
      })
      .finally(() => {
        if (!cancelled) setJobsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const filteredJobs = useMemo(() => {
    const q = query.trim().toLowerCase()
    return jobs.filter((job) => {
      if (q) {
        const hay = `${job.title} ${job.summary} ${job.industry} ${job.jobFunction} ${(job.skills || []).join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      if (locationFilter && !job.location.toLowerCase().includes(locationFilter.toLowerCase())) return false
      if (industryFilter && job.industry.toLowerCase() !== industryFilter.toLowerCase()) return false
      if (functionFilter && job.jobFunction.toLowerCase() !== functionFilter.toLowerCase()) return false
      if (experienceFilter && job.experience.toLowerCase() !== experienceFilter.toLowerCase()) return false
      if (typeFilter && job.employmentType.toLowerCase() !== typeFilter.toLowerCase()) return false
      return true
    })
  }, [jobs, query, locationFilter, industryFilter, functionFilter, experienceFilter, typeFilter])

  const hasActiveFilters = Boolean(query || locationFilter || industryFilter || functionFilter || experienceFilter || typeFilter)

  const clearFilters = () => {
    setQuery('')
    setLocationFilter('')
    setIndustryFilter('')
    setFunctionFilter('')
    setExperienceFilter('')
    setTypeFilter('')
    setVisibleCount(PAGE_SIZE)
  }

  const scrollToJobs = () => {
    const el = document.getElementById('explore-jobs')
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const openResumeModal = (jobTitle = '') => {
    setFormStatus('idle')
    setFormMessage('')
    setUploadProgress(0)
    setFormState((prev) => ({ ...prev, applyingJob: jobTitle }))
    setApplyOpen(true)
  }

  const handleResumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null
    if (!file) {
      setResumeFile(null)
      return
    }
    if (!ALLOWED_RESUME_EXT.test(file.name)) {
      setResumeFile(null)
      setFormStatus('error')
      setFormMessage('Please upload your resume in PDF, DOC, or DOCX format.')
      e.target.value = ''
      return
    }
    if (file.size > MAX_RESUME_BYTES) {
      setResumeFile(null)
      setFormStatus('error')
      setFormMessage('Resume file size must be 5 MB or smaller.')
      e.target.value = ''
      return
    }
    setFormStatus('idle')
    setFormMessage('')
    setResumeFile(file)
  }

  const handleCandidateSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (formStatus === 'submitting') return

    const fullName = formState.fullName.trim()
    const email = formState.email.trim()
    const phone = formState.phone.trim()
    const currentLocation = formState.currentLocation.trim()
    const experience = formState.experience.trim()

    if (!fullName || !email || !phone || !currentLocation || !experience) {
      setFormStatus('error')
      setFormMessage('Please fill in all required fields.')
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormStatus('error')
      setFormMessage('Please enter a valid email address.')
      return
    }

    const digits = phone.replace(/\D/g, '')
    if (digits.length < 7 || digits.length > 15) {
      setFormStatus('error')
      setFormMessage('Please enter a valid phone number.')
      return
    }

    if (!resumeFile) {
      setFormStatus('error')
      setFormMessage('Please attach your resume (PDF, DOC, or DOCX, max 5 MB).')
      return
    }

    const endpoint = ((import.meta.env.VITE_CAREERS_ENDPOINT as string | undefined) || '').trim()

    if (endpoint) {
      setFormStatus('submitting')
      setFormMessage('')
      setUploadProgress(5)

      const fd = new FormData()
      fd.append('fullName', fullName)
      fd.append('email', email)
      fd.append('phone', phone)
      fd.append('currentLocation', currentLocation)
      fd.append('preferredFunction', formState.preferredFunction)
      fd.append('preferredIndustry', formState.preferredIndustry)
      fd.append('experience', experience)
      if (formState.additionalInfo.trim()) fd.append('additionalInfo', formState.additionalInfo.trim())
      if (formState.applyingJob) fd.append('applyingJob', formState.applyingJob)
      fd.append('resume', resumeFile)

      const xhr = new XMLHttpRequest()
      xhr.open('POST', endpoint, true)
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          setUploadProgress(Math.min(95, Math.round((evt.loaded / evt.total) * 100)))
        }
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          setUploadProgress(100)
          setFormStatus('success')
          setFormMessage('Your resume and profile have been submitted to SMRIKAAM WORKFORCE.')
          trackEvent('career_application_submitted', {
            enquiry_region: getEnquiryRegion(phone),
            delivery: 'careers_endpoint'
          })
          setFormState(initialCandidateForm)
          setResumeFile(null)
        } else {
          setFormStatus('error')
          setFormMessage(`Submission failed (server returned ${xhr.status}). Please email ${BUSINESS.email}.`)
        }
      }
      xhr.onerror = () => {
        setFormStatus('error')
        setFormMessage(`Network error while uploading. Please email your resume to ${BUSINESS.email}.`)
      }
      xhr.send(fd)
      return
    }

    const body = [
      formState.applyingJob ? `Applying For: ${formState.applyingJob}` : 'Submission Type: General Talent Pool',
      `Full Name: ${fullName}`,
      `Email: ${email}`,
      `Phone: ${phone}`,
      `Current Location: ${currentLocation}`,
      `Preferred Job Function: ${formState.preferredFunction}`,
      `Preferred Industry: ${formState.preferredIndustry}`,
      `Experience: ${experience}`,
      `Additional Information: ${formState.additionalInfo.trim().slice(0, 800)}`,
      `Selected Resume File (please attach before sending): ${resumeFile.name}`
    ].join('\n')
    const subject = formState.applyingJob
      ? `Job Application — ${formState.applyingJob} — ${fullName}`
      : `Candidate Resume Submission — ${fullName}`
    window.location.href = `mailto:${BUSINESS.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    trackEvent('career_email_draft_opened', {
      enquiry_region: getEnquiryRegion(phone),
      delivery: 'mailto'
    })
    setFormStatus('fallback')
    setFormMessage(
      `No server-side resume storage endpoint is currently configured. Your email client has opened with your details pre-filled—please attach "${resumeFile.name}" and send it to ${BUSINESS.email}. Submitting a resume does not guarantee employment or an interview.`
    )
  }

  return (
    <div className="talento-careers-page">
      {/* SECTION 1 — HERO */}
      <section className="talento-careers-hero anim-scroll" aria-label="Careers Hero">
        <div className="talento-careers-hero-left">
          <div className="talento-eyebrow">
            <span className="talento-eyebrow-line" aria-hidden="true"></span>
            <span>CAREERS</span>
          </div>
          <h1 className="talento-hero-title talento-careers-hero-title">
            <span className="talento-title-line">FIND THE RIGHT</span>
            <span className="talento-title-line">OPPORTUNITY FOR YOUR</span>
            <span className="talento-title-line">NEXT CAREER MOVE.</span>
          </h1>
          <p className="talento-careers-hero-desc">
            Explore job opportunities across industries, roles and locations through SMRIKAAM WORKFORCE.
          </p>
          <div className="talento-hero-actions">
            <button type="button" className="talento-btn talento-btn-primary" onClick={scrollToJobs}>
              EXPLORE JOBS <span className="talento-arrow">↗</span>
            </button>
          </div>
        </div>

        <div className="talento-careers-hero-right">
          <picture>
            <source srcSet="/images/staffing/careers-hero.webp" type="image/webp" />
            <img
              src="/images/staffing/careers-hero.jpg"
              alt="Confident Indian female corporate professional in a formal black blazer holding a folder in a modern office"
              className="talento-careers-hero-img"
              width="1600"
              height="900"
              loading="eager"
              fetchPriority="high"
              decoding="async"
            />
          </picture>
        </div>
      </section>

      {/* SECTION 2 — JOB SEARCH AND OPENINGS */}
      <section id="explore-jobs" className="talento-careers-section anim-scroll" aria-label="Explore Current Job Openings">
        <div className="talento-careers-inner">
          <div className="talento-careers-head-row">
            <div>
              <div className="talento-eyebrow">
                <span className="talento-eyebrow-line" aria-hidden="true"></span>
                <span>CLIENT OPPORTUNITIES</span>
              </div>
              <h2 className="talento-tech-title">EXPLORE CURRENT JOB OPENINGS</h2>
            </div>
            <div className="talento-jobs-meta">
              <span className="talento-jobs-count">
                {jobsLoading ? 'Loading...' : `${filteredJobs.length} ${filteredJobs.length === 1 ? 'opening' : 'openings'}`}
              </span>
              {hasActiveFilters && (
                <button type="button" className="talento-clear-filters" onClick={clearFilters}>
                  Clear Filters
                </button>
              )}
            </div>
          </div>

          <div className="talento-jobs-filters" role="search" aria-label="Filter current job openings">
            <input
              type="search"
              className="talento-filter-input"
              placeholder="Job title or keyword..."
              aria-label="Search by job title or keyword"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setVisibleCount(PAGE_SIZE) }}
            />
            <select
              className="talento-filter-select"
              aria-label="Filter by location"
              value={locationFilter}
              onChange={(e) => { setLocationFilter(e.target.value); setVisibleCount(PAGE_SIZE) }}
            >
              <option value="">All Locations</option>
              {LOCATIONS_LIST.map((loc) => <option key={loc} value={loc}>{loc}</option>)}
            </select>
            <select
              className="talento-filter-select"
              aria-label="Filter by industry"
              value={industryFilter}
              onChange={(e) => { setIndustryFilter(e.target.value); setVisibleCount(PAGE_SIZE) }}
            >
              <option value="">All Industries</option>
              {INDUSTRIES_LIST.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
            </select>
            <select
              className="talento-filter-select"
              aria-label="Filter by job function"
              value={functionFilter}
              onChange={(e) => { setFunctionFilter(e.target.value); setVisibleCount(PAGE_SIZE) }}
            >
              <option value="">All Job Functions</option>
              {JOB_FUNCTIONS_LIST.map((fn) => <option key={fn} value={fn}>{fn}</option>)}
            </select>
            <select
              className="talento-filter-select"
              aria-label="Filter by experience"
              value={experienceFilter}
              onChange={(e) => { setExperienceFilter(e.target.value); setVisibleCount(PAGE_SIZE) }}
            >
              <option value="">All Experience</option>
              {EXPERIENCE_LIST.map((exp) => <option key={exp} value={exp}>{exp}</option>)}
            </select>
            <select
              className="talento-filter-select"
              aria-label="Filter by employment type"
              value={typeFilter}
              onChange={(e) => { setTypeFilter(e.target.value); setVisibleCount(PAGE_SIZE) }}
            >
              <option value="">All Employment Types</option>
              {EMPLOYMENT_TYPES_LIST.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          {jobsLoading ? (
            <div className="talento-jobs-empty" role="status">
              <p>Loading available openings...</p>
            </div>
          ) : jobsError ? (
            <div className="talento-jobs-empty-bar" role="alert">
              <div className="talento-jobs-empty-copy">
                <h3>NO CURRENT OPENINGS RIGHT NOW?</h3>
                <p>{jobsError}</p>
              </div>
              <div className="talento-jobs-empty-actions">
                <button type="button" className="talento-btn talento-btn-primary" onClick={() => openResumeModal()}>
                  SUBMIT YOUR RESUME <span className="talento-arrow">↗</span>
                </button>
              </div>
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="talento-jobs-empty-bar">
              <div className="talento-jobs-empty-copy">
                <h3>NO CURRENT OPENINGS RIGHT NOW?</h3>
                <p>
                  Share your profile with SMRIKAAM WORKFORCE. Our recruitment team can consider your profile for suitable future opportunities across our client network.
                </p>
              </div>
              <div className="talento-jobs-empty-actions">
                {hasActiveFilters && (
                  <button type="button" className="talento-btn talento-btn-secondary" onClick={clearFilters}>
                    CLEAR FILTERS
                  </button>
                )}
                <button type="button" className="talento-btn talento-btn-primary" onClick={() => openResumeModal()}>
                  SUBMIT YOUR RESUME <span className="talento-arrow">↗</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="talento-jobs-list">
                {filteredJobs.slice(0, visibleCount).map((job) => (
                  <article key={job.id} className="talento-job-row">
                    <div className="talento-job-main">
                      <h3>{job.title}</h3>
                      <div className="talento-job-attrs">
                        <span>{job.location}</span>
                        <span>{job.industry}</span>
                        <span>{job.experience}</span>
                        <span>{job.employmentType}</span>
                      </div>
                    </div>
                    <p className="talento-job-summary">{job.summary}</p>
                    <div className="talento-job-cta">
                      <button
                        type="button"
                        className="talento-btn talento-btn-primary"
                        onClick={() => openResumeModal(job.title)}
                      >
                        APPLY NOW <span className="talento-arrow">↗</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {visibleCount < filteredJobs.length && (
                <div style={{ marginTop: '20px', textAlign: 'center' }}>
                  <button
                    type="button"
                    className="talento-btn talento-btn-secondary"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  >
                    LOAD MORE OPENINGS
                  </button>
                </div>
              )}
              <div className="talento-jobs-footer-cta">
                <span>Not seeing a suitable role? Share your profile for future client opportunities.</span>
                <button type="button" className="talento-btn talento-btn-secondary" onClick={() => openResumeModal()}>
                  SUBMIT YOUR RESUME <span className="talento-arrow">↗</span>
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {/* SECTION 3 — CANDIDATE FAQ */}
      <section className="talento-faq-section anim-scroll" aria-label="Candidate Frequently Asked Questions">
        <div className="talento-careers-inner talento-faq-layout">
          <div className="talento-faq-left">
            <div className="talento-eyebrow">
              <span className="talento-eyebrow-line" aria-hidden="true"></span>
              <span>CANDIDATE FAQ</span>
            </div>
            <h2 className="talento-faq-title">FREQUENTLY ASKED QUESTIONS</h2>
            <p className="talento-faq-sub">
              Answers for candidates applying through SMRIKAAM WORKFORCE.
            </p>
          </div>
          <div className="talento-faq-right">
            <div className="talento-accordion">
              {CAREERS_FAQ_ITEMS.map((item, idx) => (
                <div key={item.q} className={`talento-faq-item ${activeFaq === idx ? 'active' : ''}`}>
                  <button
                    type="button"
                    className="talento-faq-trigger"
                    aria-expanded={activeFaq === idx}
                    onClick={() => setActiveFaq(activeFaq === idx ? null : idx)}
                  >
                    <span className="talento-faq-q">{item.q}</span>
                    <span className="talento-faq-toggle" aria-hidden="true">{activeFaq === idx ? '−' : '+'}</span>
                  </button>
                  <div className="talento-faq-panel" style={{ display: activeFaq === idx ? 'block' : 'none' }}>
                    <p className="talento-faq-answer">{item.a}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Candidate Resume / Application Modal */}
      {applyOpen && (
        <div className="talento-modal-backdrop" onClick={() => setApplyOpen(false)}>
          <div
            className="talento-modal-box"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="apply-modal-head"
          >
            <div className="talento-modal-header">
              <div>
                <span className="talento-modal-eyebrow">SMRIKAAM WORKFORCE CAREERS</span>
                <h3 id="apply-modal-head" className="talento-modal-title">
                  {formState.applyingJob ? `Apply: ${formState.applyingJob}` : 'Submit Your Resume'}
                </h3>
                <p className="talento-modal-sub">
                  Share your profile for consideration across client opportunities. Submitting a resume does not guarantee employment or an interview.
                </p>
              </div>
              <button
                type="button"
                className="talento-modal-close"
                onClick={() => setApplyOpen(false)}
                aria-label="Close application modal"
              >
                ✕
              </button>
            </div>

            <div className="talento-modal-body">
              <form onSubmit={handleCandidateSubmit}>
                <div className="talento-form-grid">
                  <div className="talento-field">
                    <label htmlFor="candFullName">Full Name *</label>
                    <input
                      id="candFullName"
                      type="text"
                      required
                      placeholder="e.g. Karthik Raja"
                      value={formState.fullName}
                      onChange={(e) => setFormState({ ...formState, fullName: e.target.value })}
                    />
                  </div>
                  <div className="talento-field">
                    <label htmlFor="candEmail">Email *</label>
                    <input
                      id="candEmail"
                      type="email"
                      required
                      placeholder="you@example.com"
                      value={formState.email}
                      onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                    />
                  </div>
                  <div className="talento-field">
                    <label htmlFor="candPhone">Phone *</label>
                    <input
                      id="candPhone"
                      type="tel"
                      required
                      placeholder="+91 98765 43210"
                      value={formState.phone}
                      onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
                    />
                  </div>
                  <div className="talento-field">
                    <label htmlFor="candLocation">Current Location *</label>
                    <input
                      id="candLocation"
                      type="text"
                      required
                      placeholder="e.g. Coimbatore, Tamil Nadu"
                      value={formState.currentLocation}
                      onChange={(e) => setFormState({ ...formState, currentLocation: e.target.value })}
                    />
                  </div>
                  <div className="talento-field">
                    <label htmlFor="candFunction">Preferred Job Function *</label>
                    <select
                      id="candFunction"
                      value={formState.preferredFunction}
                      onChange={(e) => setFormState({ ...formState, preferredFunction: e.target.value })}
                    >
                      {JOB_FUNCTIONS_LIST.map((fn) => <option key={fn} value={fn}>{fn}</option>)}
                    </select>
                  </div>
                  <div className="talento-field">
                    <label htmlFor="candIndustry">Preferred Industry *</label>
                    <select
                      id="candIndustry"
                      value={formState.preferredIndustry}
                      onChange={(e) => setFormState({ ...formState, preferredIndustry: e.target.value })}
                    >
                      {INDUSTRIES_LIST.map((ind) => <option key={ind} value={ind}>{ind}</option>)}
                    </select>
                  </div>
                  <div className="talento-field">
                    <label htmlFor="candExperience">Experience *</label>
                    <input
                      id="candExperience"
                      type="text"
                      required
                      placeholder="e.g. 4 Years"
                      value={formState.experience}
                      onChange={(e) => setFormState({ ...formState, experience: e.target.value })}
                    />
                  </div>
                  <div className="talento-field">
                    <label htmlFor="candResume">Resume Upload (PDF, DOC, DOCX — max 5 MB) *</label>
                    <input
                      id="candResume"
                      type="file"
                      accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      required
                      onChange={handleResumeChange}
                    />
                    {resumeFile && (
                      <small className="talento-file-meta">
                        Selected: {resumeFile.name} ({(resumeFile.size / 1024).toFixed(0)} KB)
                      </small>
                    )}
                  </div>
                  <div className="talento-field talento-field-full">
                    <label htmlFor="candAdditionalInfo">Additional Information (Optional)</label>
                    <textarea
                      id="candAdditionalInfo"
                      rows={3}
                      placeholder="Notice period, preferred work mode, or additional notes..."
                      value={formState.additionalInfo}
                      onChange={(e) => setFormState({ ...formState, additionalInfo: e.target.value })}
                    ></textarea>
                  </div>
                </div>

                {formStatus === 'submitting' && (
                  <div className="talento-upload-progress" role="progressbar" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
                    <div className="talento-upload-bar" style={{ width: `${uploadProgress}%` }} />
                  </div>
                )}

                {formMessage && (
                  <div className={`talento-alert ${formStatus === 'error' ? 'talento-alert-error' : 'talento-alert-success'}`}>
                    {formMessage}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                  <button type="button" className="talento-btn talento-btn-secondary" onClick={() => setApplyOpen(false)}>
                    Close
                  </button>
                  <button type="submit" disabled={formStatus === 'submitting'} className="talento-btn talento-btn-primary">
                    {formStatus === 'submitting' ? 'UPLOADING...' : 'SUBMIT RESUME ↗'}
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
