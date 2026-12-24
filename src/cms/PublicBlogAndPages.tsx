import React, { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { usePublicCms } from './PublicContext'
import { apiUrl } from './apiUrl'
import type { BlogCategory, BlogPost, PageSection, WebsitePage } from './types'

export function BlogIndexPage() {
  const [posts, setPosts] = useState<BlogPost[]>([])
  const [categories, setCategories] = useState<BlogCategory[]>([])
  const [categoryFilter, setCategoryFilter] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    document.title = 'Insights & Workforce News | SMRIKAAM WORKFORCE'
    let cancelled = false
    setLoading(true)
    const qs = new URLSearchParams()
    if (categoryFilter) qs.set('category', categoryFilter)
    if (query.trim()) qs.set('q', query.trim())
    fetch(apiUrl(`/api/public/blog?${qs.toString()}`))
      .then((r) => (r.ok ? r.json() : { posts: [], categories: [] }))
      .then((res) => {
        if (!cancelled) {
          setPosts(res.posts || [])
          setCategories(res.categories || [])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [categoryFilter, query])

  return (
    <div style={{ padding: '120px 24px 80px', maxWidth: 1200, margin: '0 auto' }}>
      <div className="talento-eyebrow">
        <span className="talento-eyebrow-line" aria-hidden="true" />
        <span>SMRIKAAM WORKFORCE INSIGHTS</span>
      </div>
      <h1 className="talento-tech-title" style={{ marginBottom: 12 }}>
        BLOG &amp; HIRING NEWS
      </h1>
      <p className="talento-tech-sub" style={{ marginBottom: 28 }}>
        Research, hiring playbooks, and talent market perspectives from our recruitment specialists.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 32 }}>
        <input
          type="search"
          placeholder="Search articles..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{
            padding: '10px 14px',
            border: '1px solid #d9d9d9',
            borderRadius: 6,
            minWidth: 260,
            fontSize: 14
          }}
        />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          style={{ padding: '10px 14px', border: '1px solid #d9d9d9', borderRadius: 6, fontSize: 14 }}
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <p>Loading articles...</p>
      ) : posts.length === 0 ? (
        <div style={{ padding: 36, background: '#f9f9f9', border: '1px solid #e5e5e5', borderRadius: 8 }}>
          <h3 style={{ marginTop: 0 }}>No published articles yet</h3>
          <p style={{ color: '#555555', marginBottom: 0 }}>
            Check back soon for new staffing insights and talent market updates from SMRIKAAM WORKFORCE.
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 24 }}>
          {posts.map((post) => (
            <article
              key={post.id}
              style={{
                border: '1px solid #e5e5e5',
                borderRadius: 8,
                overflow: 'hidden',
                background: '#ffffff',
                display: 'flex',
                flexDirection: 'column'
              }}
            >
              {post.featuredImageUrl && (
                <img
                  src={post.featuredImageUrl}
                  alt={post.title}
                  style={{ width: '100%', height: 200, objectFit: 'cover' }}
                />
              )}
              <div style={{ padding: 20, flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#f97316', textTransform: 'uppercase', marginBottom: 6 }}>
                  {post.categoryName || 'Insights'} · {(post.publishedAt || post.createdAt).slice(0, 10)}
                </div>
                <h2 style={{ fontSize: 20, margin: '0 0 10px', lineHeight: 1.3 }}>
                  <Link to={`/blog/${post.slug}`} style={{ color: '#111111', textDecoration: 'none' }}>
                    {post.title}
                  </Link>
                </h2>
                <p style={{ fontSize: 14, color: '#555555', flex: 1 }}>{post.excerpt}</p>
                <Link
                  to={`/blog/${post.slug}`}
                  style={{ marginTop: 12, fontWeight: 700, fontSize: 13, color: '#111111', textDecoration: 'none' }}
                >
                  READ ARTICLE →
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export function BlogArticlePage() {
  const { slug } = useParams<{ slug: string }>()
  const location = useLocation()
  const isPreview = new URLSearchParams(location.search).get('preview') === '1'
  const [post, setPost] = useState<BlogPost | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    setLoading(true)
    fetch(apiUrl(`/api/public/blog/${encodeURIComponent(slug)}${isPreview ? '?preview=1' : ''}`), {
      credentials: 'include'
    })
      .then(async (r) => {
        if (!r.ok) throw new Error('Article not found.')
        return r.json()
      })
      .then((res) => {
        if (!cancelled) {
          setPost(res.post)
          if (res.post?.metaTitle || res.post?.title) {
            document.title = `${res.post.metaTitle || res.post.title} | SMRIKAAM WORKFORCE`
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, isPreview])

  if (loading) {
    return <div style={{ padding: '140px 24px', maxWidth: 840, margin: '0 auto' }}>Loading article...</div>
  }
  if (error || !post) {
    return (
      <div style={{ padding: '140px 24px', maxWidth: 840, margin: '0 auto' }}>
        <h1>Article Not Found</h1>
        <p>{error || 'This article may have been unpublished or moved.'}</p>
        <Link to="/blog" className="talento-btn talento-btn-primary">
          BACK TO INSIGHTS
        </Link>
      </div>
    )
  }

  return (
    <article style={{ padding: '120px 24px 80px', maxWidth: 860, margin: '0 auto' }}>
      {isPreview && post.status !== 'published' && (
        <div style={{ padding: '10px 14px', background: '#fff7ed', border: '1px solid #f97316', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          <strong>Preview Mode:</strong> This article is currently in <em>{post.status}</em> status.
        </div>
      )}
      <div style={{ fontSize: 12, fontWeight: 700, color: '#f97316', textTransform: 'uppercase', marginBottom: 8 }}>
        {post.categoryName || 'Insights'} · {(post.publishedAt || post.createdAt).slice(0, 10)}
      </div>
      <h1 style={{ fontSize: 'clamp(28px, 4vw, 44px)', lineHeight: 1.15, margin: '0 0 14px' }}>{post.title}</h1>
      <div style={{ fontSize: 13.5, color: '#555555', marginBottom: 24 }}>
        By <strong>{post.authorName}</strong> {post.authorRole ? `— ${post.authorRole}` : ''}
      </div>
      {post.featuredImageUrl && (
        <img
          src={post.featuredImageUrl}
          alt={post.title}
          style={{ width: '100%', maxHeight: 440, objectFit: 'cover', borderRadius: 8, marginBottom: 28 }}
        />
      )}
      <div
        style={{ fontSize: 16, lineHeight: 1.8, color: '#1a1a1a' }}
        dangerouslySetInnerHTML={{ __html: post.contentHtml }}
      />
      {post.tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 32 }}>
          {post.tags.map((tag) => (
            <span
              key={tag}
              style={{
                padding: '4px 10px',
                background: '#f4f4f4',
                border: '1px solid #d9d9d9',
                borderRadius: 4,
                fontSize: 12
              }}
            >
              #{tag}
            </span>
          ))}
        </div>
      )}
      <div style={{ marginTop: 36, paddingTop: 24, borderTop: '1px solid #e5e5e5' }}>
        <Link to="/blog" className="talento-btn talento-btn-secondary">
          ← ALL ARTICLES
        </Link>
      </div>
    </article>
  )
}

const LEGACY_HOME_SLUGS = new Set([
  '',
  'it-staffing-services-in-coimbatore',
  'staffing-models',
  'models',
  'permanent-placement',
  'executive-search',
  'practice-areas',
  'key-job-functions',
  'job-functions',
  'offshore-teams',
  'payroll',
  'payroll-compliance',
  'locations',
  'where-we-work',
  'faq',
  'contact',
  'request-shortlist'
])

export function CustomCmsPage({
  forcedSlug,
  previewMode = false,
  onOpenShortlist,
  fallback
}: {
  forcedSlug?: string
  previewMode?: boolean
  onOpenShortlist?: () => void
  fallback?: React.ReactNode
}) {
  const params = useParams<{ slug: string }>()
  const location = useLocation()
  const { data: bootstrap } = usePublicCms()

  const slug = (forcedSlug || params.slug || location.pathname.replace(/^\/+|\/+$/g, '')).toLowerCase()
  const isPreview = previewMode || new URLSearchParams(location.search).get('preview') === '1'
  const isLegacyHome = !isPreview && LEGACY_HOME_SLUGS.has(slug)

  const [page, setPage] = useState<WebsitePage | null>(null)
  const [sections, setSections] = useState<PageSection[]>([])
  const [notFound, setNotFound] = useState(isLegacyHome)
  const [loading, setLoading] = useState(!isLegacyHome)

  useEffect(() => {
    if (isLegacyHome || !slug) {
      setNotFound(true)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    fetch(apiUrl(`/api/public/pages/${encodeURIComponent(slug)}${isPreview ? '?preview=1' : ''}`), {
      credentials: 'include'
    })
      .then((r) => (r.ok ? r.json() : { notFound: true }))
      .then((res) => {
        if (cancelled) return
        if (res.notFound || !res.page) {
          setNotFound(true)
        } else {
          setPage(res.page)
          setSections(res.sections || [])
          document.title = res.page.metaTitle || `${res.page.title} | SMRIKAAM WORKFORCE`
        }
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, isPreview, isLegacyHome])

  if (isLegacyHome && fallback) {
    return <>{fallback}</>
  }

  if (loading) {
    return <div style={{ padding: '140px 24px', maxWidth: 1120, margin: '0 auto' }}>Loading page...</div>
  }
  if (notFound || !page) {
    return fallback ? <>{fallback}</> : (
      <div style={{ padding: '140px 24px', maxWidth: 840, margin: '0 auto' }}>
        <h1>Page Not Found</h1>
        <p>The requested page does not exist or is not published yet.</p>
        <Link to="/" className="talento-btn talento-btn-primary">
          RETURN HOME
        </Link>
      </div>
    )
  }

  return (
    <div style={{ paddingTop: 82 }}>
      {isPreview && page.status !== 'published' && (
        <div style={{ padding: '10px 24px', background: '#fff7ed', borderBottom: '1px solid #f97316', textAlign: 'center', fontSize: 13 }}>
          <strong>Draft Preview:</strong> Viewing unpublished page <em>{page.title}</em>.
        </div>
      )}

      {page.bannerImageUrl && (
        <div style={{ position: 'relative', maxHeight: 360, overflow: 'hidden', background: '#111111' }}>
          <img
            src={page.bannerImageUrl}
            alt={page.title}
            style={{ width: '100%', height: 340, objectFit: 'cover', opacity: 0.78 }}
          />
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', padding: '0 40px', maxWidth: 1200, margin: '0 auto' }}>
            <div style={{ color: '#ffffff' }}>
              <h1 style={{ fontSize: 'clamp(28px, 4vw, 48px)', margin: 0 }}>{page.title}</h1>
              {page.description && <p style={{ fontSize: 16, maxWidth: 640, marginTop: 10 }}>{page.description}</p>}
            </div>
          </div>
        </div>
      )}

      {sections.map((sec, idx) => {
        const bg = String(sec.content.backgroundColor || '#ffffff')
        const isDark = bg === '#0f1f3d' || bg === '#111111'
        const fg = isDark ? '#ffffff' : '#111111'

        return (
          <section key={`${sec.sectionKey}-${idx}`} style={{ background: bg, color: fg, padding: '64px 24px' }}>
            <div style={{ maxWidth: 1160, margin: '0 auto' }}>
              {sec.sectionType === 'heading' && (
                <div>
                  {Boolean(sec.content.eyebrow) && (
                    <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.1em', color: '#f97316', marginBottom: 8 }}>
                      {String(sec.content.eyebrow)}
                    </div>
                  )}
                  <h2 style={{ fontSize: 'clamp(24px, 3vw, 38px)', margin: '0 0 10px' }}>{sec.title}</h2>
                  {sec.subtitle && <p style={{ fontSize: 16, opacity: 0.85, maxWidth: 720 }}>{sec.subtitle}</p>}
                </div>
              )}

              {sec.sectionType === 'rich_text' && (
                <div>
                  {sec.title && <h2 style={{ marginTop: 0 }}>{sec.title}</h2>}
                  <div
                    style={{ fontSize: 15.5, lineHeight: 1.75 }}
                    dangerouslySetInnerHTML={{ __html: String(sec.content.richText || '') }}
                  />
                </div>
              )}

              {sec.sectionType === 'image' && (
                <div style={{ textAlign: 'center' }}>
                  {sec.title && <h2 style={{ marginTop: 0 }}>{sec.title}</h2>}
                  {Boolean(sec.content.imageUrl) && (
                    <img
                      src={String(sec.content.imageUrl)}
                      alt={String(sec.content.alt || sec.title)}
                      style={{ maxWidth: '100%', maxHeight: 480, borderRadius: 8 }}
                    />
                  )}
                  {Boolean(sec.content.caption) && (
                    <p style={{ marginTop: 12, fontSize: 14, opacity: 0.8 }}>{String(sec.content.caption)}</p>
                  )}
                </div>
              )}

              {sec.sectionType === 'gallery' && (
                <div>
                  {sec.title && <h2 style={{ marginTop: 0, marginBottom: 20 }}>{sec.title}</h2>}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
                    {((sec.content.gallery as Array<{ url: string; alt?: string; caption?: string }>) || []).map((g, gi) => (
                      <figure key={gi} style={{ margin: 0 }}>
                        <img
                          src={g.url}
                          alt={g.alt || ''}
                          style={{ width: '100%', height: 210, objectFit: 'cover', borderRadius: 8 }}
                        />
                        {g.caption && <figcaption style={{ fontSize: 13, marginTop: 6, opacity: 0.8 }}>{g.caption}</figcaption>}
                      </figure>
                    ))}
                  </div>
                </div>
              )}

              {sec.sectionType === 'two_column' && (
                <div>
                  {sec.title && <h2 style={{ marginTop: 0, marginBottom: 24 }}>{sec.title}</h2>}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 32 }}>
                    <div>
                      {Boolean(sec.content.leftTitle) && <h3>{String(sec.content.leftTitle)}</h3>}
                      <div dangerouslySetInnerHTML={{ __html: String(sec.content.leftRichText || '') }} />
                    </div>
                    <div>
                      {Boolean(sec.content.rightTitle) && <h3>{String(sec.content.rightTitle)}</h3>}
                      <div dangerouslySetInnerHTML={{ __html: String(sec.content.rightRichText || '') }} />
                    </div>
                  </div>
                </div>
              )}

              {sec.sectionType === 'cta_banner' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
                  <div>
                    <h2 style={{ margin: '0 0 8px' }}>{sec.title}</h2>
                    {Boolean(sec.content.text) && <p style={{ margin: 0, opacity: 0.85 }}>{String(sec.content.text)}</p>}
                  </div>
                  <a
                    href={String(sec.content.ctaHref || '/#contact')}
                    className="talento-btn talento-btn-primary"
                    onClick={(e) => {
                      if (String(sec.content.ctaHref || '') === '#shortlist' && onOpenShortlist) {
                        e.preventDefault()
                        onOpenShortlist()
                      }
                    }}
                  >
                    {String(sec.content.ctaLabel || sec.content.buttonLabel || 'GET IN TOUCH')} ↗
                  </a>
                </div>
              )}

              {sec.sectionType === 'services_grid' && (
                <div>
                  {sec.title && <h2 style={{ marginTop: 0, marginBottom: 24 }}>{sec.title}</h2>}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 20 }}>
                    {(bootstrap?.services || []).map((svc) => (
                      <div key={svc.id} style={{ border: '1px solid #e5e5e5', borderRadius: 8, padding: 20, background: '#ffffff', color: '#111111' }}>
                        <h3 style={{ marginTop: 0, fontSize: 18 }}>{svc.title}</h3>
                        <p style={{ fontSize: 14, color: '#555555' }}>{svc.shortDescription}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {sec.sectionType === 'testimonials' && (
                <div>
                  {sec.title && <h2 style={{ marginTop: 0, marginBottom: 24 }}>{sec.title}</h2>}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 20 }}>
                    {(bootstrap?.testimonials || []).map((t) => (
                      <blockquote key={t.id} style={{ margin: 0, padding: 20, border: '1px solid #e5e5e5', borderRadius: 8, background: '#ffffff', color: '#111111' }}>
                        <p style={{ fontStyle: 'italic', marginTop: 0 }}>“{t.quote}”</p>
                        <footer style={{ fontSize: 13, fontWeight: 700 }}>
                          {t.clientName} {t.companyName ? `· ${t.companyName}` : ''}
                        </footer>
                      </blockquote>
                    ))}
                  </div>
                </div>
              )}

              {sec.sectionType === 'contact' && (
                <div style={{ textAlign: 'center' }}>
                  <h2 style={{ marginTop: 0 }}>{sec.title || 'Ready to Hire Specialized Talent?'}</h2>
                  <p>{sec.subtitle || 'Share your hiring requirements with our team.'}</p>
                  {onOpenShortlist ? (
                    <button type="button" className="talento-btn talento-btn-primary" onClick={onOpenShortlist}>
                      REQUEST TALENT SHORTLIST ↗
                    </button>
                  ) : (
                    <a href="/#contact" className="talento-btn talento-btn-primary">
                      CONTACT OUR TEAM ↗
                    </a>
                  )}
                </div>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
