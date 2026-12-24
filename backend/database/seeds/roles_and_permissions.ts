export const SYSTEM_PERMISSIONS: Array<{
  code: string
  label: string
  category: string
  description: string
}> = [
  { code: 'dashboard.read', label: 'View Dashboard', category: 'dashboard', description: 'Access admin dashboard metrics.' },
  { code: 'jobs.read', label: 'View Jobs', category: 'recruitment', description: 'View job postings including drafts.' },
  { code: 'jobs.write', label: 'Manage Jobs', category: 'recruitment', description: 'Create and edit job postings.' },
  { code: 'jobs.publish', label: 'Publish Jobs', category: 'recruitment', description: 'Publish, unpublish, or close jobs.' },
  { code: 'jobs.delete', label: 'Delete Jobs', category: 'recruitment', description: 'Archive/soft-delete job postings.' },
  { code: 'applications.read', label: 'View Applications', category: 'recruitment', description: 'View candidate applications.' },
  { code: 'applications.write', label: 'Update Applications', category: 'recruitment', description: 'Change application status and notes.' },
  { code: 'resumes.download', label: 'Download Resumes', category: 'recruitment', description: 'Download private candidate resumes.' },
  { code: 'cms.read', label: 'View CMS Pages', category: 'cms', description: 'View CMS pages and sections.' },
  { code: 'cms.write', label: 'Edit CMS Pages', category: 'cms', description: 'Create and update CMS pages and sections.' },
  { code: 'cms.publish', label: 'Publish CMS Pages', category: 'cms', description: 'Publish or unpublish CMS pages.' },
  { code: 'media.read', label: 'View Media', category: 'media', description: 'Browse uploaded public media assets.' },
  { code: 'media.write', label: 'Upload Media', category: 'media', description: 'Upload and manage public media assets.' },
  { code: 'media.delete', label: 'Delete Media', category: 'media', description: 'Delete public media assets.' },
  { code: 'users.read', label: 'View Admin Users', category: 'security', description: 'List admin accounts.' },
  { code: 'users.write', label: 'Manage Admin Users', category: 'security', description: 'Create, update, and deactivate admin users.' },
  { code: 'roles.read', label: 'View Roles', category: 'security', description: 'List roles and permissions.' },
  { code: 'roles.write', label: 'Manage Roles', category: 'security', description: 'Update role permissions.' },
  { code: 'audit.read', label: 'View Audit Logs', category: 'security', description: 'Inspect system audit trail.' }
]

export const SYSTEM_ROLES: Array<{
  slug: string
  name: string
  description: string
  permissions: string[]
}> = [
  {
    slug: 'super_admin',
    name: 'Super Admin',
    description: 'Full unrestricted administrative access.',
    permissions: SYSTEM_PERMISSIONS.map((p) => p.code)
  },
  {
    slug: 'recruitment_admin',
    name: 'Recruitment Admin',
    description: 'Manages job postings, candidate applications, and private resumes.',
    permissions: [
      'dashboard.read',
      'jobs.read',
      'jobs.write',
      'jobs.publish',
      'jobs.delete',
      'applications.read',
      'applications.write',
      'resumes.download'
    ]
  },
  {
    slug: 'content_admin',
    name: 'Content Admin',
    description: 'Manages CMS pages, sections, and public media.',
    permissions: [
      'dashboard.read',
      'cms.read',
      'cms.write',
      'cms.publish',
      'media.read',
      'media.write',
      'media.delete'
    ]
  },
  {
    slug: 'marketing_admin',
    name: 'Marketing Admin',
    description: 'Manages SEO content, published CMS pages, media, and views jobs.',
    permissions: [
      'dashboard.read',
      'jobs.read',
      'cms.read',
      'cms.write',
      'cms.publish',
      'media.read',
      'media.write'
    ]
  },
  {
    slug: 'viewer',
    name: 'Viewer',
    description: 'Read-only access to dashboard, jobs, and CMS pages.',
    permissions: ['dashboard.read', 'jobs.read', 'cms.read', 'media.read']
  }
]
