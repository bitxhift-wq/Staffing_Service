import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { apiUrl } from '../apiUrl'
import type { ContactEnquiry } from '../types'

const STATUSES = ['New', 'In Progress', 'Contacted', 'Completed', 'Closed']

export function EnquiriesView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('enquiries.write') || permissions.includes('dashboard.read') || permissions.includes('*')
  const canExport = permissions.includes('enquiries.export') || permissions.includes('dashboard.read') || permissions.includes('*')

  const [enquiries, setEnquiries] = useState<ContactEnquiry[]>([])
  const [admins, setAdmins] = useState<Array<{ id: number; fullName: string; email: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('')
  const [selected, setSelected] = useState<ContactEnquiry | null>(null)
  const [noteInput, setNoteInput] = useState('')
  const [saving, setSaving] = useState(false)

  const loadEnquiries = async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set('q', search.trim())
      if (statusFilter) qs.set('status', statusFilter)
      if (assigneeFilter) qs.set('assignedTo', assigneeFilter)
      const res = await apiRequest<{
        enquiries: ContactEnquiry[]
        admins: Array<{ id: number; fullName: string; email: string }>
      }>(`/api/admin/enquiries?${qs.toString()}`)
      setEnquiries(res.enquiries || [])
      setAdmins(res.admins || [])
      if (selected) {
        const refreshed = (res.enquiries || []).find((e) => e.id === selected.id)
        if (refreshed) setSelected(refreshed)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadEnquiries()
  }, [statusFilter, assigneeFilter])

  const handleUpdate = async (
    enquiry: ContactEnquiry,
    patch: { status?: string; assignedTo?: number | null; appendNote?: string }
  ) => {
    setSaving(true)
    setError('')
    try {
      await apiRequest(`/api/admin/enquiries/${enquiry.id}`, {
        method: 'PUT',
        body: JSON.stringify(patch)
      })
      if (patch.appendNote) setNoteInput('')
      onToast(`Updated enquiry ${enquiry.referenceId}.`)
      await loadEnquiries()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const badgeClass = (status: string) => {
    if (status === 'New') return 'cms-badge-orange'
    if (status === 'In Progress') return 'cms-badge-blue'
    if (status === 'Contacted') return 'cms-badge-amber'
    if (status === 'Completed') return 'cms-badge-green'
    return 'cms-badge-slate'
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Contact Enquiries</h3>
          <p className="cms-card-sub">
            Review shortlist &amp; contact leads, assign owners, track statuses, and maintain internal notes.
          </p>
        </div>
        {canExport && (
          <a
            href={apiUrl(`/api/admin/enquiries/export${statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ''}`)}
            className="cms-btn cms-btn-navy"
          >
            Export CSV ↓
          </a>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-toolbar-row">
        <div className="cms-filter-group">
          <input
            type="search"
            className="cms-input"
            style={{ width: 240 }}
            placeholder="Search name, company, email, ref..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void loadEnquiries()}>
            Search
          </button>
          <select className="cms-select" style={{ width: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select className="cms-select" style={{ width: 180 }} value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="">All Assignees</option>
            <option value="unassigned">Unassigned</option>
            {admins.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.fullName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <p>Loading enquiries...</p>
      ) : enquiries.length === 0 ? (
        <div className="cms-alert cms-alert-info">
          No enquiries found matching the current filter. Submissions from the public Request Shortlist &amp; Contact forms appear here automatically.
        </div>
      ) : (
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Contact</th>
                <th>Requirement</th>
                <th>Assigned To</th>
                <th>Status</th>
                <th>Received</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {enquiries.map((enq) => (
                <tr key={enq.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700 }}>{enq.referenceId}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{enq.fullName}</div>
                    <div style={{ fontSize: 12, color: '#475569' }}>{enq.companyName || '—'}</div>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>
                      {enq.email} · {enq.phone}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{enq.hiringModel || 'General Enquiry'}</div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>
                      {enq.positions ? `${enq.positions} positions · ` : ''}
                      {enq.requiredSkills || ''}
                    </div>
                  </td>
                  <td>{enq.assignedToName || <span style={{ color: '#94a3b8' }}>Unassigned</span>}</td>
                  <td>
                    <span className={`cms-badge ${badgeClass(enq.status)}`}>{enq.status}</span>
                  </td>
                  <td style={{ fontSize: 12, color: '#64748b' }}>{enq.createdAt.slice(0, 16).replace('T', ' ')}</td>
                  <td>
                    <button
                      type="button"
                      className="cms-btn cms-btn-secondary cms-btn-sm"
                      onClick={() => setSelected(enq)}
                    >
                      Details
                    </button>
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
              <h3>
                Enquiry {selected.referenceId} · {selected.fullName}
              </h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
            <div className="cms-modal-body">
              <div className="cms-form-grid" style={{ marginBottom: 18 }}>
                <div className="cms-field">
                  <label>Full Name</label>
                  <input type="text" className="cms-input" readOnly value={selected.fullName} />
                </div>
                <div className="cms-field">
                  <label>Company</label>
                  <input type="text" className="cms-input" readOnly value={selected.companyName || '—'} />
                </div>
                <div className="cms-field">
                  <label>Email</label>
                  <input type="text" className="cms-input" readOnly value={selected.email} />
                </div>
                <div className="cms-field">
                  <label>Phone</label>
                  <input type="text" className="cms-input" readOnly value={selected.phone} />
                </div>
                <div className="cms-field">
                  <label>Hiring Model</label>
                  <input type="text" className="cms-input" readOnly value={selected.hiringModel || '—'} />
                </div>
                <div className="cms-field">
                  <label>Positions &amp; Skills</label>
                  <input
                    type="text"
                    className="cms-input"
                    readOnly
                    value={`${selected.positions || '—'} · ${selected.requiredSkills || '—'}`}
                  />
                </div>
                <div className="cms-field cms-field-full">
                  <label>Role Brief / Message</label>
                  <textarea className="cms-textarea" rows={3} readOnly value={selected.details || '—'} />
                </div>

                <div className="cms-field">
                  <label>Workflow Status</label>
                  <select
                    className="cms-select"
                    disabled={!canWrite || saving}
                    value={selected.status}
                    onChange={(e) => void handleUpdate(selected, { status: e.target.value })}
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="cms-field">
                  <label>Assign to Administrator</label>
                  <select
                    className="cms-select"
                    disabled={!canWrite || saving}
                    value={selected.assignedTo ?? ''}
                    onChange={(e) =>
                      void handleUpdate(selected, { assignedTo: e.target.value ? Number(e.target.value) : null })
                    }
                  >
                    <option value="">Unassigned</option>
                    {admins.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName} ({a.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {canWrite && (
                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 14 }}>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    Add Internal Note
                  </label>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                    <input
                      type="text"
                      className="cms-input"
                      placeholder="Record follow-up call, shortlist status, or recruiter assignment note..."
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cms-btn cms-btn-primary"
                      disabled={saving || !noteInput.trim()}
                      onClick={() => void handleUpdate(selected, { appendNote: noteInput.trim() })}
                    >
                      Save Note
                    </button>
                  </div>
                </div>
              )}

              <div>
                <strong style={{ fontSize: 12.5, color: '#334155' }}>Internal Notes History</strong>
                {selected.notesHistory.length === 0 ? (
                  <p style={{ fontSize: 12.5, color: '#64748b', marginTop: 6 }}>No internal notes added yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    {selected.notesHistory.map((n, idx) => (
                      <div
                        key={idx}
                        style={{ padding: '8px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}
                      >
                        <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 2 }}>
                          <strong>{n.author}</strong> · {n.createdAt.slice(0, 16).replace('T', ' ')}
                        </div>
                        <div style={{ fontSize: 13 }}>{n.text}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
