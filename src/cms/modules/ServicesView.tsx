import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { MediaPickerModal } from '../components/MediaPickerModal'
import type { CmsService } from '../types'

export function ServicesView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('services.write')
  const [services, setServices] = useState<CmsService[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Partial<CmsService> & { featuresText?: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  const loadServices = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ services: CmsService[] }>('/api/admin/services')
      setServices(res.services)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadServices()
  }, [])

  const openModal = (svc?: CmsService) => {
    if (svc) {
      setEditing({ ...svc, featuresText: svc.features.join('\n') })
    } else {
      setEditing({
        title: '',
        slug: '',
        serviceType: '',
        shortDescription: '',
        fullDescription: '',
        imageUrl: '/images/staffing/hero-interview.jpg',
        targetUrl: '/#staffing-models',
        featuresText: '',
        status: 'published'
      })
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing) return
    setSaving(true)
    setError('')
    try {
      const payload = {
        ...editing,
        features: (editing.featuresText || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
      }
      if (editing.id) {
        await apiRequest(`/api/admin/services/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        })
        onToast('Service updated & live site refreshed.')
      } else {
        await apiRequest('/api/admin/services', {
          method: 'POST',
          body: JSON.stringify(payload)
        })
        onToast('Service created.')
      }
      setEditing(null)
      await loadServices()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleReorder = async (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir
    if (nextIdx < 0 || nextIdx >= services.length) return
    const copy = [...services]
    const [moved] = copy.splice(idx, 1)
    copy.splice(nextIdx, 0, moved)
    setServices(copy)
    try {
      await apiRequest('/api/admin/services/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds: copy.map((s) => s.id) })
      })
      onToast('Service order saved.')
    } catch (err) {
      setError((err as Error).message)
      await loadServices()
    }
  }

  const toggleStatus = async (svc: CmsService) => {
    const nextStatus = svc.status === 'published' ? 'draft' : 'published'
    try {
      await apiRequest(`/api/admin/services/${svc.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus })
      })
      onToast(`Service "${svc.title}" set to ${nextStatus}.`)
      await loadServices()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const handleDelete = async (svc: CmsService) => {
    if (!window.confirm(`Delete service "${svc.title}"?`)) return
    try {
      await apiRequest(`/api/admin/services/${svc.id}`, { method: 'DELETE' })
      onToast('Service deleted.')
      await loadServices()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Services Management</h3>
          <p className="cms-card-sub">
            Manage staffing models and practice areas displayed on the public website.
          </p>
        </div>
        {canWrite && (
          <button type="button" className="cms-btn cms-btn-primary" onClick={() => openModal()}>
            + Add Service
          </button>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      {loading ? (
        <p>Loading services...</p>
      ) : (
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Service</th>
                <th>Target URL</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {services.map((svc, idx) => (
                <tr key={svc.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {canWrite && (
                      <div style={{ display: 'inline-flex', gap: 4, marginRight: 8 }}>
                        <button
                          type="button"
                          className="cms-btn cms-btn-secondary cms-btn-sm"
                          disabled={idx === 0}
                          onClick={() => handleReorder(idx, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="cms-btn cms-btn-secondary cms-btn-sm"
                          disabled={idx === services.length - 1}
                          onClick={() => handleReorder(idx, 1)}
                        >
                          ↓
                        </button>
                      </div>
                    )}
                    #{idx + 1}
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      {svc.imageUrl && (
                        <img
                          src={svc.imageUrl}
                          alt=""
                          style={{ width: 52, height: 38, objectFit: 'cover', borderRadius: 6, border: '1px solid #e2e8f0' }}
                        />
                      )}
                      <div>
                        <div style={{ fontWeight: 600 }}>{svc.title}</div>
                        <div style={{ fontSize: 12, color: '#64748b', maxWidth: 360 }}>{svc.shortDescription}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{svc.targetUrl || '—'}</td>
                  <td>
                    <span className={`cms-badge ${svc.status === 'published' ? 'cms-badge-green' : 'cms-badge-amber'}`}>
                      {svc.status}
                    </span>
                  </td>
                  <td>
                    {canWrite && (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => openModal(svc)}>
                          Edit
                        </button>
                        <button type="button" className="cms-btn cms-btn-navy cms-btn-sm" onClick={() => toggleStatus(svc)}>
                          {svc.status === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                        <button type="button" className="cms-btn cms-btn-danger cms-btn-sm" onClick={() => handleDelete(svc)}>
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <div className="cms-modal-backdrop" onClick={() => setEditing(null)}>
          <div className="cms-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>{editing.id ? `Edit Service: ${editing.title}` : 'Add Staffing Service'}</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setEditing(null)}>
                Close
              </button>
            </div>
            <form onSubmit={handleSave}>
              <div className="cms-modal-body">
                <div className="cms-form-grid">
                  <div className="cms-field">
                    <label>Service Title *</label>
                    <input
                      type="text"
                      className="cms-input"
                      required
                      value={editing.title || ''}
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Slug</label>
                    <input
                      type="text"
                      className="cms-input"
                      placeholder="auto-from-title"
                      value={editing.slug || ''}
                      onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Service Category / Type</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editing.serviceType || ''}
                      onChange={(e) => setEditing({ ...editing, serviceType: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Target URL / Section Link</label>
                    <input
                      type="text"
                      className="cms-input"
                      placeholder="/#staffing-models"
                      value={editing.targetUrl || ''}
                      onChange={(e) => setEditing({ ...editing, targetUrl: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Service Image</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        className="cms-input"
                        value={editing.imageUrl || ''}
                        onChange={(e) => setEditing({ ...editing, imageUrl: e.target.value })}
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
                    <label>Short Description</label>
                    <textarea
                      className="cms-textarea"
                      rows={2}
                      value={editing.shortDescription || ''}
                      onChange={(e) => setEditing({ ...editing, shortDescription: e.target.value })}
                    />
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Detailed Description</label>
                    <textarea
                      className="cms-textarea"
                      rows={3}
                      value={editing.fullDescription || ''}
                      onChange={(e) => setEditing({ ...editing, fullDescription: e.target.value })}
                    />
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Key Features (one per line)</label>
                    <textarea
                      className="cms-textarea"
                      rows={3}
                      value={editing.featuresText || ''}
                      onChange={(e) => setEditing({ ...editing, featuresText: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Service'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MediaPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(url) => setEditing((prev) => (prev ? { ...prev, imageUrl: url } : prev))}
        canUpload={permissions.includes('media.write')}
      />
    </div>
  )
}
