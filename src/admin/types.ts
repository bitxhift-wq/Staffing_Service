export interface AdminUser {
  id: number
  fullName: string
  email: string
  roleId: number
  roleSlug: string
  roleName: string
  jobTitle: string
  avatarUrl: string
  permissions: string[]
}

export interface AdminUserRow {
  id: number
  full_name: string
  email: string
  role_id: number
  job_title: string
  avatar_url: string
  is_active: number
  last_login_at: string | null
  created_at: string
  role_slug: string
  role_name: string
}

export interface AdminPermission {
  id: number
  code: string
  label: string
  category: string
  description: string
}

export interface AdminRole {
  id: number
  slug: string
  name: string
  description: string
  is_system: number
  permissions: string[]
  userCount?: number
}

export interface WebsitePage {
  id: number
  title: string
  slug: string
  page_type: 'system' | 'custom'
  description: string
  banner_image_url: string
  status: 'draft' | 'published'
  meta_title: string
  meta_description: string
  meta_keywords: string
  canonical_url: string
  og_title: string
  og_description: string
  og_image: string
  robots: string
  published_at: string | null
  updated_at: string
  section_count?: number
}

export interface PageSection {
  id: number
  page_id: number
  section_key: string
  section_type: string
  title: string
  subtitle: string
  content_json: string
  content: Record<string, unknown>
  sort_order: number
  is_visible: number
  updated_at: string
}

export interface ServiceItem {
  id: number
  title: string
  slug: string
  service_type: string
  short_description: string
  full_description: string
  image_url: string
  target_url: string
  features: string[]
  status: 'draft' | 'published'
  sort_order: number
  updated_at: string
}

export interface BlogCategory {
  id: number
  name: string
  slug: string
  description: string
}

export interface BlogPost {
  id: number
  title: string
  slug: string
  excerpt: string
  content_html: string
  featured_image_url: string
  category_id: number | null
  category_name?: string | null
  tags: string[]
  author_name: string
  author_role: string
  status: 'draft' | 'scheduled' | 'published'
  scheduled_at: string | null
  published_at: string | null
  meta_title: string
  meta_description: string
  meta_keywords: string
  canonical_url: string
  og_title: string
  og_description: string
  og_image: string
  robots: string
  updated_at: string
}

export interface MediaAsset {
  id: number
  public_id: string
  original_name: string
  stored_filename: string
  public_url: string
  mime_type: string
  file_size: number
  width: number | null
  height: number | null
  category: string
  alt_text: string
  created_at: string
}

export interface Testimonial {
  id: number
  client_name: string
  client_role: string
  company_name: string
  quote: string
  rating: number
  avatar_url: string
  status: 'draft' | 'published'
  sort_order: number
}

export interface EnquiryNote {
  author: string
  note: string
  status: string
  at: string
}

export interface ContactEnquiry {
  id: number
  reference_id: string
  source: string
  full_name: string
  company_name: string
  email: string
  phone: string
  hiring_model: string
  required_skills: string
  positions: string
  details: string
  status: 'New' | 'In Progress' | 'Contacted' | 'Completed' | 'Closed'
  assigned_to: number | null
  assigned_name?: string | null
  internal_notes: string
  notes_history: EnquiryNote[]
  crm_sync_status: string
  created_at: string
  updated_at: string
}

export interface ActivityLog {
  id: number
  actor_name: string
  actor_email: string
  action: string
  resource_type: string
  resource_id: string
  details_json: string
  details?: Record<string, unknown>
  ip_address?: string
  created_at: string
}

export interface BackupInfo {
  filename: string
  size: number
  createdAt: string
}

export interface DashboardResponse {
  metrics: {
    pages: { total: number; published: number; draft: number }
    services: { total: number; published: number }
    blog: { total: number; published: number; draft: number; scheduled: number }
    media: { total: number; totalBytes: number }
    enquiries: { total: number; newCount: number; inProgressCount: number; completedCount: number }
    testimonials: { total: number; published: number }
    activeAdmins: number
  }
  recentLogs: ActivityLog[]
  recentEnquiries: Array<{
    id: number
    reference_id: string
    full_name: string
    company_name: string
    email: string
    hiring_model: string
    status: string
    created_at: string
  }>
}
