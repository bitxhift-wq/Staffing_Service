import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import type { DashboardData } from '../types'

export function DashboardView({
  onNavigate
}: {
  onNavigate: (module: string) => void
}) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    apiRequest<DashboardData>('/api/admin/dashboard')
      .then((res) => {
        if (!cancelled) setData(res)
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
  }, [])

  if (loading) {
    return (
      <div className="cms-card">
        <div className="cms-loading-block">
          <div className="cms-skeleton" style={{ width: '38%', height: 18 }} />
          <div className="cms-skeleton" style={{ width: '100%', height: 64 }} />
          <div className="cms-skeleton" style={{ width: '100%', height: 140 }} />
        </div>
      </div>
    )
  }
  if (error || !data) {
    return <div className="cms-alert cms-alert-error">{error || 'Unable to load dashboard.'}</div>
  }

  const { kpis, publishingStats, recentActivities, recentlyUpdatedPages } = data
  const maxBar = Math.max(
    1,
    ...publishingStats.contentBreakdown.map((c) => c.published + c.draft + c.scheduled)
  )
  const totalEnq = Math.max(1, publishingStats.enquiryBreakdown.reduce((s, e) => s + e.count, 0))

  return (
    <div>
      {/* 8 Enterprise KPI Cards */}
      <div className="cms-kpi-grid">
        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Website Pages</span>
            <span className="cms-kpi-dot navy" />
          </div>
          <div className="cms-kpi-value">{kpis.totalPages}</div>
          <div className="cms-kpi-foot">System + custom managed pages</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Published Pages</span>
            <span className="cms-kpi-dot green" />
          </div>
          <div className="cms-kpi-value">{kpis.publishedPages}</div>
          <div className="cms-kpi-foot">Live on public website</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Draft Pages</span>
            <span className="cms-kpi-dot amber" />
          </div>
          <div className="cms-kpi-value">{kpis.draftPages}</div>
          <div className="cms-kpi-foot">Unpublished work-in-progress</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Blog Posts</span>
            <span className="cms-kpi-dot" />
          </div>
          <div className="cms-kpi-value">{kpis.totalBlogPosts}</div>
          <div className="cms-kpi-foot">{kpis.publishedBlogPosts} published articles</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Services</span>
            <span className="cms-kpi-dot navy" />
          </div>
          <div className="cms-kpi-value">{kpis.totalServices}</div>
          <div className="cms-kpi-foot">{kpis.publishedServices} active on site</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Enquiries</span>
            <span className="cms-kpi-dot" />
          </div>
          <div className="cms-kpi-value">{kpis.totalEnquiries}</div>
          <div className="cms-kpi-foot">Client shortlist &amp; contact leads</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Pending Enquiries</span>
            <span className="cms-kpi-dot amber" />
          </div>
          <div className="cms-kpi-value">{kpis.pendingEnquiries}</div>
          <div className="cms-kpi-foot">New or In Progress</div>
        </div>

        <div className="cms-kpi-card">
          <div className="cms-kpi-top">
            <span className="cms-kpi-label">Total Administrators</span>
            <span className="cms-kpi-dot green" />
          </div>
          <div className="cms-kpi-value">{kpis.totalAdmins}</div>
          <div className="cms-kpi-foot">{kpis.activeAdmins} active accounts</div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="cms-grid-2">
        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Website Publishing Statistics</h3>
              <p className="cms-card-sub">Published vs Draft vs Scheduled across CMS content</p>
            </div>
            <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => onNavigate('pages')}>
              Manage Pages
            </button>
          </div>

          <svg viewBox="0 0 480 200" style={{ width: '100%', height: 200 }} role="img" aria-label="Publishing statistics chart">
            <line x1="40" y1="20" x2="40" y2="160" stroke="#e2e8f0" strokeWidth="1" />
            <line x1="40" y1="160" x2="460" y2="160" stroke="#cbd5e1" strokeWidth="1" />
            {publishingStats.contentBreakdown.map((item, idx) => {
              const xBase = 75 + idx * 135
              const pubH = Math.round((item.published / maxBar) * 120)
              const draftH = Math.round((item.draft / maxBar) * 120)
              const schedH = Math.round((item.scheduled / maxBar) * 120)
              return (
                <g key={item.label}>
                  <rect x={xBase} y={160 - pubH} width="26" height={pubH} rx="0" fill="#000000" />
                  <text x={xBase + 13} y={154 - pubH} textAnchor="middle" fontSize="11" fontWeight="700" fill="#000000">
                    {item.published}
                  </text>
                  <rect x={xBase + 32} y={160 - draftH} width="26" height={draftH} rx="0" fill="#777777" />
                  <text x={xBase + 45} y={154 - draftH} textAnchor="middle" fontSize="11" fontWeight="700" fill="#555555">
                    {item.draft}
                  </text>
                  {item.scheduled > 0 && (
                    <rect x={xBase + 64} y={160 - schedH} width="20" height={schedH} rx="0" fill="#333333" />
                  )}
                  <text x={xBase + 30} y="182" textAnchor="middle" fontSize="12" fontWeight="600" fill="#111111">
                    {item.label}
                  </text>
                </g>
              )
            })}
          </svg>

          <div style={{ display: 'flex', gap: 18, fontSize: 12, color: '#555555', marginTop: 6 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, background: '#000000', display: 'inline-block' }} />
              Published
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, background: '#777777', display: 'inline-block' }} />
              Draft
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, background: '#333333', display: 'inline-block' }} />
              Scheduled
            </span>
          </div>
        </div>

        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Enquiry Pipeline Breakdown</h3>
              <p className="cms-card-sub">Current distribution across workflow statuses</p>
            </div>
            <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => onNavigate('enquiries')}>
              View Enquiries
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 8 }}>
            {publishingStats.enquiryBreakdown.map((item) => {
              const pct = Math.round((item.count / totalEnq) * 100)
              return (
                <div key={item.status}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, color: '#1e293b' }}>{item.status}</span>
                    <span style={{ color: '#64748b' }}>{item.count} ({kpis.totalEnquiries ? pct : 0}%)</span>
                  </div>
                  <div style={{ height: 6, background: '#f4f4f4', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${kpis.totalEnquiries ? pct : 0}%`,
                        height: '100%',
                        background:
                          item.status === 'New'
                            ? '#000000'
                            : item.status === 'In Progress'
                              ? '#2a2a2a'
                              : item.status === 'Completed'
                                ? '#1e4d2b'
                                : '#777777'
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Bottom Tables Row */}
      <div className="cms-grid-2">
        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Recently Updated Pages</h3>
              <p className="cms-card-sub">Latest edits across system and custom pages</p>
            </div>
            <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => onNavigate('page-builder')}>
              Open Page Builder
            </button>
          </div>
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th>Page</th>
                  <th>Status</th>
                  <th>Updated By</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {recentlyUpdatedPages.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.title}</div>
                      <div style={{ fontSize: 11.5, color: '#64748b' }}>/{p.slug === 'home' ? '' : p.slug}</div>
                    </td>
                    <td>
                      <span className={`cms-badge ${p.status === 'published' ? 'cms-badge-green' : 'cms-badge-amber'}`}>
                        {p.status}
                      </span>
                    </td>
                    <td>{p.updatedByName}</td>
                    <td style={{ fontSize: 12, color: '#64748b' }}>{p.updatedAt.slice(0, 16).replace('T', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="cms-card">
          <div className="cms-card-header">
            <div>
              <h3 className="cms-card-title">Recent Admin Activities</h3>
              <p className="cms-card-sub">Real-time security and publishing audit stream</p>
            </div>
            <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => onNavigate('audit-logs')}>
              Full Audit Log
            </button>
          </div>
          {recentActivities.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No activity logged yet.</p>
          ) : (
            <div className="cms-table-wrap">
              <table className="cms-table">
                <thead>
                  <tr>
                    <th>Administrator</th>
                    <th>Action</th>
                    <th>Resource</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {recentActivities.map((act) => (
                    <tr key={act.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{act.actorName}</div>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>{act.actorEmail}</div>
                      </td>
                      <td>
                        <span className="cms-badge cms-badge-blue">{act.action}</span>
                      </td>
                      <td style={{ fontSize: 12.5 }}>{act.resourceType} {act.resourceId ? `#${act.resourceId}` : ''}</td>
                      <td style={{ fontSize: 12, color: '#64748b' }}>{act.createdAt.slice(0, 16).replace('T', ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
