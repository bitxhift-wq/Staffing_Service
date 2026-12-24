import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { MediaPickerModal } from '../components/MediaPickerModal'
import type { NavItem, SeoDefaults, WebsitePage } from '../types'

export function NavigationView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('navigation.write')
  const [items, setItems] = useState<NavItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true)
    apiRequest<{ navigationMenus?: { headerItems: NavItem[] } }>('/api/admin/settings')
      .then((res) => {
        if (res.navigationMenus?.headerItems) {
          setItems(res.navigationMenus.headerItems)
        }
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false))
  }, [])

  const move = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir
    if (nextIdx < 0 || nextIdx >= items.length) return
    const copy = [...items]
    const [m] = copy.splice(idx, 1)
    copy.splice(nextIdx, 0, m)
    setItems(copy.map((item, i) => ({ ...item, sortOrder: i + 1 })))
  }

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `nav-${Date.now()}`,
        label: 'NEW LINK',
        target: '',
        href: '/blog',
        isVisible: true,
        sortOrder: prev.length + 1
      }
    ])
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    try {
      await apiRequest('/api/admin/settings/navigation', {
        method: 'PUT',
        body: JSON.stringify({ headerItems: items })
      })
      onToast('Navigation menu saved & live website updated.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="cms-card">Loading navigation menu...</div>

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Navigation Menu Management</h3>
          <p className="cms-card-sub">
            Configure top header navigation links, order, and visibility (including Careers, Blog/Insights, and custom pages).
          </p>
        </div>
        {canWrite && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cms-btn cms-btn-secondary" onClick={addItem}>
              + Add Link
            </button>
            <button type="button" className="cms-btn cms-btn-primary" disabled={saving} onClick={handleSave}>
              {saving ? 'Saving...' : 'Save Navigation'}
            </button>
          </div>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-table-wrap">
        <table className="cms-table">
          <thead>
            <tr>
              <th>Order</th>
              <th>Label</th>
              <th>URL / Anchor</th>
              <th>Target Key</th>
              <th>Visible</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => (
              <tr key={item.id}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {canWrite && (
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" disabled={idx === 0} onClick={() => move(idx, -1)}>
                        ↑
                      </button>
                      <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" disabled={idx === items.length - 1} onClick={() => move(idx, 1)}>
                        ↓
                      </button>
                    </div>
                  )}
                </td>
                <td>
                  <input
                    type="text"
                    className="cms-input"
                    disabled={!canWrite}
                    value={item.label}
                    onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    className="cms-input"
                    disabled={!canWrite}
                    value={item.href}
                    onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, href: e.target.value } : x)))}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    className="cms-input"
                    disabled={!canWrite}
                    placeholder="optional section id"
                    value={item.target}
                    onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, target: e.target.value } : x)))}
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={item.isVisible}
                    onChange={(e) =>
                      setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, isVisible: e.target.checked } : x)))
                    }
                  />
                </td>
                <td>
                  {canWrite && (
                    <button
                      type="button"
                      className="cms-btn cms-btn-danger cms-btn-sm"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Remove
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

export function SeoView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('seo.write')
  const [seo, setSeo] = useState<SeoDefaults | null>(null)
  const [pages, setPages] = useState<WebsitePage[]>([])
  const [selectedPage, setSelectedPage] = useState<WebsitePage | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pickerCallback, setPickerCallback] = useState<((url: string) => void) | null>(null)

  useEffect(() => {
    setLoading(true)
    Promise.all([
      apiRequest<{ seoDefaults?: SeoDefaults }>('/api/admin/settings'),
      apiRequest<{ pages: WebsitePage[] }>('/api/admin/pages')
    ])
      .then(([sRes, pRes]) => {
        if (sRes.seoDefaults) setSeo(sRes.seoDefaults)
        setPages(pRes.pages)
        if (pRes.pages.length > 0) setSelectedPage({ ...pRes.pages[0] })
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false))
  }, [])

  const saveGlobalSeo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!seo) return
    setSaving(true)
    setError('')
    try {
      await apiRequest('/api/admin/settings/seo', { method: 'PUT', body: JSON.stringify(seo) })
      onToast('Global SEO settings saved & sitemap invalidated.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const savePageSeo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedPage) return
    setSaving(true)
    setError('')
    try {
      await apiRequest(`/api/admin/pages/${selectedPage.id}`, {
        method: 'PUT',
        body: JSON.stringify(selectedPage)
      })
      onToast(`SEO metadata updated for "${selectedPage.title}".`)
      const refreshed = await apiRequest<{ pages: WebsitePage[] }>('/api/admin/pages')
      setPages(refreshed.pages)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="cms-card">Loading SEO configuration...</div>

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      {seo && (
        <form onSubmit={saveGlobalSeo} className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Global SEO &amp; XML Sitemap</h3>
              <p className="cms-card-sub">
                Configure site-wide meta defaults, Open Graph fallback image, robots directives, and XML sitemap inclusion.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="cms-btn cms-btn-secondary cms-btn-sm">
                View XML Sitemap ↗
              </a>
              <a href="/robots.txt" target="_blank" rel="noreferrer" className="cms-btn cms-btn-secondary cms-btn-sm">
                View robots.txt ↗
              </a>
              {canWrite && (
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  Save Global SEO
                </button>
              )}
            </div>
          </div>

          <div className="cms-form-grid">
            <div className="cms-field">
              <label>Default Meta Title</label>
              <input
                type="text"
                className="cms-input"
                disabled={!canWrite}
                value={seo.defaultMetaTitle}
                onChange={(e) => setSeo({ ...seo, defaultMetaTitle: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Robots Directive</label>
              <input
                type="text"
                className="cms-input"
                disabled={!canWrite}
                value={seo.robotsDirective}
                onChange={(e) => setSeo({ ...seo, robotsDirective: e.target.value })}
              />
            </div>
            <div className="cms-field cms-field-full">
              <label>Default Meta Description</label>
              <textarea
                className="cms-textarea"
                rows={2}
                disabled={!canWrite}
                value={seo.defaultMetaDescription}
                onChange={(e) => setSeo({ ...seo, defaultMetaDescription: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Default Keywords</label>
              <input
                type="text"
                className="cms-input"
                disabled={!canWrite}
                value={seo.defaultKeywords}
                onChange={(e) => setSeo({ ...seo, defaultKeywords: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Default Open Graph Image</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  className="cms-input"
                  disabled={!canWrite}
                  value={seo.defaultOgImage}
                  onChange={(e) => setSeo({ ...seo, defaultOgImage: e.target.value })}
                />
                {canWrite && (
                  <button
                    type="button"
                    className="cms-btn cms-btn-secondary cms-btn-sm"
                    onClick={() => setPickerCallback(() => (url: string) => setSeo({ ...seo, defaultOgImage: url }))}
                  >
                    Pick
                  </button>
                )}
              </div>
            </div>
            <div className="cms-field">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={seo.includeCareersInSitemap}
                  onChange={(e) => setSeo({ ...seo, includeCareersInSitemap: e.target.checked })}
                />
                Include /careers in sitemap.xml
              </label>
            </div>
            <div className="cms-field">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={seo.includeBlogInSitemap}
                  onChange={(e) => setSeo({ ...seo, includeBlogInSitemap: e.target.checked })}
                />
                Include published blog posts in sitemap.xml
              </label>
            </div>
          </div>
        </form>
      )}

      {selectedPage && (
        <form onSubmit={savePageSeo} className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Per-Page SEO &amp; Slug Overrides</h3>
              <p className="cms-card-sub">Edit meta tags, canonical URL, Open Graph tags, and robots per page.</p>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <select
                className="cms-select"
                style={{ width: 240 }}
                value={selectedPage.id}
                onChange={(e) => {
                  const found = pages.find((p) => p.id === Number(e.target.value))
                  if (found) setSelectedPage({ ...found })
                }}
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} (/{p.slug === 'home' ? '' : p.slug})
                  </option>
                ))}
              </select>
              {permissions.includes('pages.write') && (
                <button type="submit" className="cms-btn cms-btn-navy" disabled={saving}>
                  Save Page SEO
                </button>
              )}
            </div>
          </div>

          <div className="cms-form-grid">
            <div className="cms-field">
              <label>URL Slug</label>
              <input
                type="text"
                className="cms-input"
                disabled={selectedPage.pageType !== 'custom' || !permissions.includes('pages.write')}
                value={selectedPage.slug}
                onChange={(e) => setSelectedPage({ ...selectedPage, slug: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Canonical URL</label>
              <input
                type="text"
                className="cms-input"
                value={selectedPage.canonicalUrl}
                onChange={(e) => setSelectedPage({ ...selectedPage, canonicalUrl: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Meta Title</label>
              <input
                type="text"
                className="cms-input"
                value={selectedPage.metaTitle}
                onChange={(e) => setSelectedPage({ ...selectedPage, metaTitle: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Robots Directive</label>
              <select
                className="cms-select"
                value={selectedPage.robots}
                onChange={(e) => setSelectedPage({ ...selectedPage, robots: e.target.value })}
              >
                <option value="index, follow">index, follow</option>
                <option value="noindex, follow">noindex, follow</option>
                <option value="noindex, nofollow">noindex, nofollow</option>
              </select>
            </div>
            <div className="cms-field cms-field-full">
              <label>Meta Description</label>
              <textarea
                className="cms-textarea"
                rows={2}
                value={selectedPage.metaDescription}
                onChange={(e) => setSelectedPage({ ...selectedPage, metaDescription: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Open Graph Title</label>
              <input
                type="text"
                className="cms-input"
                value={selectedPage.ogTitle}
                onChange={(e) => setSelectedPage({ ...selectedPage, ogTitle: e.target.value })}
              />
            </div>
            <div className="cms-field">
              <label>Open Graph Image</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  className="cms-input"
                  value={selectedPage.ogImage}
                  onChange={(e) => setSelectedPage({ ...selectedPage, ogImage: e.target.value })}
                />
                <button
                  type="button"
                  className="cms-btn cms-btn-secondary cms-btn-sm"
                  onClick={() =>
                    setPickerCallback(() => (url: string) =>
                      setSelectedPage((prev) => (prev ? { ...prev, ogImage: url } : prev))
                    )
                  }
                >
                  Pick
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      <MediaPickerModal
        open={Boolean(pickerCallback)}
        onClose={() => setPickerCallback(null)}
        onSelect={(url) => pickerCallback?.(url)}
        canUpload={permissions.includes('media.write')}
      />
    </div>
  )
}
