import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import type { AdminPermission, AdminRole, AdminUser, AuditLog } from '../types'

export function UsersView({
  currentUserId,
  permissions,
  onToast
}: {
  currentUserId: number | string
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('users.write')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [roles, setRoles] = useState<AdminRole[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [createOpen, setCreateOpen] = useState(false)
  const [newUser, setNewUser] = useState({
    fullName: '',
    email: '',
    password: '',
    roleId: '' as number | string,
    jobTitle: '',
    isActive: true
  })
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null)
  const [resetPasswordVal, setResetPasswordVal] = useState('')
  const [saving, setSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [uRes, rRes] = await Promise.all([
        apiRequest<{ users: AdminUser[] }>('/api/admin/users'),
        apiRequest<{ roles: AdminRole[] }>('/api/admin/roles')
      ])
      setUsers(uRes.users)
      setRoles(rRes.roles)
      if (!newUser.roleId && rRes.roles.length > 0) {
        const contentRole = rRes.roles.find((r) => r.slug === 'content_admin') || rRes.roles[0]
        setNewUser((prev) => ({ ...prev, roleId: contentRole.id }))
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await apiRequest('/api/admin/users', { method: 'POST', body: JSON.stringify(newUser) })
      onToast(`Administrator "${newUser.fullName}" created.`)
      setCreateOpen(false)
      setNewUser((p) => ({ ...p, fullName: '', email: '', password: '', jobTitle: '' }))
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingUser) return
    setSaving(true)
    setError('')
    try {
      await apiRequest(`/api/admin/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: editingUser.fullName,
          email: editingUser.email,
          jobTitle: editingUser.jobTitle,
          roleId: editingUser.roleId,
          isActive: editingUser.isActive
        })
      })
      onToast(`Updated administrator "${editingUser.fullName}".`)
      setEditingUser(null)
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!resetTarget) return
    setSaving(true)
    setError('')
    try {
      await apiRequest(`/api/admin/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPasswordVal })
      })
      onToast(`Password reset & sessions revoked for ${resetTarget.email}.`)
      setResetTarget(null)
      setResetPasswordVal('')
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleRevokeSessions = async (u: AdminUser) => {
    try {
      const res = await apiRequest<{ revokedCount: number }>(`/api/admin/users/${u.id}/revoke-sessions`, {
        method: 'POST'
      })
      onToast(`Revoked ${res.revokedCount} active session(s) for ${u.email}.`)
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const handleToggleActive = async (u: AdminUser) => {
    try {
      await apiRequest(`/api/admin/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !u.isActive })
      })
      onToast(`${u.fullName} ${u.isActive ? 'deactivated' : 'activated'}.`)
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">User Management</h3>
          <p className="cms-card-sub">
            Manage administrator accounts, roles, account activation, password resets, and session revocation. Passwords are never displayed.
          </p>
        </div>
        {canWrite && (
          <button type="button" className="cms-btn cms-btn-primary" onClick={() => setCreateOpen(true)}>
            + Add Administrator
          </button>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      {loading ? (
        <p>Loading administrators...</p>
      ) : (
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr>
                <th>Administrator</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last Login</th>
                <th>Active Sessions</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>
                      {u.fullName} {u.id === currentUserId && <span className="cms-badge cms-badge-blue">You</span>}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>
                      {u.email} {u.jobTitle ? `· ${u.jobTitle}` : ''}
                    </div>
                  </td>
                  <td>
                    <span className="cms-badge cms-badge-slate">{u.roleName}</span>
                  </td>
                  <td>
                    <span className={`cms-badge ${u.isActive ? 'cms-badge-green' : 'cms-badge-red'}`}>
                      {u.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td style={{ fontSize: 12, color: '#64748b' }}>
                    {u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}
                  </td>
                  <td>{u.activeSessions ?? 0}</td>
                  <td>
                    {canWrite && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setEditingUser({ ...u })}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="cms-btn cms-btn-secondary cms-btn-sm"
                          onClick={() => {
                            setResetTarget(u)
                            setResetPasswordVal('')
                          }}
                        >
                          Reset Password
                        </button>
                        <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => handleRevokeSessions(u)}>
                          Revoke Sessions
                        </button>
                        <button
                          type="button"
                          className={`cms-btn cms-btn-sm ${u.isActive ? 'cms-btn-danger' : 'cms-btn-navy'}`}
                          onClick={() => handleToggleActive(u)}
                        >
                          {u.isActive ? 'Deactivate' : 'Activate'}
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

      {/* Create Admin Modal */}
      {createOpen && (
        <div className="cms-modal-backdrop" onClick={() => setCreateOpen(false)}>
          <div className="cms-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>Add Administrator</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setCreateOpen(false)}>
                Close
              </button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="cms-modal-body">
                <div className="cms-form-grid">
                  <div className="cms-field">
                    <label>Full Name *</label>
                    <input
                      type="text"
                      className="cms-input"
                      required
                      value={newUser.fullName}
                      onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Email Address *</label>
                    <input
                      type="email"
                      className="cms-input"
                      required
                      value={newUser.email}
                      onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Role *</label>
                    <select
                      className="cms-select"
                      value={newUser.roleId}
                      onChange={(e) => setNewUser({ ...newUser, roleId: Number(e.target.value) })}
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cms-field">
                    <label>Job Title</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={newUser.jobTitle}
                      onChange={(e) => setNewUser({ ...newUser, jobTitle: e.target.value })}
                    />
                  </div>
                  <div className="cms-field cms-field-full">
                    <label>Temporary Password * (min 10 chars, upper, lower, digit, symbol)</label>
                    <input
                      type="password"
                      className="cms-input"
                      required
                      autoComplete="new-password"
                      value={newUser.password}
                      onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setCreateOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  {saving ? 'Creating...' : 'Create Administrator'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Admin Modal */}
      {editingUser && (
        <div className="cms-modal-backdrop" onClick={() => setEditingUser(null)}>
          <div className="cms-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>Edit Administrator: {editingUser.fullName}</h3>
              <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setEditingUser(null)}>
                Close
              </button>
            </div>
            <form onSubmit={handleUpdate}>
              <div className="cms-modal-body">
                <div className="cms-form-grid">
                  <div className="cms-field">
                    <label>Full Name *</label>
                    <input
                      type="text"
                      className="cms-input"
                      required
                      value={editingUser.fullName}
                      onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Email *</label>
                    <input
                      type="email"
                      className="cms-input"
                      required
                      value={editingUser.email}
                      onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                    />
                  </div>
                  <div className="cms-field">
                    <label>Assigned Role</label>
                    <select
                      className="cms-select"
                      value={editingUser.roleId}
                      onChange={(e) => setEditingUser({ ...editingUser, roleId: Number(e.target.value) })}
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="cms-field">
                    <label>Job Title</label>
                    <input
                      type="text"
                      className="cms-input"
                      value={editingUser.jobTitle}
                      onChange={(e) => setEditingUser({ ...editingUser, jobTitle: e.target.value })}
                    />
                  </div>
                </div>
              </div>
              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setEditingUser(null)}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="cms-modal-backdrop" onClick={() => setResetTarget(null)}>
          <div className="cms-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="cms-modal-head">
              <h3>Reset Password: {resetTarget.fullName}</h3>
            </div>
            <form onSubmit={handleResetPassword}>
              <div className="cms-modal-body">
                <p style={{ fontSize: 13, color: '#475569', marginTop: 0 }}>
                  Setting a new password will immediately revoke all active sessions for <strong>{resetTarget.email}</strong>.
                </p>
                <div className="cms-field">
                  <label>New Password * (min 10 chars, upper, lower, digit, symbol)</label>
                  <input
                    type="password"
                    className="cms-input"
                    required
                    autoComplete="new-password"
                    value={resetPasswordVal}
                    onChange={(e) => setResetPasswordVal(e.target.value)}
                  />
                </div>
              </div>
              <div className="cms-modal-foot">
                <button type="button" className="cms-btn cms-btn-secondary" onClick={() => setResetTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
                  Reset Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export function RolesView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('roles.write')
  const [roles, setRoles] = useState<AdminRole[]>([])
  const [allPerms, setAllPerms] = useState<AdminPermission[]>([])
  const [selectedRole, setSelectedRole] = useState<AdminRole | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = async () => {
    setError('')
    try {
      const res = await apiRequest<{ roles: AdminRole[]; permissions: AdminPermission[] }>('/api/admin/roles')
      setRoles(res.roles)
      setAllPerms(res.permissions)
      if (!selectedRole && res.roles.length > 0) {
        setSelectedRole(res.roles[0])
      } else if (selectedRole) {
        const refreshed = res.roles.find((r) => r.id === selectedRole.id)
        if (refreshed) setSelectedRole(refreshed)
      }
    } catch (err) {
      setError((err as Error).message)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const togglePerm = (code: string) => {
    if (!selectedRole || selectedRole.slug === 'super_admin' || !canWrite) return
    const exists = selectedRole.permissions.includes(code)
    const next = exists ? selectedRole.permissions.filter((c) => c !== code) : [...selectedRole.permissions, code]
    setSelectedRole({ ...selectedRole, permissions: next })
  }

  const savePermissions = async () => {
    if (!selectedRole) return
    setSaving(true)
    setError('')
    try {
      await apiRequest(`/api/admin/roles/${selectedRole.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: selectedRole.permissions })
      })
      onToast(`Updated permissions for ${selectedRole.name}.`)
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const grouped = allPerms.reduce<Record<string, AdminPermission[]>>((acc, p) => {
    acc[p.category] = acc[p.category] || []
    acc[p.category].push(p)
    return acc
  }, {})

  return (
    <div>
      {error && <div className="cms-alert cms-alert-error">{error}</div>}
      <div className="cms-grid-2" style={{ gridTemplateColumns: 'minmax(260px, 1fr) minmax(0, 2fr)' }}>
        <div className="cms-card" style={{ alignSelf: 'start' }}>
          <h3 className="cms-card-title">System Roles</h3>
          <p className="cms-card-sub" style={{ marginBottom: 14 }}>Select a role to inspect or configure permissions</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                className="cms-card"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  padding: '12px 14px',
                  borderColor: selectedRole?.id === r.id ? 'var(--sw-black)' : 'var(--sw-border)',
                  background: selectedRole?.id === r.id ? 'var(--sw-light-grey)' : 'var(--sw-white)'
                }}
                onClick={() => setSelectedRole(r)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 14 }}>{r.name}</strong>
                  <span className="cms-badge cms-badge-slate">{r.userCount} users</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>{r.description}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="cms-card">
          {selectedRole ? (
            <>
              <div className="cms-card-header">
                <div>
                  <h3 className="cms-card-title">{selectedRole.name} — Permissions Matrix</h3>
                  <p className="cms-card-sub">
                    {selectedRole.slug === 'super_admin'
                      ? 'Super Admin always retains unrestricted access.'
                      : 'Enforced server-side on every admin API route.'}
                  </p>
                </div>
                {canWrite && selectedRole.slug !== 'super_admin' && (
                  <button type="button" className="cms-btn cms-btn-primary" disabled={saving} onClick={savePermissions}>
                    {saving ? 'Saving...' : 'Save Permissions'}
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {Object.entries(grouped).map(([cat, perms]) => (
                  <div key={cat} style={{ border: '1px solid var(--sw-border)', padding: 14 }}>
                    <div style={{ fontSize: 11, fontWeight: 500, fontFamily: 'var(--sw-font-mono)', letterSpacing: '0.1em', color: 'var(--sw-black)', marginBottom: 10, textTransform: 'uppercase' }}>
                      {cat}
                    </div>
                    <div className="cms-form-grid">
                      {perms.map((p) => {
                        const checked = selectedRole.slug === 'super_admin' || selectedRole.permissions.includes(p.code)
                        return (
                          <label
                            key={p.code}
                            style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, cursor: 'pointer' }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!canWrite || selectedRole.slug === 'super_admin'}
                              onChange={() => togglePerm(p.code)}
                            />
                            <span>
                              <div style={{ fontWeight: 600 }}>{p.label}</div>
                              <div style={{ fontSize: 11.5, color: '#64748b' }}>{p.description}</div>
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p>Select a role.</p>
          )}
        </div>
      </div>
    </div>
  )
}

export function AuditLogsView() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [search, setSearch] = useState('')
  const [resourceType, setResourceType] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set('q', search.trim())
      if (resourceType) qs.set('resourceType', resourceType)
      const res = await apiRequest<{ logs: AuditLog[] }>(`/api/admin/audit-logs?${qs.toString()}`)
      setLogs(res.logs)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [resourceType])

  return (
    <div className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Activity &amp; Audit Logs</h3>
          <p className="cms-card-sub">Immutable record of authentication, content publishing, role changes, and system updates.</p>
        </div>
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-toolbar-row">
        <div className="cms-filter-group">
          <input
            type="search"
            className="cms-input"
            style={{ width: 240 }}
            placeholder="Filter by user or action..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => void load()}>
            Search
          </button>
          <select className="cms-select" style={{ width: 180 }} value={resourceType} onChange={(e) => setResourceType(e.target.value)}>
            <option value="">All Resource Types</option>
            <option value="session">Sessions &amp; Auth</option>
            <option value="website_page">Website Pages</option>
            <option value="service">Services</option>
            <option value="blog_post">Blog Posts</option>
            <option value="media_asset">Media Assets</option>
            <option value="contact_enquiry">Enquiries</option>
            <option value="admin_user">Admin Users</option>
            <option value="admin_role">Roles</option>
            <option value="website_settings">Settings</option>
          </select>
        </div>
      </div>

      {loading ? (
        <p>Loading audit logs...</p>
      ) : (
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Resource</th>
                <th>IP Address</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>
                    {log.createdAt.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{log.actorName}</div>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>{log.actorEmail}</div>
                  </td>
                  <td>
                    <span className="cms-badge cms-badge-blue">{log.action}</span>
                  </td>
                  <td style={{ fontSize: 12.5 }}>
                    {log.resourceType} {log.resourceId ? `#${log.resourceId}` : ''}
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{log.ipAddress || '—'}</td>
                  <td style={{ fontSize: 11.5, color: '#475569', maxWidth: 260 }}>
                    {Object.keys(log.details || {}).length > 0 ? JSON.stringify(log.details) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
