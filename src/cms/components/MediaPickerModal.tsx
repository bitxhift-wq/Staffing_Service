import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import type { MediaAsset } from '../types'

const BUILTIN_SITE_ASSETS = [
  { label: 'Hero Interview Banner', url: '/images/staffing/hero-interview.jpg' },
  { label: 'Permanent Placement', url: '/images/staffing/permanent-placement.jpg' },
  { label: 'Executive Search', url: '/images/staffing/executive-search.jpg' },
  { label: 'Offshore Team', url: '/images/staffing/offshore-team.jpg' },
  { label: 'Payroll & Compliance', url: '/images/staffing/payroll-compliance.jpg' },
  { label: 'Where We Work Campus', url: '/images/staffing/where-we-work.jpg' },
  { label: 'Careers Hero', url: '/images/staffing/careers-hero.jpg' },
  { label: 'Architectural Glass Building', url: '/images/staffing/architectural-glass-building.jpg' },
  { label: 'Header Combined Logo', url: '/assets/smrikaam-workforce-combined-logo.png' },
  { label: 'Default OG Image (1200x630)', url: '/assets/Smrikaam_Workforce_OG_1200x630.png' }
]

export function MediaPickerModal({
  open,
  onClose,
  onSelect,
  canUpload = true
}: {
  open: boolean
  onClose: () => void
  onSelect: (url: string, altText?: string) => void
  canUpload?: boolean
}) {
  const [assets, setAssets] = useState<MediaAsset[]>([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'uploaded' | 'builtin'>('uploaded')

  const loadAssets = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ assets: MediaAsset[] }>(
        `/api/admin/media?q=${encodeURIComponent(search.trim())}`
      )
      setAssets(res.assets.filter((a) => a.mimeType.startsWith('image/')))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) {
      void loadAssets()
    }
  }, [open])

  if (!open) return null

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setError('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('category', 'banners')
      const res = await apiRequest<{ asset: MediaAsset }>('/api/admin/media/upload', {
        method: 'POST',
        body: fd
      })
      onSelect(res.asset.publicUrl, res.asset.altText || res.asset.originalName)
      onClose()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  return (
    <div className="cms-modal-backdrop" onClick={onClose}>
      <div className="cms-modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="cms-modal-head">
          <h3>Select Image Asset</h3>
          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="cms-modal-body">
          <div className="cms-toolbar-row">
            <div className="cms-tabs" style={{ marginBottom: 0 }}>
              <button
                type="button"
                className={`cms-tab ${tab === 'uploaded' ? 'active' : ''}`}
                onClick={() => setTab('uploaded')}
              >
                Uploaded Media ({assets.length})
              </button>
              <button
                type="button"
                className={`cms-tab ${tab === 'builtin' ? 'active' : ''}`}
                onClick={() => setTab('builtin')}
              >
                Site Default Assets
              </button>
            </div>

            {canUpload && (
              <label className="cms-btn cms-btn-primary cms-btn-sm" style={{ cursor: 'pointer' }}>
                {uploading ? 'Uploading...' : '+ Upload Image'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  disabled={uploading}
                  onChange={handleUpload}
                />
              </label>
            )}
          </div>

          {error && <div className="cms-alert cms-alert-error">{error}</div>}

          {tab === 'uploaded' ? (
            <>
              <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
                <input
                  type="search"
                  className="cms-input"
                  placeholder="Search uploaded images..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => void loadAssets()}>
                  Search
                </button>
              </div>
              {loading ? (
                <p>Loading media...</p>
              ) : assets.length === 0 ? (
                <div className="cms-alert cms-alert-info">
                  No uploaded images match yet. Upload an image above or switch to Site Default Assets.
                </div>
              ) : (
                <div className="cms-media-grid">
                  {assets.map((asset) => (
                    <div key={asset.id} className="cms-media-tile">
                      <div className="cms-media-thumb">
                        <img src={asset.publicUrl} alt={asset.altText || asset.originalName} />
                      </div>
                      <div className="cms-media-info">
                        <div className="cms-media-name" title={asset.originalName}>
                          {asset.originalName}
                        </div>
                        <div className="cms-media-meta">
                          {asset.width && asset.height ? `${asset.width}×${asset.height} · ` : ''}
                          {(asset.fileSize / 1024).toFixed(0)} KB
                        </div>
                        <button
                          type="button"
                          className="cms-btn cms-btn-navy cms-btn-sm"
                          style={{ marginTop: 6 }}
                          onClick={() => {
                            onSelect(asset.publicUrl, asset.altText || asset.originalName)
                            onClose()
                          }}
                        >
                          Use Image
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="cms-media-grid">
              {BUILTIN_SITE_ASSETS.map((item) => (
                <div key={item.url} className="cms-media-tile">
                  <div className="cms-media-thumb">
                    <img src={item.url} alt={item.label} />
                  </div>
                  <div className="cms-media-info">
                    <div className="cms-media-name">{item.label}</div>
                    <div className="cms-media-meta">{item.url}</div>
                    <button
                      type="button"
                      className="cms-btn cms-btn-navy cms-btn-sm"
                      style={{ marginTop: 6 }}
                      onClick={() => {
                        onSelect(item.url, item.label)
                        onClose()
                      }}
                    >
                      Select Asset
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
