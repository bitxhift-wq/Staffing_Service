import React, { useEffect, useState } from 'react'
import { ApiError, apiRequest } from '../api'
import type { MediaAsset } from '../types'

const CATEGORIES = ['all', 'general', 'banners', 'services', 'blog', 'logos', 'documents']

export function MediaLibraryView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('media.write')
  const [assets, setAssets] = useState<MediaAsset[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [uploadCategory, setUploadCategory] = useState('general')
  const [uploading, setUploading] = useState(false)
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null)

  const loadAssets = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ assets?: MediaAsset[]; media?: MediaAsset[] }>(
        `/api/admin/media?q=${encodeURIComponent(search.trim())}&category=${encodeURIComponent(category)}`
      )
      setAssets(res.assets || res.media || [])
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAssets()
  }, [category])

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 10 * 1024 * 1024) {
      setError('File exceeds maximum 10 MB upload limit.')
      e.target.value = ''
      return
    }
    setUploading(true)
    setError('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('category', uploadCategory)
      await apiRequest('/api/admin/media/upload', { method: 'POST', body: fd })
      onToast(`Uploaded "${file.name}".`)
      await loadAssets()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleReplace = async (asset: MediaAsset, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      await apiRequest(`/api/admin/media/${asset.id}/replace`, { method: 'POST', body: fd })
      onToast(`Replaced "${asset.originalName}" cleanly (URL preserved).`)
      await loadAssets()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      e.target.value = ''
    }
  }

  const handleUpdateMeta = async (asset: MediaAsset, nextCat: string, nextAlt: string) => {
    try {
      await apiRequest(`/api/admin/media/${asset.id}`, {
        method: 'PUT',
        body: JSON.stringify({ category: nextCat, altText: nextAlt })
      })
      onToast('Media metadata updated.')
      await loadAssets()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const handleDelete = async (asset: MediaAsset) => {
    if (!window.confirm(`Delete "${asset.originalName}"?`)) return
    try {
      await apiRequest(`/api/admin/media/${asset.id}`, { method: 'DELETE' })
      onToast('Media asset deleted.')
      if (previewAsset?.id === asset.id) setPreviewAsset(null)
      await loadAssets()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MEDIA_IN_USE') {
        if (window.confirm(`${err.message}\n\nForce delete anyway?`)) {
          await apiRequest(`/api/admin/media/${asset.id}?force=1`, { method: 'DELETE' })
          onToast('Media asset force-deleted.')
          await loadAssets()
        }
      } else {
        setError((err as Error).message)
      }
    }
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Media Library</h3>
          <p className="cms-card-sub">
            Upload, preview, categorize, replace, and manage images &amp; PDFs (PNG, JPG, WebP, GIF max 5 MB · PDF max 10 MB).
          </p>
        </div>

        {canWrite && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select
              className="cms-select"
              style={{ width: 130 }}
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value)}
            >
              {CATEGORIES.filter((c) => c !== 'all').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <label className="cms-btn cms-btn-primary" style={{ cursor: 'pointer' }}>
              {uploading ? 'Uploading...' : '+ Upload Media'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                hidden
                disabled={uploading}
                onChange={handleUpload}
              />
            </label>
          </div>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-toolbar-row">
        <div className="cms-filter-group">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              className={`cms-btn cms-btn-sm ${category === c ? 'cms-btn-navy' : 'cms-btn-secondary'}`}
              onClick={() => setCategory(c)}
            >
              {c.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="cms-filter-group">
          <input
            type="search"
            className="cms-input"
            style={{ width: 220 }}
            placeholder="Search filename or alt..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void loadAssets()}>
            Search
          </button>
        </div>
      </div>

      {loading ? (
        <p>Loading media assets...</p>
      ) : assets.length === 0 ? (
        <div className="cms-alert cms-alert-info">
          No media assets uploaded in this category yet. Use <strong>+ Upload Media</strong> to add images or documents.
        </div>
      ) : (
        <div className="cms-media-grid">
          {assets.map((asset) => (
            <div key={asset.id} className="cms-media-tile">
              <div className="cms-media-thumb" style={{ cursor: 'pointer' }} onClick={() => setPreviewAsset(asset)}>
                {asset.mimeType.startsWith('image/') ? (
                  <img src={asset.publicUrl} alt={asset.altText || asset.originalName} />
                ) : (
                  <span className="cms-badge cms-badge-navy">PDF DOCUMENT</span>
                )}
              </div>
              <div className="cms-media-info">
                <div className="cms-media-name" title={asset.originalName}>
                  {asset.originalName}
                </div>
                <div className="cms-media-meta">
                  {asset.width && asset.height ? `${asset.width}×${asset.height} px · ` : ''}
                  {formatBytes(asset.fileSize)} · {asset.category}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                  <button
                    type="button"
                    className="cms-btn cms-btn-secondary cms-btn-sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(asset.publicUrl)
                      onToast('Public asset URL copied.')
                    }}
                  >
                    Copy URL
                  </button>
                  {canWrite && (
                    <>
                      <label className="cms-btn cms-btn-secondary cms-btn-sm" style={{ cursor: 'pointer' }}>
                        Replace
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                          hidden
                          onChange={(e) => handleReplace(asset, e)}
                        />
                      </label>
                      <button
                        type="button"
                        className="cms-btn cms-btn-danger cms-btn-sm"
                        onClick={() => handleDelete(asset)}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {previewAsset && (
        <div className="cms-modal-backdrop" onClick={() => setPreviewAsset(null)}>
          <div className="cms-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>{previewAsset.originalName}</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setPreviewAsset(null)}>
                Close
              </button>
            </div>
            <div className="cms-modal-body">
              {previewAsset.mimeType.startsWith('image/') && (
                <img
                  src={previewAsset.publicUrl}
                  alt={previewAsset.altText || previewAsset.originalName}
                  style={{ width: '100%', maxHeight: 360, objectFit: 'contain', background: '#f8fafc', borderRadius: 8, marginBottom: 14 }}
                />
              )}
              <div className="cms-form-grid">
                <div className="cms-field">
                  <label>Public URL</label>
                  <input type="text" className="cms-input" readOnly value={previewAsset.publicUrl} />
                </div>
                <div className="cms-field">
                  <label>Dimensions &amp; Size</label>
                  <input
                    type="text"
                    className="cms-input"
                    readOnly
                    value={`${previewAsset.width ? `${previewAsset.width}×${previewAsset.height} px · ` : ''}${formatBytes(previewAsset.fileSize)} (${previewAsset.mimeType})`}
                  />
                </div>
                <div className="cms-field">
                  <label>Category</label>
                  <select
                    className="cms-select"
                    disabled={!canWrite}
                    value={previewAsset.category}
                    onChange={(e) => setPreviewAsset({ ...previewAsset, category: e.target.value })}
                  >
                    {CATEGORIES.filter((c) => c !== 'all').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="cms-field">
                  <label>Alt Text</label>
                  <input
                    type="text"
                    className="cms-input"
                    disabled={!canWrite}
                    value={previewAsset.altText}
                    onChange={(e) => setPreviewAsset({ ...previewAsset, altText: e.target.value })}
                  />
                </div>
              </div>
            </div>
            {canWrite && (
              <div className="cms-modal-foot">
                <button
                  type="button"
                  className="cms-btn cms-btn-primary"
                  onClick={() => {
                    void handleUpdateMeta(previewAsset, previewAsset.category, previewAsset.altText)
                    setPreviewAsset(null)
                  }}
                >
                  Save Metadata
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
