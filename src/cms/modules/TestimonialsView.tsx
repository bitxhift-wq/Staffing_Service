import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { MediaPickerModal } from '../components/MediaPickerModal'
import type { Testimonial } from '../types'

export function TestimonialsView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('testimonials.write')
  const [items, setItems] = useState<Testimonial[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Partial<Testimonial> | null>(null)
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ testimonials: Testimonial[] }>('/api/admin/testimonials')
      setItems(res.testimonials)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing) return
    setSaving(true)
    setError('')
    try {
      if (editing.id) {
        await apiRequest(`/api/admin/testimonials/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(editing)
        })
        onToast('Testimonial updated.')
      } else {
        await apiRequest('/api/admin/testimonials', {
          method: 'POST',
          body: JSON.stringify(editing)
        })
        onToast('Testimonial created.')
      }
      setEditing(null)
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (item: Testimonial) => {
    if (!window.confirm(`Delete testimonial from "${item.clientName}"?`)) return
    try {
      await apiRequest(`/api/admin/testimonials/${item.id}`, { method: 'DELETE' })
      onToast('Testimonial deleted.')
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Testimonials</h3>
          <p className="cms-card-sub">Manage verified client quotes displayed on the public website.</p>
        </div>
        {canWrite && (
          <button
            type="button"
            className="cms-btn cms-btn-primary"
            onClick={() =>
              setEditing({ clientName: '', clientRole: '', companyName: '', quote: '', rating: 5, avatarUrl: '', status: 'published' })
            }
          >
            + Add Testimonial
          </button>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      {loading ? (
        <p>Loading testimonials...</p>
      ) : items.length === 0 ? (
        <div className="cms-alert cms-alert-info">
          No testimonials added yet. Published testimonials automatically appear on the public website and Testimonials blocks.
        </div>
      ) : (
        <div className="cms-grid-2">
          {items.map((item) => (
            <div key={item.id} className="cms-card cms-card-hover">
              <div className="cms-card-header" style={{ marginBottom: 10 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>{item.clientName}</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    {item.clientRole} {item.companyName ? `· ${item.companyName}` : ''}
                  </div>
                </div>
                <span className={`cms-badge ${item.status === 'published' ? 'cms-badge-green' : 'cms-badge-amber'}`}>
                  {item.status}
                </span>
              </div>
              <p style={{ fontSize: 13.5, color: '#334155', margin: '0 0 12px', fontStyle: 'italic' }}>
                “{item.quote}”
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--sw-black)', fontWeight: 700, letterSpacing: '0.08em' }}>{'★'.repeat(item.rating)}</span>
                {canWrite && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setEditing({ ...item })}>
                      Edit
                    </button>
                    <button type="button" className="cms-btn cms-btn-danger cms-btn-sm" onClick={() => handleDelete(item)}>
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="cms-modal-backdrop" onClick={() => setEditing(null)}>
          <div className="cms-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>{editing.id ? 'Edit Testimonial' : 'Add Testimonial'}</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setEditing(null)}>
                Close
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="cms-modal-body">
                <div className="cms-form-grid">
                  <div className="cms-field">
                    <label>Client Name *</label>
                    <input
                      type="text"
                      className="cms-input"
                      required
                      value={editing.clientName || ''}
                      onChange={(e) => setEditing({ ...editing, clientName: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Role / Title</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editing.clientRole || ''}
                      onChange={(e) => setEditing({ ...editing, clientRole: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Company Name</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editing.companyName || ''}
                      onChange={(e) => setEditing({ ...editing, companyName: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Rating (1–5)</label>
                    <select
                      className="cms-select"
                      value={editing.rating ?? 5}
                      onChange={(e) => setEditing({ ...editing, rating: Number(e.target.value) })}
                    >
                      {[5, 4, 3, 2, 1].map((r) => (
                        <option key={r} value={r}>
                          {r} Stars
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cms-field">
                    <label>Avatar Image</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        className="cms-input"
                        value={editing.avatarUrl || ''}
                        onChange={(e) => setEditing({ ...editing, avatarUrl: e.target.value })}
                      />
                      <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setPickerOpen(true)}>
                        Pick
                      </button>
                    </div>
                  </div>
                  <div className="cms-field">
                    <label>Status</label>
                    <select
                      className="cms-select"
                      value={editing.status || 'published'}
                      onChange={(e) => setEditing({ ...editing, status: e.target.value })}
                    >
                      <option value="published">Published</option>
                      <option value="draft">Draft</option>
                    </select>
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Testimonial Quote *</label>
                    <textarea
                      className="cms-textarea"
                      rows={4}
                      required
                      value={editing.quote || ''}
                      onChange={(e) => setEditing({ ...editing, quote: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Testimonial'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MediaPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(url) => setEditing((prev) => (prev ? { ...prev, avatarUrl: url } : prev))}
        canUpload={permissions.includes('media.write')}
      />
    </div>
  )
}
