import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { MediaPickerModal } from '../components/MediaPickerModal'
import { RichTextEditor } from '../components/RichTextEditor'
import type { BlogCategory, BlogPost } from '../types'

export function BlogView({
  permissions,
  currentUserName,
  onToast
}: {
  permissions: string[]
  currentUserName: string
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('blog.write')
  const canPublish = permissions.includes('blog.publish')

  const [posts, setPosts] = useState<BlogPost[]>([])
  const [categories, setCategories] = useState<BlogCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<(Partial<BlogPost> & { tagsText?: string }) | null>(null)
  const [saving, setSaving] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)

  const loadData = async () => {
    setLoading(true)
    setError('')
    try {
      const [pRes, cRes] = await Promise.all([
        apiRequest<{ posts: BlogPost[] }>('/api/admin/blog/posts'),
        apiRequest<{ categories: BlogCategory[] }>('/api/admin/blog/categories')
      ])
      setPosts(pRes.posts)
      setCategories(cRes.categories)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [])

  const openEditor = (post?: BlogPost) => {
    if (post) {
      setEditing({
        ...post,
        tagsText: post.tags.join(', '),
        scheduledAt: post.scheduledAt ? post.scheduledAt.slice(0, 16) : ''
      })
    } else {
      setEditing({
        title: '',
        slug: '',
        excerpt: '',
        contentHtml: '<p></p>',
        featuredImageUrl: '',
        categoryId: categories[0]?.id ?? null,
        tagsText: '',
        authorName: currentUserName,
        authorRole: 'Talent Insights Desk',
        status: 'draft',
        scheduledAt: '',
        metaTitle: '',
        metaDescription: '',
        metaKeywords: '',
        canonicalUrl: '',
        ogTitle: '',
        ogDescription: '',
        ogImage: '',
        robots: 'index, follow'
      })
    }
  }

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing) return
    setSaving(true)
    setError('')
    try {
      const tags = (editing.tagsText || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)

      const payload = {
        ...editing,
        tags,
        scheduledAt: editing.status === 'scheduled' && editing.scheduledAt ? new Date(editing.scheduledAt).toISOString() : null
      }

      if (editing.id) {
        await apiRequest(`/api/admin/blog/posts/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        })
        onToast('Article updated.')
      } else {
        await apiRequest('/api/admin/blog/posts', {
          method: 'POST',
          body: JSON.stringify(payload)
        })
        onToast('Article created.')
      }
      setEditing(null)
      await loadData()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleDeletePost = async (post: BlogPost) => {
    if (!window.confirm(`Delete article "${post.title}"?`)) return
    try {
      await apiRequest(`/api/admin/blog/posts/${post.id}`, { method: 'DELETE' })
      onToast('Article deleted.')
      await loadData()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCategoryName.trim()) return
    try {
      await apiRequest('/api/admin/blog/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCategoryName.trim() })
      })
      setNewCategoryName('')
      onToast('Category added.')
      await loadData()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div>
      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-grid-2" style={{ gridTemplateColumns: 'minmax(0, 2.2fr) minmax(250px, 1fr)' }}>
        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Blog &amp; News Articles</h3>
              <p className="cms-card-sub">Create, edit, schedule, and publish thought-leadership articles.</p>
            </div>
            {canWrite && (
              <button type="button" className="cms-btn cms-btn-primary" onClick={() => openEditor()}>
                + New Article
              </button>
            )}
          </div>

          {loading ? (
            <p>Loading articles...</p>
          ) : posts.length === 0 ? (
            <div className="cms-alert cms-alert-info">
              No articles published or drafted yet. Click <strong>+ New Article</strong> to write your first post.
            </div>
          ) : (
            <div className="cms-table-wrap">
              <table className="cms-table">
                <thead>
                  <tr>
                    <th>Article</th>
                    <th>Category</th>
                    <th>Author</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {posts.map((post) => (
                    <tr key={post.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{post.title}</div>
                        <div style={{ fontSize: 12, color: '#64748b' }}>/blog/{post.slug}</div>
                      </td>
                      <td>{post.categoryName || 'Uncategorized'}</td>
                      <td>{post.authorName}</td>
                      <td>
                        <span
                          className={`cms-badge ${
                            post.status === 'published'
                              ? 'cms-badge-green'
                              : post.status === 'scheduled'
                                ? 'cms-badge-blue'
                                : 'cms-badge-amber'
                          }`}
                        >
                          {post.status}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <a
                            href={`/blog/${post.slug}${post.status !== 'published' ? '?preview=1' : ''}`}
                            target="_blank"
                            rel="noreferrer"
                            className="cms-btn cms-btn-secondary cms-btn-sm"
                          >
                            {post.status === 'published' ? 'View' : 'Preview'}
                          </a>
                          {canWrite && (
                            <>
                              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => openEditor(post)}>
                                Edit
                              </button>
                              <button type="button" className="cms-btn cms-btn-danger cms-btn-sm" onClick={() => handleDeletePost(post)}>
                                Delete
                              </button>
                            </>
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

        {/* Categories Sidebar */}
        <div className="cms-card" style={{ alignSelf: 'start' }}>
          <h3 className="cms-card-title">Blog Categories</h3>
          <p className="cms-card-sub" style={{ marginBottom: 14 }}>Organize articles by topic</p>
          {canWrite && (
            <form onSubmit={handleAddCategory} style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
              <input
                type="text"
                className="cms-input"
                placeholder="New category..."
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
              />
              <button type="submit" className="cms-btn cms-btn-navy cms-btn-sm">
                Add
              </button>
            </form>
          )}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {categories.map((cat) => (
              <li
                key={cat.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  background: '#f8fafc',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  fontSize: 13
                }}
              >
                <span style={{ fontWeight: 600 }}>{cat.name}</span>
                <span style={{ fontSize: 11.5, color: '#64748b' }}>/{cat.slug}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Article Editor Modal */}
      {editing && (
        <div className="cms-modal-backdrop" onClick={() => setEditing(null)}>
          <div className="cms-modal wide" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>{editing.id ? `Edit Article: ${editing.title}` : 'Create Blog Article'}</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setEditing(null)}>
                Close
              </button>
            </div>
            <form onSubmit={handleSavePost}>
              <div className="cms-modal-body">
                <div className="cms-form-grid">
                  <div className="cms-field">
                    <label>Article Title *</label>
                    <input
                      type="text"
                      className="cms-input"
                      required
                      value={editing.title || ''}
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>URL Slug</label>
                    <input
                      type="text"
                      className="cms-input"
                      placeholder="auto-generated-from-title"
                      value={editing.slug || ''}
                      onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Category</label>
                    <select
                      className="cms-select"
                      value={editing.categoryId ?? ''}
                      onChange={(e) => setEditing({ ...editing, categoryId: e.target.value ? Number(e.target.value) : null })}
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cms-field">
                    <label>Tags (comma-separated)</label>
                    <input
                      type="text"
                      className="cms-input"
                      placeholder="AI Hiring, Coimbatore, Tech Staffing"
                      value={editing.tagsText || ''}
                      onChange={(e) => setEditing({ ...editing, tagsText: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Author Name</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editing.authorName || ''}
                      onChange={(e) => setEditing({ ...editing, authorName: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Author Role / Title</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editing.authorRole || ''}
                      onChange={(e) => setEditing({ ...editing, authorRole: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Featured Image</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        className="cms-input"
                        value={editing.featuredImageUrl || ''}
                        onChange={(e) => setEditing({ ...editing, featuredImageUrl: e.target.value })}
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
                      disabled={!canPublish}
                      value={editing.status || 'draft'}
                      onChange={(e) => setEditing({ ...editing, status: e.target.value })}
                    >
                      <option value="draft">Draft</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="published">Published</option>
                    </select>
                  </div>
                  {editing.status === 'scheduled' && (
                    <div className="cms-field cms-field-full">
                      <label>Scheduled Publish Date &amp; Time</label>
                      <input
                        type="datetime-local"
                        className="cms-input"
                        required
                        value={editing.scheduledAt || ''}
                        onChange={(e) => setEditing({ ...editing, scheduledAt: e.target.value })}
                      />
                    </div>
                  )}
                  <div className="cms-field cms-field-full">
                    <label>Excerpt / Summary</label>
                    <textarea
                      className="cms-textarea"
                      rows={2}
                      value={editing.excerpt || ''}
                      onChange={(e) => setEditing({ ...editing, excerpt: e.target.value })}
                    />
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Article Content</label>
                    <RichTextEditor
                      value={editing.contentHtml || ''}
                      onChange={(html) => setEditing({ ...editing, contentHtml: html })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>SEO Meta Title</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editing.metaTitle || ''}
                      onChange={(e) => setEditing({ ...editing, metaTitle: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>SEO Meta Description</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editing.metaDescription || ''}
                      onChange={(e) => setEditing({ ...editing, metaDescription: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MediaPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(url) => setEditing((prev) => (prev ? { ...prev, featuredImageUrl: url, ogImage: prev.ogImage || url } : prev))}
        canUpload={permissions.includes('media.write')}
      />
    </div>
  )
}
