import React, { useEffect, useState } from 'react'
import { apiRequest } from '../api'
import { MediaPickerModal } from '../components/MediaPickerModal'
import type { AdminUser, SiteGeneralSettings } from '../types'

export function SettingsView({
  permissions,
  onToast
}: {
  permissions: string[]
  onToast: (msg: string) => void
}) {
  const canWrite = permissions.includes('settings.write')
  const [settings, setSettings] = useState<SiteGeneralSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true)
    apiRequest<{ siteGeneral?: SiteGeneralSettings }>('/api/admin/settings')
      .then((res) => {
        if (res.siteGeneral) setSettings(res.siteGeneral)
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
      await apiRequest('/api/admin/settings/general', {
        method: 'PUT',
        body: JSON.stringify(settings)
      })
      onToast('Website settings updated.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="cms-card">Loading website settings...</div>
  if (!settings) return <div className="cms-alert cms-alert-error">{error || 'Unable to load settings.'}</div>

  return (
    <form onSubmit={handleSave} className="cms-card">
      <div className="cms-card-header">
        <div>
          <h3 className="cms-card-title">Website Settings</h3>
          <p className="cms-card-sub">Core platform identity, regional settings, and enquiry routing preferences.</p>
        </div>
        {canWrite && (
          <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        )}
      </div>

      {error && <div className="cms-alert cms-alert-error">{error}</div>}

      <div className="cms-form-grid">
        <div className="cms-field">
          <label>Website Brand Name</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.siteName}
            onChange={(e) => setSettings({ ...settings, siteName: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Parent Organization</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.parentOrganization}
            onChange={(e) => setSettings({ ...settings, parentOrganization: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Timezone</label>
          <input
            type="text"
            className="cms-input"
            disabled={!canWrite}
            value={settings.timezone}
            onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
          />
        </div>
        <div className="cms-field">
          <label>Date Display Format</label>
          <select
            className="cms-select"
            disabled={!canWrite}
            value={settings.dateFormat}
            onChange={(e) => setSettings({ ...settings, dateFormat: e.target.value })}
          >
            <option value="YYYY-MM-DD">YYYY-MM-DD</option>
            <option value="DD/MM/YYYY">DD/MM/YYYY</option>
            <option value="MMM D, YYYY">MMM D, YYYY</option>
          </select>
        </div>
        <div className="cms-field">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              disabled={!canWrite}
              checked={settings.forwardEnquiriesToFrappeCrm}
              onChange={(e) => setSettings({ ...settings, forwardEnquiriesToFrappeCrm: e.target.checked })}
            />
            Also forward public shortlist enquiries to configured Frappe CRM
          </label>
        </div>
        <div className="cms-field">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              disabled={!canWrite}
              checked={settings.maintenanceMode}
              onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })}
            />
            Enable public maintenance banner
          </label>
        </div>
      </div>
    </form>
  )
}

export function ProfileView({
  user,
  onProfileUpdated,
  onToast
}: {
  user: AdminUser
  onProfileUpdated: () => Promise<void>
  onToast: (msg: string) => void
}) {
  const [fullName, setFullName] = useState(user.fullName)
  const [jobTitle, setJobTitle] = useState(user.jobTitle)
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [sessions, setSessions] = useState<
    Array<{ id: number; ipAddress: string; userAgent: string; lastSeenAt: string; isCurrent: boolean }>
  >([])

  const loadSessions = async () => {
    try {
      const res = await apiRequest<{
        sessions: Array<{ id: number; ipAddress: string; userAgent: string; lastSeenAt: string; isCurrent: boolean }>
      }>('/api/admin/profile/sessions')
      setSessions(res.sessions)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadSessions()
  }, [])

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await apiRequest('/api/admin/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName,
          jobTitle,
          avatarUrl,
          ...(newPassword ? { currentPassword, newPassword } : {})
        })
      })
      setCurrentPassword('')
      setNewPassword('')
      await onProfileUpdated()
      await loadSessions()
      onToast('Profile updated successfully.')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const revokeSession = async (id: number) => {
    await apiRequest(`/api/admin/profile/sessions/${id}`, { method: 'DELETE' })
    onToast('Session revoked.')
    await loadSessions()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <form onSubmit={handleSaveProfile} className="cms-card">
        <div className="cms-card-header">
          <div>
            <h3 className="cms-card-title">My Profile &amp; Security</h3>
            <p className="cms-card-sub">
              Signed in as <strong>{user.email}</strong> ({user.roleName})
            </p>
          </div>
          <button type="submit" className="cms-btn cms-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Update Profile'}
          </button>
        </div>

        {error && <div className="cms-alert cms-alert-error">{error}</div>}

        <div className="cms-form-grid">
          <div className="cms-field">
            <label>Full Name</label>
            <input type="text" className="cms-input" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div className="cms-field">
            <label>Job Title</label>
            <input type="text" className="cms-input" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
          </div>
          <div className="cms-field cms-field-full">
            <label>Avatar URL</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input type="text" className="cms-input" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} />
              {user.permissions.includes('media.read') && (
                <button type="button" className="cms-btn cms-btn-secondary cms-btn-sm" onClick={() => setPickerOpen(true)}>
                  Pick
                </button>
              )}
            </div>
          </div>

          <div className="cms-field cms-field-full" style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
            <strong style={{ fontSize: 12.5, fontFamily: 'var(--sw-font-mono)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--sw-black)' }}>Change Password (optional)</strong>
          </div>

          <div className="cms-field">
            <label>Current Password</label>
            <input
              type="password"
              className="cms-input"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className="cms-field">
            <label>New Password (min 10 chars, upper, lower, digit, symbol)</label>
            <input
              type="password"
              className="cms-input"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
        </div>
      </form>

      <div className="cms-card">
        <div className="cms-card-header">
          <div>
            <h3 className="cms-card-title">Active Sessions</h3>
            <p className="cms-card-sub">Manage devices currently signed in to your administrator account.</p>
          </div>
        </div>
        <div className="cms-table-wrap">
          <table className="cms-table">
            <thead>
              <tr>
                <th>IP Address</th>
                <th>User Agent</th>
                <th>Last Seen</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{s.ipAddress}</td>
                  <td style={{ fontSize: 12, maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {s.userAgent || 'Browser Session'}
                  </td>
                  <td style={{ fontSize: 12, color: '#64748b' }}>{s.lastSeenAt.slice(0, 16).replace('T', ' ')}</td>
                  <td>
                    {s.isCurrent ? (
                      <span className="cms-badge cms-badge-green">Current Session</span>
                    ) : (
                      <button type="button" className="cms-btn cms-btn-danger cms-btn-sm" onClick={() => void revokeSession(s.id)}>
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <MediaPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(url) => setAvatarUrl(url)}
        canUpload={user.permissions.includes('media.write')}
      />
    </div>
  )
}
