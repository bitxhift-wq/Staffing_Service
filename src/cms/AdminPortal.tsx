import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import './admin.css'
import { apiRequest, setCsrfToken } from './api'
import { getApiBaseUrl } from './apiUrl'
import { DashboardView } from './modules/DashboardView'
import { PagesAndBuilderView } from './modules/PagesAndBuilderView'
import { HeaderFooterView } from './modules/HeaderFooterView'
import { ServicesView } from './modules/ServicesView'
import { BlogView } from './modules/BlogView'
import { MediaLibraryView } from './modules/MediaLibraryView'
import { TestimonialsView } from './modules/TestimonialsView'
import { EnquiriesView } from './modules/EnquiriesView'
import { NavigationView, SeoView } from './modules/NavigationAndSeoView'
import { AuditLogsView, RolesView, UsersView } from './modules/AccessControlView'
import { ProfileView, SettingsView } from './modules/SettingsAndProfileView'
import { CandidateApplicationsView, JobsManagementView } from './modules/RecruitmentView'
import type { AdminUser, DashboardData } from './types'

interface NavDef {
  id: string
  label: string
  group: string
  subtitle: string
  requiredPerm?: string
}

const SIDEBAR_ITEMS: NavDef[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    group: 'Overview',
    subtitle: 'Executive snapshot across website content, recruitment mandates, and enquiries.',
    requiredPerm: 'dashboard.view'
  },
  {
    id: 'jobs',
    label: 'Job Management',
    group: 'Career & Recruitment',
    subtitle: 'Create, publish, and govern active staffing requisitions across SMRIKAAM Careers.',
    requiredPerm: 'jobs.read'
  },
  {
    id: 'applications',
    label: 'Candidate Applications',
    group: 'Career & Recruitment',
    subtitle: 'Screen applicants, manage pipeline stages, assign recruiters, and download resumes.',
    requiredPerm: 'applications.read'
  },
  {
    id: 'pages',
    label: 'Website Management',
    group: 'Website & Content',
    subtitle: 'Manage system and custom website pages, publication states, and metadata.',
    requiredPerm: 'pages.read'
  },
  {
    id: 'page-builder',
    label: 'Page Builder',
    group: 'Website & Content',
    subtitle: 'Compose and reorder structured content sections for public pages.',
    requiredPerm: 'pages.read'
  },
  {
    id: 'services',
    label: 'Services',
    group: 'Website & Content',
    subtitle: 'Configure staffing models, executive search offerings, and practice areas.',
    requiredPerm: 'services.read'
  },
  {
    id: 'blog',
    label: 'Blog Management',
    group: 'Website & Content',
    subtitle: 'Author, schedule, and publish workforce insights and news articles.',
    requiredPerm: 'blog.read'
  },
  {
    id: 'media',
    label: 'Media Library',
    group: 'Website & Content',
    subtitle: 'Centralized brand imagery, photography, and reusable digital assets.',
    requiredPerm: 'media.read'
  },
  {
    id: 'testimonials',
    label: 'Testimonials',
    group: 'Website & Content',
    subtitle: 'Curate verified client endorsements displayed on the public website.',
    requiredPerm: 'testimonials.read'
  },
  {
    id: 'header-footer',
    label: 'Header & Footer',
    group: 'Website & Content',
    subtitle: 'Control global brand header links, footer columns, and contact details.',
    requiredPerm: 'header_footer.read'
  },
  {
    id: 'enquiries',
    label: 'Contact Enquiries',
    group: 'Operations & Growth',
    subtitle: 'Track client hiring enquiries, shortlist requests, and CRM sync status.',
    requiredPerm: 'enquiries.read'
  },
  {
    id: 'seo',
    label: 'SEO Management',
    group: 'Operations & Growth',
    subtitle: 'Manage global meta defaults, Open Graph assets, and sitemap directives.',
    requiredPerm: 'seo.read'
  },
  {
    id: 'navigation',
    label: 'Navigation Menus',
    group: 'Operations & Growth',
    subtitle: 'Configure public header navigation order, labels, and visibility.',
    requiredPerm: 'navigation.read'
  },
  {
    id: 'users',
    label: 'User Management',
    group: 'Administration',
    subtitle: 'Provision administrator accounts, assign roles, and monitor access.',
    requiredPerm: 'users.read'
  },
  {
    id: 'roles',
    label: 'Roles & Permissions',
    group: 'Administration',
    subtitle: 'Server-enforced RBAC permission matrix across CMS and recruitment APIs.',
    requiredPerm: 'roles.read'
  },
  {
    id: 'audit-logs',
    label: 'Activity Logs',
    group: 'Administration',
    subtitle: 'Immutable audit trail of content updates, job changes, and security events.',
    requiredPerm: 'audit.read'
  },
  {
    id: 'settings',
    label: 'Settings',
    group: 'Administration',
    subtitle: 'Global workspace configuration, localization, and integration controls.',
    requiredPerm: 'settings.read'
  },
  {
    id: 'profile',
    label: 'Profile',
    group: 'Account',
    subtitle: 'Update your administrator profile details and password.'
  }
]

