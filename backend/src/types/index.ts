export interface AuthenticatedUser {
  id: string
  fullName: string
  email: string
  jobTitle: string
  isActive: boolean
  roles: string[]
  permissions: string[]
  sessionId: string
  csrfToken: string
}

export type RoleSlug =
  | 'super_admin'
  | 'recruitment_admin'
  | 'content_admin'
  | 'marketing_admin'
  | 'viewer'

export type JobStatus = 'draft' | 'published' | 'closed' | 'archived'
export type ApplicationStatus = 'new' | 'screening' | 'shortlisted' | 'interview' | 'offered' | 'rejected' | 'withdrawn'
export type CmsPageStatus = 'draft' | 'published' | 'archived'

export interface StorageObjectMetadata {
  storageKey: string
  storageDriver: 'local' | 'r2' | 's3_compatible'
  originalFilename: string
  mimeType: string
  sizeBytes: number
  sha256: string
}

declare global {
  namespace Express {
    interface Request {
      admin?: AuthenticatedUser
      requestId?: string
    }
  }
}

export {}
