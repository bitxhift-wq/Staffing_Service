import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { MediaPickerModal } from '../components/MediaPickerModal'
import { RichTextEditor } from '../components/RichTextEditor'
import type { PageSection, SectionType, WebsitePage } from '../types'

const BLOCK_TYPES: Array<{ type: SectionType; label: string; desc: string }> = [
  { type: 'heading', label: 'Heading & Subheading', desc: 'Section title, eyebrow, and subheading' },
  { type: 'rich_text', label: 'Rich Text Block', desc: 'Formatted editorial paragraphs, lists, and links' },
  { type: 'image', label: 'Image / Banner Section', desc: 'Featured image with caption and optional copy' },
  { type: 'gallery', label: 'Image Gallery', desc: 'Responsive multi-image grid with captions' },
  { type: 'cta_banner', label: 'Buttons & CTA Banner', desc: 'Background band with primary & secondary CTA buttons' },
  { type: 'two_column', label: 'Two-Column Layout', desc: 'Split left & right columns with rich text or media' },
  { type: 'testimonials', label: 'Testimonials Block', desc: 'Displays published client testimonials' },
  { type: 'contact', label: 'Contact / Enquiry Section', desc: 'Embeds live shortlist/contact enquiry form' },
  { type: 'services_grid', label: 'Services Grid', desc: 'Displays published staffing services' }
]