const SIDEBAR_STORAGE_KEY = 'sw_admin_sidebar_collapsed'

export function AdminPortal() {
  const location = useLocation()
  const navigate = useNavigate()

  const [checkingAuth, setCheckingAuth] = useState(true)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [setupTokenRequired, setSetupTokenRequired] = useState(false)
  const [user, setUser] = useState<AdminUser | null>(null)

  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [setupName, setSetupName] = useState('')
  const [setupEmail, setSetupEmail] = useState('')
  const [setupPassword, setSetupPassword] = useState('')
  const [setupToken, setSetupToken] = useState('')
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)

  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })

  const [searchQuery, setSearchQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [openMenu, setOpenMenu] = useState<'none' | 'quick' | 'notif' | 'profile'>('none')
  const [notifications, setNotifications] = useState<DashboardData['recentActivities']>([])
  const [pendingJobsCreate, setPendingJobsCreate] = useState(false)
  const [toast, setToast] = useState('')

  const headerMenusRef = useRef<HTMLDivElement | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => {
      setToast((cur) => (cur === msg ? '' : cur))
    }, 3400)
  }

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (headerMenusRef.current && !headerMenusRef.current.contains(e.target as Node)) {
        setOpenMenu('none')
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const refreshMe = async () => {
    try {
      const me = await apiRequest<{ user: AdminUser; csrfToken: string }>('/api/admin/auth/me')
      setCsrfToken(me.csrfToken)
      setUser(me.user)
      setNeedsSetup(false)
    } catch {
      setUser(null)
      setCsrfToken('')
      try {
        const status = await apiRequest<{ needsSetup: boolean; setupTokenRequired: boolean }>(
          '/api/admin/auth/setup-status'
        )
        setNeedsSetup(status.needsSetup)
        setSetupTokenRequired(status.setupTokenRequired)
        setAuthError('')
      } catch {
        const isDev = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV)
        const base = getApiBaseUrl()
        setAuthError(
          isDev
            ? 'Cannot reach the CMS backend API (port 4000). Start it with "npm run dev:server" and refresh this page.'
            : base
              ? `Cannot reach the CMS backend API at ${base}. Verify that the backend service is running and reachable over HTTPS.`
              : 'The CMS backend API is not configured or reachable in this environment. Set VITE_API_BASE_URL to your deployed HTTPS API origin (for example, https://api.smrikaamworkforce.com) and redeploy.'
        )
      }
    } finally {
      setCheckingAuth(false)
    }
  }

  useEffect(() => {
    document.title = 'Admin Workspace | SMRIKAAM WORKFORCE'
    void refreshMe()
  }, [])

  // Fetch recent activity for notification bell when authenticated
  useEffect(() => {
    if (!user) return
    let cancelled = false
    apiRequest<DashboardData>('/api/admin/dashboard')
      .then((res) => {
        if (!cancelled) setNotifications((res.recentActivities || []).slice(0, 6))
      })
      .catch(() => {
        // non-blocking
      })
    return () => {
      cancelled = true
    }
  }, [user])

  const subPath = location.pathname.replace(/^\/admin\/?/, '').replace(/\/+$/, '') || 'dashboard'
  const activeModule = SIDEBAR_ITEMS.some((i) => i.id === subPath) ? subPath : 'dashboard'

  const navigateModule = (id: string) => {
    setMobileNavOpen(false)
    setOpenMenu('none')
    setSearchQuery('')
    setSearchFocused(false)
    navigate(id === 'dashboard' ? '/admin' : `/admin/${id}`)
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthLoading(true)
    setAuthError('')
    try {
      const res = await apiRequest<{ user: AdminUser; csrfToken: string }>('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword })
      })
      setCsrfToken(res.csrfToken)
      setUser(res.user)
      setLoginPassword('')
      navigateModule('dashboard')
    } catch (err) {
      setAuthError((err as Error).message)
    } finally {
      setAuthLoading(false)
    }
  }

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthLoading(true)
    setAuthError('')
    try {
      const res = await apiRequest<{ user: AdminUser; csrfToken: string }>('/api/admin/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          fullName: setupName,
          email: setupEmail,
          password: setupPassword,
          setupToken
        })
      })
      setCsrfToken(res.csrfToken)
      setUser(res.user)
      setNeedsSetup(false)
      setSetupPassword('')
      navigateModule('dashboard')
      showToast('Super Admin account created and signed in.')
    } catch (err) {
      setAuthError((err as Error).message)
    } finally {
      setAuthLoading(false)
    }
  }

  const handleLogout = async () => {
    try {
      await apiRequest('/api/admin/auth/logout', { method: 'POST' })
    } catch {
      // ignore
    }
    setCsrfToken('')
    setUser(null)
    setOpenMenu('none')
    navigate('/admin')
  }

  const hasPerm = (perm?: string) =>
    !perm || Boolean(user && (user.roleSlug === 'super_admin' || user.permissions.includes(perm)))

  const visibleNav = useMemo(
    () => SIDEBAR_ITEMS.filter((item) => hasPerm(item.requiredPerm)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user]
  )

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return visibleNav.slice(0, 7)
    return visibleNav.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    )
  }, [searchQuery, visibleNav])

  if (checkingAuth) {
    return (
      <div className="cms-auth-wrap">
        <div className="cms-auth-card">
          <div className="cms-auth-banner" style={{ textAlign: 'center', padding: '32px 24px' }}>
            <img
              src="/assets/smrikaam-workforce-combined-logo.png"
              alt="SMRIKAAM WORKFORCE"
              className="cms-auth-logo"
              style={{ margin: '0 auto 14px' }}
            />
            <div className="cms-auth-badge" style={{ justifyContent: 'center' }}>
              Initializing Enterprise Workspace
            </div>
          </div>
          <div className="cms-auth-body">
            <div className="cms-loading-block">
              <div className="cms-skeleton" style={{ width: '100%', height: 14 }} />
              <div className="cms-skeleton" style={{ width: '72%', height: 14 }} />
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="cms-auth-wrap">
        <div className="cms-auth-card">
          <div className="cms-auth-banner">
            <img
              src="/assets/smrikaam-workforce-combined-logo.png"
              alt="SMRIKAAM WORKFORCE"
              className="cms-auth-logo"
            />
            <div className="cms-auth-badge">Enterprise Workspace</div>
            <h1>{needsSetup ? 'Initial Super Admin Setup' : 'Administrator Sign In'}</h1>
            <p>
              {needsSetup
                ? 'Configure the primary Super Administrator account to unlock the SMRIKAAM workspace.'
                : 'Sign in with your authorized SMRIKAAM WORKFORCE credentials.'}
            </p>
          </div>
          <div className="cms-auth-body">
            {authError && <div className="cms-alert cms-alert-error">{authError}</div>}

            {needsSetup ? (
              <form onSubmit={handleSetup} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="cms-field">
                  <label>Full Name *</label>
                  <input
                    type="text"
                    className="cms-input"
                    required
                    placeholder="e.g. Anand Sundaram"
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                  />
                </div>
                <div className="cms-field">
                  <label>Official Email *</label>
                  <input
                    type="email"
                    className="cms-input"
                    required
                    placeholder="admin@smrikaam.com"
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                  />
                </div>
                <div className="cms-field">
                  <label>Strong Password *</label>
                  <input
                    type="password"
                    className="cms-input"
                    required
                    autoComplete="new-password"
                    placeholder="Min 10 chars, upper, lower, digit, symbol"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                  />
                </div>
                {setupTokenRequired && (
                  <div className="cms-field">
                    <label>Setup Token *</label>
                    <input
                      type="password"
                      className="cms-input"
                      required
                      value={setupToken}
                      onChange={(e) => setSetupToken(e.target.value)}
                    />
                  </div>
                )}
                <button type="submit" className="cms-btn cms-btn-primary" disabled={authLoading} style={{ marginTop: 6, padding: '12px 18px' }}>
                  {authLoading ? 'Creating Super Admin...' : 'Complete Setup & Launch Workspace'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="cms-field">
                  <label>Administrator Email</label>
                  <input
                    type="email"
                    className="cms-input"
                    required
                    autoComplete="username"
                    placeholder="admin@smrikaam.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                  />
                </div>
                <div className="cms-field">
                  <label>Password</label>
                  <input
                    type="password"
                    className="cms-input"
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={authLoading} style={{ marginTop: 6, padding: '12px 18px' }}>
                  {authLoading ? 'Signing In...' : 'Sign In to Workspace →'}
                </button>
                <a
                  href="/"
                  style={{
                    textAlign: 'center',
                    fontFamily: 'var(--sw-font-mono)',
                    fontSize: 11,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'var(--sw-ink-muted)',
                    marginTop: 8
                  }}
                >
                  ← Return to Public Website
                </a>
              </form>
            )}
          </div>
        </div>
      </div>
    )
  }

  const groups = Array.from(new Set(visibleNav.map((i) => i.group)))
  const activeDef = SIDEBAR_ITEMS.find((i) => i.id === activeModule) || SIDEBAR_ITEMS[0]

  const renderModule = () => {
    if (activeDef?.requiredPerm && !hasPerm(activeDef.requiredPerm)) {
      return (
        <div className="cms-alert cms-alert-error">
          You do not have permission to access {activeDef.label}.
        </div>
      )
    }

    switch (activeModule) {
      case 'dashboard':
        return <DashboardView onNavigate={navigateModule} />
      case 'jobs':
        return (
          <JobsManagementView
            permissions={user.permissions}
            onToast={showToast}
            onNavigate={navigateModule}
            autoOpenCreate={pendingJobsCreate}
            onConsumedCreate={() => setPendingJobsCreate(false)}
          />
        )
      case 'applications':
        return <CandidateApplicationsView permissions={user.permissions} onToast={showToast} />
      case 'pages':
        return <PagesAndBuilderView mode="pages" permissions={user.permissions} onToast={showToast} />
      case 'page-builder':
        return <PagesAndBuilderView mode="builder" permissions={user.permissions} onToast={showToast} />
      case 'header-footer':
        return <HeaderFooterView permissions={user.permissions} onToast={showToast} />
      case 'services':
        return <ServicesView permissions={user.permissions} onToast={showToast} />
      case 'blog':
        return <BlogView permissions={user.permissions} currentUserName={user.fullName} onToast={showToast} />
      case 'media':
        return <MediaLibraryView permissions={user.permissions} onToast={showToast} />
      case 'testimonials':
        return <TestimonialsView permissions={user.permissions} onToast={showToast} />
      case 'enquiries':
        return <EnquiriesView permissions={user.permissions} onToast={showToast} />
      case 'seo':
        return <SeoView permissions={user.permissions} onToast={showToast} />
      case 'navigation':
        return <NavigationView permissions={user.permissions} onToast={showToast} />
      case 'users':
        return <UsersView currentUserId={user.id} permissions={user.permissions} onToast={showToast} />
      case 'roles':
        return <RolesView permissions={user.permissions} onToast={showToast} />
      case 'audit-logs':
        return <AuditLogsView />
      case 'settings':
        return <SettingsView permissions={user.permissions} onToast={showToast} />
      case 'profile':
        return <ProfileView user={user} onProfileUpdated={refreshMe} onToast={showToast} />
      default:
        return <DashboardView onNavigate={navigateModule} />
    }
  }

  return (
    <div className="cms-shell">
      {/* Mobile Backdrop */}
      {mobileNavOpen && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 35 }}
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Official Monochrome Black Sidebar */}
      <aside
        className={`cms-sidebar ${sidebarCollapsed ? 'collapsed' : ''} ${mobileNavOpen ? 'open' : ''}`}
        aria-label="SMRIKAAM Workspace Navigation"
      >
        <div className="cms-sidebar-brand">
          <button
            type="button"
            className="cms-brand-lockup"
            onClick={() => navigateModule('dashboard')}
            title="SMRIKAAM WORKFORCE Admin Workspace"
          >
            {sidebarCollapsed ? (
              <img src="/assets/smrikaam-symbol.png" alt="SMRIKAAM" className="cms-sidebar-symbol" />
            ) : (
              <img
                src="/assets/smrikaam-workforce-combined-logo.png"
                alt="SMRIKAAM WORKFORCE"
                className="cms-sidebar-logo"
              />
            )}
          </button>

          {!sidebarCollapsed && (
            <button
              type="button"
              className="cms-collapse-btn"
              onClick={toggleSidebarCollapsed}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <SidebarIcon id="collapse" />
            </button>
          )}
        </div>

        <nav className="cms-sidebar-nav">
          {sidebarCollapsed && (
            <button
              type="button"
              className="cms-nav-item"
              onClick={toggleSidebarCollapsed}
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <span className="cms-nav-icon" aria-hidden="true">
                <SidebarIcon id="expand" />
              </span>
            </button>
          )}

          {groups.map((grp) => (
            <div key={grp} className="cms-nav-group">
              <div className="cms-nav-group-label">{grp}</div>
              {visibleNav
                .filter((i) => i.group === grp)
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`cms-nav-item ${activeModule === item.id ? 'active' : ''}`}
                    onClick={() => navigateModule(item.id)}
                    title={sidebarCollapsed ? item.label : undefined}
                  >
                    <span className="cms-nav-icon" aria-hidden="true">
                      <SidebarIcon id={item.id} />
                    </span>
                    <span className="cms-nav-label">{item.label}</span>
                  </button>
                ))}
            </div>
          ))}
        </nav>

        <div className="cms-sidebar-footer">
          <div className="cms-sidebar-workspace-meta">SMRIKAAM · Enterprise CMS</div>
          <button
            type="button"
            className="cms-nav-item danger"
            onClick={handleLogout}
            title={sidebarCollapsed ? 'Sign Out' : undefined}
          >
            <span className="cms-nav-icon" aria-hidden="true">
              <SidebarIcon id="logout" />
            </span>
            <span className="cms-nav-label">Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="cms-main">
        <header className="cms-topbar">
          <div className="cms-topbar-left">
            <button
              type="button"
              className="cms-mobile-toggle"
              aria-label="Open sidebar"
              onClick={() => setMobileNavOpen((o) => !o)}
            >
              <SidebarIcon id="menu" />
            </button>
            <span className="cms-workspace-label">SMRIKAAM WORKSPACE</span>
            <span className="cms-workspace-divider" aria-hidden="true" />

            {/* Global Search */}
            <div className="cms-topbar-search">
              <span className="cms-topbar-search-icon" aria-hidden="true">
                <SidebarIcon id="search" />
              </span>
              <input
                type="search"
                className="cms-topbar-search-input"
                placeholder="Jump to module..."
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Global workspace search"
              />
              {searchFocused && (
                <div className="cms-search-dropdown">
                  {searchResults.length === 0 ? (
                    <div style={{ padding: '12px 14px', fontSize: 12, color: 'var(--sw-ink-muted)' }}>
                      No matching workspace modules.
                    </div>
                  ) : (
                    searchResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="cms-search-item"
                        onMouseDown={() => navigateModule(item.id)}
                      >
                        <span style={{ fontWeight: 500 }}>{item.label}</span>
                        <span className="cms-search-item-group">{item.group}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="cms-topbar-right" ref={headerMenusRef}>
            {/* Quick Actions */}
            <div className="cms-menu-anchor">
              <button
                type="button"
                className="cms-btn cms-btn-primary cms-btn-sm"
                onClick={() => setOpenMenu((m) => (m === 'quick' ? 'none' : 'quick'))}
              >
                + Quick Action
              </button>
              {openMenu === 'quick' && (
                <div className="cms-dropdown-panel">
                  <div className="cms-dropdown-head">Quick Create &amp; Jump</div>
                  {hasPerm('jobs.write') && (
                    <button
                      type="button"
                      className="cms-dropdown-item"
                      onClick={() => {
                        setPendingJobsCreate(true)
                        navigateModule('jobs')
                      }}
                    >
                      <span>Create Job Requisition</span>
                      <span className="cms-mono">→</span>
                    </button>
                  )}
                  {hasPerm('blog.read') && (
                    <button type="button" className="cms-dropdown-item" onClick={() => navigateModule('blog')}>
                      <span>Manage Blog Posts</span>
                      <span className="cms-mono">→</span>
                    </button>
                  )}
                  {hasPerm('pages.read') && (
                    <button type="button" className="cms-dropdown-item" onClick={() => navigateModule('pages')}>
                      <span>Manage Website Pages</span>
                      <span className="cms-mono">→</span>
                    </button>
                  )}
                  {hasPerm('enquiries.read') && (
                    <button type="button" className="cms-dropdown-item" onClick={() => navigateModule('enquiries')}>
                      <span>Review Enquiries</span>
                      <span className="cms-mono">→</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="cms-menu-anchor">
              <button
                type="button"
                className="cms-icon-btn"
                aria-label="Recent activity notifications"
                onClick={() => setOpenMenu((m) => (m === 'notif' ? 'none' : 'notif'))}
              >
                <SidebarIcon id="bell" />
                {notifications.length > 0 && <span className="cms-notif-dot" />}
              </button>
              {openMenu === 'notif' && (
                <div className="cms-dropdown-panel wide">
                  <div className="cms-dropdown-head">
                    <span>Recent Activity</span>
                    {hasPerm('audit.read') && (
                      <button
                        type="button"
                        className="cms-breadcrumb-btn"
                        onClick={() => navigateModule('audit-logs')}
                      >
                        View All
                      </button>
                    )}
                  </div>
                  {notifications.length === 0 ? (
                    <div style={{ padding: '18px 14px', fontSize: 12, color: 'var(--sw-ink-muted)' }}>
                      No recent workspace events.
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} className="cms-dropdown-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, cursor: 'default' }}>
                        <span style={{ fontSize: 12, fontWeight: 600 }}>{n.action}</span>
                        <span style={{ fontSize: 11, color: 'var(--sw-ink-muted)' }}>
                          {n.actorName} · {n.resourceType} · {n.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* View Public Website */}
            <a href="/" target="_blank" rel="noreferrer" className="cms-btn cms-btn-secondary cms-btn-sm">
              View Public Site ↗
            </a>

            {/* Administrator Profile Menu */}
            <div className="cms-menu-anchor">
              <button
                type="button"
                className="cms-user-pill"
                onClick={() => setOpenMenu((m) => (m === 'profile' ? 'none' : 'profile'))}
              >
                <div className="cms-user-avatar">
                  {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user.fullName.slice(0, 2).toUpperCase()}
                </div>
                <div className="cms-user-meta">
                  <span className="cms-user-name">{user.fullName}</span>
                  <span className="cms-user-role">{user.roleName}</span>
                </div>
              </button>
              {openMenu === 'profile' && (
                <div className="cms-dropdown-panel">
                  <div className="cms-dropdown-head">{user.email}</div>
                  <button type="button" className="cms-dropdown-item" onClick={() => navigateModule('profile')}>
                    <span>Profile &amp; Password</span>
                  </button>
                  {hasPerm('settings.read') && (
                    <button type="button" className="cms-dropdown-item" onClick={() => navigateModule('settings')}>
                      <span>Workspace Settings</span>
                    </button>
                  )}
                  <button type="button" className="cms-dropdown-item danger" onClick={handleLogout}>
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="cms-content">
          {/* Contextual Page Header & Breadcrumbs */}
          <div className="cms-page-header">
            <div>
              <div className="cms-breadcrumbs" aria-label="Breadcrumb">
                <button type="button" className="cms-breadcrumb-btn" onClick={() => navigateModule('dashboard')}>
                  Workspace
                </button>
                <span>/</span>
                <span>{activeDef.group}</span>
                <span>/</span>
                <span className="cms-breadcrumb-current">{activeDef.label}</span>
              </div>
              <h1 className="cms-page-title">{activeDef.label}</h1>
              <p className="cms-page-subtitle">{activeDef.subtitle}</p>
            </div>
          </div>

          {renderModule()}
        </main>
      </div>

      {toast && <div className="cms-toast">{toast}</div>}
    </div>
  )
}

function SidebarIcon({ id }: { id: string }) {
  const props = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75 }
  switch (id) {
    case 'dashboard':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="14" y="14" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
        </svg>
      )
    case 'jobs':
      return (
        <svg {...props}>
          <rect x="2" y="7" width="20" height="14" />
          <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
          <line x1="2" y1="13" x2="22" y2="13" />
        </svg>
      )
    case 'applications':
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="8.5" cy="7" r="4" />
          <polyline points="17 11 19 13 23 9" />
        </svg>
      )
    case 'pages':
    case 'page-builder':
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
        </svg>
      )
    case 'header-footer':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="18" height="18" />
          <line x1="3" y1="8" x2="21" y2="8" />
          <line x1="3" y1="16" x2="21" y2="16" />
        </svg>
      )
    case 'services':
      return (
        <svg {...props}>
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </svg>
      )
    case 'blog':
      return (
        <svg {...props}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
        </svg>
      )
    case 'media':
      return (
        <svg {...props}>
          <rect x="3" y="3" width="18" height="18" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      )
    case 'testimonials':
      return (
        <svg {...props}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      )
    case 'enquiries':
      return (
        <svg {...props}>
          <path d="M4 4h16v16H4z" />
          <polyline points="22,6 12,13 2,6" />
        </svg>
      )
    case 'seo':
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      )
    case 'navigation':
      return (
        <svg {...props}>
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="15" y2="18" />
        </svg>
      )
    case 'users':
    case 'roles':
      return (
        <svg {...props}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        </svg>
      )
    case 'audit-logs':
      return (
        <svg {...props}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      )
    case 'profile':
      return (
        <svg {...props}>
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      )
    case 'logout':
      return (
        <svg {...props}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      )
    case 'search':
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      )
    case 'bell':
      return (
        <svg {...props}>
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      )
    case 'collapse':
      return (
        <svg {...props}>
          <polyline points="15 18 9 12 15 6" />
        </svg>
      )
    case 'expand':
      return (
        <svg {...props}>
          <polyline points="9 18 15 12 9 6" />
        </svg>
      )
    case 'menu':
      return (
        <svg {...props}>
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      )
    default:
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="3" />
        </svg>
      )
  }
}
