import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { MediaPickerModal } from '../components/MediaPickerModal'
import type { HeaderFooterSettings } from '../types'

export function HeaderFooterView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('header_footer.write')
  const [settings, setSettings] = useState<HeaderFooterSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)

  useEffect(() => {
    setLoading(true)
    apiRequest<{ headerFooter?: HeaderFooterSettings }>('/api/admin/settings')
      .then((res) => {
        if (res.headerFooter) setSettings(res.headerFooter)
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false))
  }, [])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!settings) return
    setSaving(true)
    setError('')
    try {
      await apiRequest('/api/admin/settings/header-footer', {
        method: 'PUT',
        body: JSON.stringify(settings)
      })
      onToast('Header & Footer updated on live website.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="cms-card">Loading Header &amp; Footer configuration...</div>
  if (!settings) return <div className="cms-alert cms-alert-error">{error || 'Unable to load settings.'}</div>

  return (
    <form onSubmit={handleSave} className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Header &amp; Footer Management</h3>
          <p className="cms-card-sub">
            Update brand logo, primary header CTA, contact details, social links, footer columns, and copyright text.
          </p>
        </div>
        {canWrite && (
          <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Header & Footer'}
          </button>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-form-grid">
        <div className="cms-field">
          <label>Website Logo URL</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              className="cms-input"
              disabled={!canWrite}
              value={settings.logoUrl}
              onChange={(e) => setSettings({ ...settings, logoUrl: e.target.value })}
            />
            {canWrite && (
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setPickerOpen(true)}>
                Pick
              </button>
            )}
          </div>
        </div>
        <div className="cms-field">
          <label>Logo Alt Text</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.logoAlt}
            onChange={(e) => setSettings({ ...settings, logoAlt: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Header CTA Button Label</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.ctaLabel}
            onChange={(e) => setSettings({ ...settings, ctaLabel: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Header CTA Link</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.ctaHref}
            onChange={(e) => setSettings({ ...settings, ctaHref: e.target.value })}
          />
        </div>

        <div className="cms-field cms-field-full">
          <label>Footer Brand Summary</label>
          <textarea
            className="cms-textarea"
            rows={2}
            disabled={!canWrite}
            value={settings.footerDescription}
            onChange={(e) => setSettings({ ...settings, footerDescription: e.target.value })}
          />
        </div>

        <div className="cms-field">
          <label>Official Contact Email</label>
          <input
            type="email"
            className="cms-input"
            disabled={!canWrite}
            value={settings.contactEmail}
            onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Phone / WhatsApp</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.contactPhone}
            onChange={(e) => setSettings({ ...settings, contactPhone: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Footer Location Label</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.footerLocation}
            onChange={(e) => setSettings({ ...settings, footerLocation: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Office Address</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.contactAddress}
            onChange={(e) => setSettings({ ...settings, contactAddress: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Copyright Notice</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.copyrightText}
            onChange={(e) => setSettings({ ...settings, copyrightText: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Footer Tagline</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.footerTagline}
            onChange={(e) => setSettings({ ...settings, footerTagline: e.target.value })}
          />
        </div>
      </div>

      <div style={{ marginTop: 22, borderTop: '1px solid #e2e8f0', paddingTop: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <strong style={{ fontSize: 14 }}>Social Media Links</strong>
          {canWrite && (
            <button
              type="button"
              className="cms-btn cms-btn-secondary cms-btn-sm"
              onClick={() =>
                setSettings({
                  ...settings,
                  socialLinks: [...(settings.socialLinks || []), { label: 'Social Link', url: 'https://', isVisible: true }]
                })
              }
            >
              + Add Social Link
            </button>
          )}
        </div>
        {(settings.socialLinks || []).map((link, idx) => (
          <div key={idx} style={{ display: 'flex', gap: 10, marginBottom: 8, alignItems: 'center' }}>
            <input
              type="text"
              className="cms-input"
              style={{ maxWidth: 160 }}
              disabled={!canWrite}
              value={link.label}
              onChange={(e) => {
                const next = [...settings.socialLinks]
                next[idx] = { ...next[idx], label: e.target.value }
                setSettings({ ...settings, socialLinks: next })
              }}
            />
            <input
              type="url"
              className="cms-input"
              disabled={!canWrite}
              value={link.url}
              onChange={(e) => {
                const next = [...settings.socialLinks]
                next[idx] = { ...next[idx], url: e.target.value }
                setSettings({ ...settings, socialLinks: next })
              }}
            />
            <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={link.isVisible}
                onChange={(e) => {
                  const next = [...settings.socialLinks]
                  next[idx] = { ...next[idx], isVisible: e.target.checked }
                  setSettings({ ...settings, socialLinks: next })
                }}
              />
              Visible
            </label>
            {canWrite && (
              <button
                type="button"
                className="cms-btn cms-btn-danger cms-btn-sm"
                onClick={() =>
                  setSettings({
                    ...settings,
                    socialLinks: settings.socialLinks.filter((_, j) => j !== idx)
                  })
                }
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>

      <MediaPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(url) => setSettings((prev) => (prev ? { ...prev, logoUrl: url } : prev))}
        canUpload={permissions.includes('media.write')}
      />
    </form>
  )
}