export function PagesAndBuilderView({
  mode,
  permissions,
  onToast
}: {
  mode: 'pages' | 'builder'
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('pages.write')
  const canPublish = permissions.includes('pages.publish')
  const canDelete = permissions.includes('pages.delete')

  const [pages, setPages] = useState<WebsitePage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Selected page for editing or building
  const [selectedPageId, setSelectedPageId] = useState<number | null>(null)
  const [pageDetail, setPageDetail] = useState<WebsitePage | null>(null)
  const [sections, setSections] = useState<PageSection[]>([])
  const [saving, setSaving] = useState(false)

  // Modal state for creating/editing page metadata
  const [pageModalOpen, setPageModalOpen] = useState(false)
  const [editingPage, setEditingPage] = useState<Partial<WebsitePage> | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<WebsitePage | null>(null)

  // Media picker callback
  const [pickerCallback, setPickerCallback] = useState<((url: string, alt?: string) => void) | null>(null)

  const loadPages = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await apiRequest<{ pages: WebsitePage[] }>('/api/admin/pages')
      setPages(res.pages)
      if (mode === 'builder' && res.pages.length > 0 && !selectedPageId) {
        setSelectedPageId(res.pages[0].id)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadPages()
  }, [])

  useEffect(() => {
    if (!selectedPageId) return
    let cancelled = false
    apiRequest<{ page: WebsitePage; sections: PageSection[] }>(`/api/admin/pages/${selectedPageId}`)
      .then((res) => {
        if (!cancelled) {
          setPageDetail(res.page)
          setSections(res.sections)
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message)
      })
    return () => {
      cancelled = true
    }
  }, [selectedPageId])

  const openNewPageModal = () => {
    setEditingPage({
      title: '',
      slug: '',
      description: '',
      bannerImageUrl: '',
      status: 'draft',
      metaTitle: '',
      metaDescription: '',
      metaKeywords: '',
      canonicalUrl: '',
      ogTitle: '',
      ogDescription: '',
      ogImage: '',
      robots: 'index, follow'
    })
    setPageModalOpen(true)
  }

  const openEditPageModal = (p: WebsitePage) => {
    setEditingPage({ ...p })
    setPageModalOpen(true)
  }

  const handleSavePage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingPage) return
    setSaving(true)
    setError('')
    try {
      if (editingPage.id) {
        await apiRequest(`/api/admin/pages/${editingPage.id}`, {
          method: 'PUT',
          body: JSON.stringify(editingPage)
        })
        onToast('Page updated successfully.')
      } else {
        const created = await apiRequest<{ id: number }>('/api/admin/pages', {
          method: 'POST',
          body: JSON.stringify({
            ...editingPage,
            sections: [
              {
                sectionKey: 'hero-1',
                sectionType: 'heading',
                title: editingPage.title,
                subtitle: editingPage.description || '',
                content: { eyebrow: 'SMRIKAAM WORKFORCE', backgroundColor: '#f8fafc' },
                isVisible: true
              }
            ]
          })
        })
        setSelectedPageId(created.id)
        onToast('New page created as draft.')
      }
      setPageModalOpen(false)
      await loadPages()
      if (selectedPageId && editingPage.id === selectedPageId) {
        const refreshed = await apiRequest<{ page: WebsitePage; sections: PageSection[] }>(
          `/api/admin/pages/${selectedPageId}`
        )
        setPageDetail(refreshed.page)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handlePublishToggle = async (p: WebsitePage) => {
    const action = p.status === 'published' ? 'unpublish' : 'publish'
    try {
      await apiRequest(`/api/admin/pages/${p.id}/${action}`, { method: 'POST' })
      onToast(action === 'publish' ? `"${p.title}" is now live.` : `"${p.title}" moved to draft.`)
      await loadPages()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const handleDeletePage = async () => {
    if (!deleteTarget) return
    try {
      await apiRequest(`/api/admin/pages/${deleteTarget.id}`, { method: 'DELETE' })
      onToast(`Deleted page "${deleteTarget.title}".`)
      if (selectedPageId === deleteTarget.id) {
        setSelectedPageId(null)
        setPageDetail(null)
      }
      setDeleteTarget(null)
      await loadPages()
    } catch (err) {
      setError((err as Error).message)
      setDeleteTarget(null)
    }
  }

  // Page Builder section helpers
  const addSection = (type: SectionType) => {
    const defaults: Record<string, Record<string, unknown>> = {
      heading: { eyebrow: 'SECTION EYEBROW', heading: 'Section Heading', subheading: 'Supporting subtitle', backgroundColor: '#ffffff' },
      rich_text: { richText: '<p>Write your content here...</p>', backgroundColor: '#ffffff' },
      image: { imageUrl: '/images/staffing/hero-interview.jpg', alt: '', caption: '', backgroundColor: '#f8fafc' },
      gallery: { gallery: [{ url: '/images/staffing/permanent-placement.jpg', alt: 'Gallery image', caption: '' }], backgroundColor: '#ffffff' },
      cta_banner: { eyebrow: 'TALENT SOLUTIONS', heading: 'Ready to Scale Your Team?', text: 'Talk to our Coimbatore recruitment desk.', ctaLabel: 'REQUEST SHORTLIST', ctaHref: '/#contact', backgroundColor: '#0f1f3d', textColor: '#ffffff' },
      two_column: { leftTitle: 'Left Column', leftRichText: '<p>Left column copy...</p>', rightTitle: 'Right Column', rightRichText: '<p>Right column copy...</p>', rightImageUrl: '', backgroundColor: '#ffffff' },
      testimonials: { heading: 'Client Testimonials', subheading: 'What hiring leaders say about SMRIKAAM WORKFORCE', backgroundColor: '#f8fafc' },
      contact: { heading: 'Get in Touch', subheading: 'Send us your hiring requirements', backgroundColor: '#ffffff' },
      services_grid: { heading: 'Our Staffing Services', subheading: 'Specialized recruitment models', backgroundColor: '#f8fafc' },
      hero: { headingLine1: 'HEADING LINE 1', headingLine2: 'HEADING LINE 2', subtitle: 'Subtitle', paragraph1: '', paragraph2: '', bannerImageUrl: '/images/staffing/hero-interview.jpg', primaryCtaLabel: 'REQUEST TALENT SHORTLIST', secondaryCtaLabel: 'TALK TO OUR TEAM' },
      faq: { heading: 'Frequently Asked Questions', backgroundColor: '#ffffff' }
    }
    setSections((prev) => [
      ...prev,
      {
        sectionKey: `${type}-${Date.now()}`,
        sectionType: type,
        title: BLOCK_TYPES.find((b) => b.type === type)?.label || 'Section',
        subtitle: '',
        content: defaults[type] || {},
        sortOrder: prev.length + 1,
        isVisible: true
      }
    ])
  }

  const moveSection = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir
    if (nextIdx < 0 || nextIdx >= sections.length) return
    const copy = [...sections]
    const [moved] = copy.splice(idx, 1)
    copy.splice(nextIdx, 0, moved)
    setSections(copy.map((s, i) => ({ ...s, sortOrder: i + 1 })))
  }

  const updateSection = (idx: number, patch: Partial<PageSection>) => {
    setSections((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)))
  }

  const updateSectionContent = (idx: number, contentPatch: Record<string, unknown>) => {
    setSections((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, content: { ...s.content, ...contentPatch } } : s))
    )
  }

  const removeSection = (idx: number) => {
    setSections((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, sortOrder: i + 1 })))
  }

  const saveSections = async () => {
    if (!selectedPageId) return
    setSaving(true)
    setError('')
    try {
      const res = await apiRequest<{ sections: PageSection[] }>(`/api/admin/pages/${selectedPageId}/sections`, {
        method: 'PUT',
        body: JSON.stringify({ sections })
      })
      setSections(res.sections)
      onToast('Page sections saved & live cache refreshed.')
      await loadPages()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const getPreviewHref = (p: WebsitePage) => {
    if (p.pageType === 'system_home') return '/?preview=1'
    if (p.pageType === 'system_careers') return '/careers?preview=1'
    return `/preview/${p.slug}`
  }

  return (
    <div>
      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      {mode === 'pages' ? (
        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Website Pages</h3>
              <p className="cms-card-sub">
                Create, edit, preview, publish/unpublish, and manage SEO metadata across all website pages.
              </p>
            </div>
            {canWrite && (
              <button type="button" className="cms-btn cms-btn-primary" onClick={openNewPageModal}>
                + Create Page
              </button>
            )}
          </div>

          {loading ? (
            <p>Loading website pages...</p>
          ) : (
            <div className="cms-table-wrap">
              <table className="cms-table">
                <thead>
                  <tr>
                    <th>Title &amp; Description</th>
                    <th>URL / Slug</th>
                    <th>Type</th>
                    <th>Sections</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pages.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.title}</div>
                        <div style={{ fontSize: 12, color: '#64748b', maxWidth: 320 }}>
                          {p.description || '—'}
                        </div>
                      </td>
                      <td style={{ fontFamily: 'monospace', fontSize: 12.5 }}>
                        /{p.slug === 'home' ? '' : p.slug}
                      </td>
                      <td>
                        <span className="cms-badge cms-badge-slate">
                          {p.pageType === 'system_home'
                            ? 'Home (System)'
                            : p.pageType === 'system_careers'
                              ? 'Careers (System)'
                              : 'Custom Page'}
                        </span>
                      </td>
                      <td>{p.sectionCount ?? 0}</td>
                      <td>
                        <span className={`cms-badge ${p.status === 'published' ? 'cms-badge-green' : 'cms-badge-amber'}`}>
                          {p.status}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          <a
                            href={getPreviewHref(p)}
                            target="_blank"
                            rel="noreferrer"
                            className="cms-btn cms-btn-secondary cms-btn-sm"
                          >
                            Preview
                          </a>
                          {canWrite && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-secondary cms-btn-sm"
                              onClick={() => openEditPageModal(p)}
                            >
                              Edit
                            </button>
                          )}
                          {canPublish && (
                            <button
                              type="button"
                              className={`cms-btn cms-btn-sm ${p.status === 'published' ? 'cms-btn-secondary' : 'cms-btn-navy'}`}
                              onClick={() => handlePublishToggle(p)}
                            >
                              {p.status === 'published' ? 'Unpublish' : 'Publish'}
                            </button>
                          )}
                          {canDelete && p.pageType === 'custom' && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-danger cms-btn-sm"
                              onClick={() => setDeleteTarget(p)}
                            >
                              Delete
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
      ) : (
        /* PAGE BUILDER VIEW */
        <div>
          <div className="cms-card" style={{ marginBottom: 20 }}>
            <div className="cms-toolbar-row" style={{ marginBottom: 0 }}>
              <div className="cms-filter-group">
                <label style={{ fontSize: 13, fontWeight: 700 }}>Target Page:</label>
                <select
                  className="cms-select"
                  style={{ width: 280 }}
                  value={selectedPageId ?? ''}
                  onChange={(e) => setSelectedPageId(Number(e.target.value))}
                >
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} (/{p.slug === 'home' ? '' : p.slug}) [{p.status}]
                    </option>
                  ))}
                </select>
                {pageDetail && (
                  <a
                    href={getPreviewHref(pageDetail)}
                    target="_blank"
                    rel="noreferrer"
                    className="cms-btn cms-btn-secondary cms-btn-sm"
                  >
                    Live Preview ↗
                  </a>
                )}
              </div>

              {canWrite && selectedPageId && (
                <button type="button" className="cms-btn cms-btn-primary" disabled={saving} onClick={saveSections}>
                  {saving ? 'Saving Sections...' : 'Save Section Layout'}
                </button>
              )}
            </div>
          </div>

          <div className="cms-grid-2" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(260px, 1fr)' }}>
            {/* Sections stack */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {sections.length === 0 ? (
                <div className="cms-card">
                  <p style={{ color: '#64748b', margin: 0 }}>
                    No sections yet. Add blocks from the palette on the right.
                  </p>
                </div>
              ) : (
                sections.map((sec, idx) => (
                  <div key={`${sec.sectionKey}-${idx}`} className="cms-card">
                    <div className="cms-card-header">
                      <div>
                        <span className="cms-badge cms-badge-blue" style={{ marginRight: 8 }}>
                          #{idx + 1} · {sec.sectionType.replace('_', ' ')}
                        </span>
                        <strong style={{ fontSize: 14 }}>{sec.title || sec.sectionKey}</strong>
                      </div>

                      {canWrite && (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <input
                              type="checkbox"
                              checked={sec.isVisible}
                              onChange={(e) => updateSection(idx, { isVisible: e.target.checked })}
                            />
                            Visible
                          </label>
                          <button
                            type="button"
                            className="cms-btn cms-btn-secondary cms-btn-sm"
                            disabled={idx === 0}
                            onClick={() => moveSection(idx, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="cms-btn cms-btn-secondary cms-btn-sm"
                            disabled={idx === sections.length - 1}
                            onClick={() => moveSection(idx, 1)}
                          >
                            ↓
                          </button>
                          {pageDetail?.pageType === 'custom' && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-danger cms-btn-sm"
                              onClick={() => removeSection(idx)}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="cms-form-grid">
                      <div className="cms-field">
                        <label>Section Heading / Title</label>
                        <input
                          type="text"
                          className="cms-input"
                          disabled={!canWrite}
                          value={sec.title}
                          onChange={(e) => updateSection(idx, { title: e.target.value })}
                        />
                      </div>
                      <div className="cms-field">
                        <label>Subheading / Subtitle</label>
                        <input
                          type="text"
                          className="cms-input"
                          disabled={!canWrite}
                          value={sec.subtitle}
                          onChange={(e) => updateSection(idx, { subtitle: e.target.value })}
                        />
                      </div>

                      {/* Hero special fields for Home */}
                      {sec.sectionType === 'hero' && (
                        <>
                          <div className="cms-field">
                            <label>Heading Line 1</label>
                            <input
                              type="text"
                              className="cms-input"
                              disabled={!canWrite}
                              value={String(sec.content.headingLine1 || '')}
                              onChange={(e) => updateSectionContent(idx, { headingLine1: e.target.value })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Heading Line 2</label>
                            <input
                              type="text"
                              className="cms-input"
                              disabled={!canWrite}
                              value={String(sec.content.headingLine2 || '')}
                              onChange={(e) => updateSectionContent(idx, { headingLine2: e.target.value })}
                            />
                          </div>
                          <div className="cms-field cms-field-full">
                            <label>Lead Paragraph 1</label>
                            <textarea
                              className="cms-textarea"
                              rows={2}
                              disabled={!canWrite}
                              value={String(sec.content.paragraph1 || '')}
                              onChange={(e) => updateSectionContent(idx, { paragraph1: e.target.value })}
                            />
                          </div>
                          <div className="cms-field cms-field-full">
                            <label>Lead Paragraph 2</label>
                            <textarea
                              className="cms-textarea"
                              rows={2}
                              disabled={!canWrite}
                              value={String(sec.content.paragraph2 || '')}
                              onChange={(e) => updateSectionContent(idx, { paragraph2: e.target.value })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Primary CTA Label</label>
                            <input
                              type="text"
                              className="cms-input"
                              disabled={!canWrite}
                              value={String(sec.content.primaryCtaLabel || '')}
                              onChange={(e) => updateSectionContent(idx, { primaryCtaLabel: e.target.value })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Banner Image URL</label>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <input
                                type="text"
                                className="cms-input"
                                disabled={!canWrite}
                                value={String(sec.content.bannerImageUrl || '')}
                                onChange={(e) => updateSectionContent(idx, { bannerImageUrl: e.target.value })}
                              />
                              {canWrite && (
                                <button
                                  type="button"
                                  className="cms-btn cms-btn-secondary cms-btn-sm"
                                  onClick={() =>
                                    setPickerCallback(() => (url: string) =>
                                      updateSectionContent(idx, { bannerImageUrl: url })
                                    )
                                  }
                                >
                                  Pick
                                </button>
                              )}
                            </div>
                          </div>
                        </>
                      )}

                      {/* Rich text */}
                      {sec.sectionType === 'rich_text' && (
                        <div className="cms-field cms-field-full">
                          <label>Rich Text Content</label>
                          <RichTextEditor
                            value={String(sec.content.richText || '')}
                            onChange={(html) => updateSectionContent(idx, { richText: html })}
                          />
                        </div>
                      )}

                      {/* Single Image */}
                      {sec.sectionType === 'image' && (
                        <>
                          <div className="cms-field">
                            <label>Image URL</label>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <input
                                type="text"
                                className="cms-input"
                                disabled={!canWrite}
                                value={String(sec.content.imageUrl || '')}
                                onChange={(e) => updateSectionContent(idx, { imageUrl: e.target.value })}
                              />
                              {canWrite && (
                                <button
                                  type="button"
                                  className="cms-btn cms-btn-secondary cms-btn-sm"
                                  onClick={() =>
                                    setPickerCallback(() => (url: string, alt?: string) =>
                                      updateSectionContent(idx, { imageUrl: url, alt: alt || sec.content.alt })
                                    )
                                  }
                                >
                                  Pick
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="cms-field">
                            <label>Caption / Paragraph</label>
                            <input
                              type="text"
                              className="cms-input"
                              disabled={!canWrite}
                              value={String(sec.content.caption || sec.content.paragraph1 || '')}
                              onChange={(e) => updateSectionContent(idx, { caption: e.target.value, paragraph1: e.target.value })}
                            />
                          </div>
                        </>
                      )}

                      {/* Image Gallery */}
                      {sec.sectionType === 'gallery' && (
                        <div className="cms-field cms-field-full">
                          <label>Gallery Images</label>
                          {(
                            (sec.content.gallery as Array<{ url: string; alt?: string; caption?: string }>) || []
                          ).map((item, gIdx) => (
                            <div key={gIdx} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                              <input
                                type="text"
                                className="cms-input"
                                placeholder="Image URL"
                                value={item.url}
                                onChange={(e) => {
                                  const next = [...((sec.content.gallery as Array<{ url: string; alt?: string; caption?: string }>) || [])]
                                  next[gIdx] = { ...next[gIdx], url: e.target.value }
                                  updateSectionContent(idx, { gallery: next })
                                }}
                              />
                              <input
                                type="text"
                                className="cms-input"
                                placeholder="Caption"
                                value={item.caption || ''}
                                onChange={(e) => {
                                  const next = [...((sec.content.gallery as Array<{ url: string; alt?: string; caption?: string }>) || [])]
                                  next[gIdx] = { ...next[gIdx], caption: e.target.value }
                                  updateSectionContent(idx, { gallery: next })
                                }}
                              />
                              <button
                                type="button"
                                className="cms-btn cms-btn-secondary cms-btn-sm"
                                onClick={() =>
                                  setPickerCallback(() => (url: string, alt?: string) => {
                                    const next = [...((sec.content.gallery as Array<{ url: string; alt?: string; caption?: string }>) || [])]
                                    next[gIdx] = { ...next[gIdx], url, alt }
                                    updateSectionContent(idx, { gallery: next })
                                  })
                                }
                              >
                                Pick
                              </button>
                              <button
                                type="button"
                                className="cms-btn cms-btn-danger cms-btn-sm"
                                onClick={() => {
                                  const next = ((sec.content.gallery as Array<{ url: string }>) || []).filter((_, j) => j !== gIdx)
                                  updateSectionContent(idx, { gallery: next })
                                }}
                              >
                                ×
                              </button>
                            </div>
                          ))}
                          {canWrite && (
                            <button
                              type="button"
                              className="cms-btn cms-btn-secondary cms-btn-sm"
                              onClick={() => {
                                const cur = (sec.content.gallery as Array<{ url: string; alt?: string; caption?: string }>) || []
                                updateSectionContent(idx, { gallery: [...cur, { url: '/images/staffing/offshore-team.jpg', alt: '', caption: '' }] })
                              }}
                            >
                              + Add Gallery Image
                            </button>
                          )}
                        </div>
                      )}

                      {/* CTA Banner */}
                      {sec.sectionType === 'cta_banner' && (
                        <>
                          <div className="cms-field cms-field-full">
                            <label>Banner Copy</label>
                            <textarea
                              className="cms-textarea"
                              rows={2}
                              value={String(sec.content.text || '')}
                              onChange={(e) => updateSectionContent(idx, { text: e.target.value })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Button Label</label>
                            <input
                              type="text"
                              className="cms-input"
                              value={String(sec.content.ctaLabel || sec.content.buttonLabel || '')}
                              onChange={(e) => updateSectionContent(idx, { ctaLabel: e.target.value, buttonLabel: e.target.value })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Button Link (URL or #anchor)</label>
                            <input
                              type="text"
                              className="cms-input"
                              value={String(sec.content.ctaHref || '/#contact')}
                              onChange={(e) => updateSectionContent(idx, { ctaHref: e.target.value })}
                            />
                          </div>
                        </>
                      )}

                      {/* Two-Column */}
                      {sec.sectionType === 'two_column' && (
                        <>
                          <div className="cms-field">
                            <label>Left Column Heading</label>
                            <input
                              type="text"
                              className="cms-input"
                              value={String(sec.content.leftTitle || '')}
                              onChange={(e) => updateSectionContent(idx, { leftTitle: e.target.value })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Right Column Heading</label>
                            <input
                              type="text"
                              className="cms-input"
                              value={String(sec.content.rightTitle || '')}
                              onChange={(e) => updateSectionContent(idx, { rightTitle: e.target.value })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Left Column Rich Text</label>
                            <RichTextEditor
                              value={String(sec.content.leftRichText || '')}
                              onChange={(html) => updateSectionContent(idx, { leftRichText: html })}
                            />
                          </div>
                          <div className="cms-field">
                            <label>Right Column Rich Text</label>
                            <RichTextEditor
                              value={String(sec.content.rightRichText || '')}
                              onChange={(html) => updateSectionContent(idx, { rightRichText: html })}
                            />
                          </div>
                        </>
                      )}

                      {/* Background Color option */}
                      <div className="cms-field">
                        <label>Section Background Style</label>
                        <select
                          className="cms-select"
                          disabled={!canWrite}
                          value={String(sec.content.backgroundColor || '#ffffff')}
                          onChange={(e) => updateSectionContent(idx, { backgroundColor: e.target.value })}
                        >
                          <option value="#ffffff">Clean White (#FFFFFF)</option>
                          <option value="#f8fafc">Soft Slate (#F8FAFC)</option>
                          <option value="#0f1f3d">Enterprise Navy (#0F1F3D)</option>
                          <option value="#111111">Editorial Dark (#111111)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Right Sidebar: Block Palette */}
            <div>
              <div className="cms-card" style={{ position: 'sticky', top: 88 }}>
                <h3 className="cms-card-title">Add Page Section</h3>
                <p className="cms-card-sub" style={{ marginBottom: 14 }}>
                  Insert structured blocks onto the selected page and reorder with ↑ / ↓.
                </p>
                {pageDetail?.pageType !== 'custom' && (
                  <div className="cms-alert cms-alert-info" style={{ fontSize: 12 }}>
                    You are editing a system page ({pageDetail?.slug}). Edit headings, copy, banners, and visibility; create Custom Pages in Website Pages to compose arbitrary layouts.
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {BLOCK_TYPES.map((b) => (
                    <button
                      key={b.type}
                      type="button"
                      className="cms-btn cms-btn-secondary"
                      style={{ justifyContent: 'space-between', textAlign: 'left', padding: '10px 12px' }}
                      disabled={!canWrite || pageDetail?.pageType !== 'custom'}
                      onClick={() => addSection(b.type)}
                    >
                      <span>
                        <div style={{ fontWeight: 700, fontSize: 12.5 }}>{b.label}</div>
                        <div style={{ fontWeight: 400, fontSize: 11, color: '#64748b' }}>{b.desc}</div>
                      </span>
                      <span style={{ color: '#f97316', fontWeight: 800 }}>+</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Page Metadata Modal */}
      {pageModalOpen && editingPage && (
        <div className="cms-modal-backdrop" onClick={() => setPageModalOpen(false)}>
          <div className="cms-modal wide" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>{editingPage.id ? `Edit Page: ${editingPage.title}` : 'Create New Website Page'}</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setPageModalOpen(false)}>
                Close
              </button>
            </div>
            <form onSubmit={handleSavePage}>
              <div className="cms-modal-body">
                <div className="cms-form-grid">
                  <div className="cms-field">
                    <label>Page Title *</label>
                    <input
                      type="text"
                      className="cms-input"
                      required
                      value={editingPage.title || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, title: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>URL Slug *</label>
                    <input
                      type="text"
                      className="cms-input"
                      disabled={editingPage.pageType !== undefined && editingPage.pageType !== 'custom'}
                      placeholder="e.g. about-us"
                      value={editingPage.slug || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, slug: e.target.value })}
                    />
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Page Description</label>
                    <textarea
                      className="cms-textarea"
                      rows={2}
                      value={editingPage.description || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, description: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Banner Image URL</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        className="cms-input"
                        value={editingPage.bannerImageUrl || ''}
                        onChange={(e) => setEditingPage({ ...editingPage, bannerImageUrl: e.target.value })}
                      />
                      <button
                        type="button"
                        className="cms-btn cms-btn-secondary cms-btn-sm"
                        onClick={() =>
                          setPickerCallback(() => (url: string) =>
                            setEditingPage((prev) => (prev ? { ...prev, bannerImageUrl: url } : prev))
                          )
                        }
                      >
                        Pick
                      </button>
                    </div>
                  </div>
                  <div className="cms-field">
                    <label>Publication Status</label>
                    <select
                      className="cms-select"
                      disabled={!canPublish}
                      value={editingPage.status || 'draft'}
                      onChange={(e) => setEditingPage({ ...editingPage, status: e.target.value })}
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Published</option>
                    </select>
                  </div>

                  <div className="cms-field cms-field-full" style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12, marginTop: 4 }}>
                    <strong style={{ fontSize: 13.5, color: '#0f1f3d' }}>SEO &amp; Open Graph Metadata</strong>
                  </div>

                  <div className="cms-field">
                    <label>Meta Title</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editingPage.metaTitle || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, metaTitle: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Canonical URL</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editingPage.canonicalUrl || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, canonicalUrl: e.target.value })}
                    />
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Meta Description</label>
                    <textarea
                      className="cms-textarea"
                      rows={2}
                      value={editingPage.metaDescription || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, metaDescription: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Keywords</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editingPage.metaKeywords || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, metaKeywords: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Robots Directive</label>
                    <select
                      className="cms-select"
                      value={editingPage.robots || 'index, follow'}
                      onChange={(e) => setEditingPage({ ...editingPage, robots: e.target.value })}
                    >
                      <option value="index, follow">index, follow</option>
                      <option value="noindex, follow">noindex, follow</option>
                      <option value="noindex, nofollow">noindex, nofollow</option>
                    </select>
                  </div>
                  <div className="cms-field">
                    <label>Open Graph Title</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editingPage.ogTitle || ''}
                      onChange={(e) => setEditingPage({ ...editingPage, ogTitle: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Open Graph Image</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        className="cms-input"
                        value={editingPage.ogImage || ''}
                        onChange={(e) => setEditingPage({ ...editingPage, ogImage: e.target.value })}
                      />
                      <button
                        type="button"
                        className="cms-btn cms-btn-secondary cms-btn-sm"
                        onClick={() =>
                          setPickerCallback(() => (url: string) =>
                            setEditingPage((prev) => (prev ? { ...prev, ogImage: url } : prev))
                          )
                        }
                      >
                        Pick
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setPageModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Page'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="cms-modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="cms-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>Confirm Page Deletion</h3>
            </div>
            <div className="cms-modal-body">
              <p style={{ margin: 0 }}>
                Are you sure you want to permanently delete <strong>{deleteTarget.title}</strong> (/{deleteTarget.slug}) and all of its sections?
              </p>
            </div>
            <div className="cms-modal-foot">
              <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="cms-btn cms-btn-danger" onClick={handleDeletePage}>
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      <MediaPickerModal
        open={Boolean(pickerCallback)}
        onClose={() => setPickerCallback(null)}
        onSelect={(url, alt) => pickerCallback?.(url, alt)}
        canUpload={permissions.includes('media.write')}
      />
    </div>
  )
}
