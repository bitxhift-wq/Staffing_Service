export interface AdminUser {
  id: number | string
  fullName: string
  email: string
  jobTitle: string
  avatarUrl: string
  isActive?: boolean
  roleId?: number | string
  roleSlug: string
  roleName: string
  roles?: string[]
  permissions: string[]
  lastLoginAt?: string | null
  createdAt?: string | null
  activeSessions?: number
}

export interface AdminRole {
  id: number | string
  slug: string
  name: string
  description: string
  isSystem: boolean
  userCount: number
  permissions: string[]
}

export interface AdminPermission {
  id: number | string
  code: string
  label: string
  category: string
  description: string
}

export type SectionType =
  | 'hero'
  | 'heading'
  | 'rich_text'
  | 'image'
  | 'gallery'
  | 'cta_banner'
  | 'two_column'
  | 'testimonials'
  | 'contact'
  | 'services_grid'
  | 'faq'

export interface PageSection {
  id?: number
  pageId?: number
  sectionKey: string
  sectionType: SectionType
  title: string
  subtitle: string
  content: Record<string, unknown>
  sortOrder: number
  isVisible: boolean
}

export interface WebsitePage {
  id: number
  title: string
  slug: string
  pageType: 'system_home' | 'system_careers' | 'custom' | string
  description: string
  bannerImageUrl: string
  status: 'draft' | 'published' | string
  metaTitle: string
  metaDescription: string
  metaKeywords: string
  canonicalUrl: string
  ogTitle: string
  ogDescription: string
  ogImage: string
  robots: string
  publishedAt: string | null
  updatedAt: string
  createdAt: string
  updatedByName?: string | null
  sectionCount?: number
  sections?: PageSection[]
}

export interface CmsService {
  id: number
  title: string
  slug: string
  serviceType: string
  shortDescription: string
  fullDescription: string
  imageUrl: string
  targetUrl: string
  features: string[]
  status: 'draft' | 'published' | string
  sortOrder: number
  updatedAt: string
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
  contentHtml: string
  featuredImageUrl: string
  categoryId: number | null
  categoryName: string | null
  categorySlug: string | null
  tags: string[]
  authorName: string
  authorRole: string
  status: 'draft' | 'scheduled' | 'published' | string
  scheduledAt: string | null
  publishedAt: string | null
  metaTitle: string
  metaDescription: string
  metaKeywords: string
  canonicalUrl: string
  ogTitle: string
  ogDescription: string
  ogImage: string
  robots: string
  createdAt: string
  updatedAt: string
}

export interface MediaAsset {
  id: number
  publicId: string
  originalName: string
  publicUrl: string
  mimeType: string
  fileSize: number
  width: number | null
  height: number | null
  category: string
  altText: string
  uploadedByName: string | null
  createdAt: string
  updatedAt: string
}

export interface Testimonial {
  id: number
  clientName: string
  clientRole: string
  companyName: string
  quote: string
  rating: number
  avatarUrl: string
  status: 'draft' | 'published' | string
  sortOrder: number
  updatedAt: string
}

export interface EnquiryNote {
  author: string
  text: string
  createdAt: string
}

export interface ContactEnquiry {
  id: number
  referenceId: string
  source: string
  fullName: string
  companyName: string
  email: string
  phone: string
  hiringModel: string
  requiredSkills: string
  positions: string
  details: string
  status: 'New' | 'In Progress' | 'Contacted' | 'Completed' | 'Closed' | string
  assignedTo: number | null
  assignedToName: string | null
  internalNotes: string
  notesHistory: EnquiryNote[]
  crmSyncStatus: string
  createdAt: string
  updatedAt: string
}

export interface AuditLog {
  id: number
  actorId: number | null
  actorName: string
  actorEmail: string
  action: string
  resourceType: string
  resourceId: string
  details: Record<string, unknown>
  ipAddress: string
  createdAt: string
}

export interface NavItem {
  id: string
  label: string
  target: string
  href: string
  isVisible: boolean
  sortOrder: number
}

export interface HeaderFooterSettings {
  logoUrl: string
  logoAlt: string
  ctaLabel: string
  ctaHref: string
  footerDescription: string
  footerLocation: string
  contactEmail: string
  contactPhone: string
  contactAddress: string
  deliverySla: string
  copyrightText: string
  footerTagline: string
  socialLinks: Array<{ label: string; url: string; isVisible: boolean }>
  footerColumns: Array<{
    title: string
    links: Array<{ label: string; href: string }>
  }>
}

export interface SeoDefaults {
  siteName: string
  brandTagline: string
  defaultMetaTitle: string
  defaultMetaDescription: string
  defaultKeywords: string
  defaultOgImage: string
  robotsDirective: string
  twitterHandle: string
  includeCareersInSitemap: boolean
  includeBlogInSitemap: boolean
}

export interface SiteGeneralSettings {
  siteName: string
  parentOrganization: string
  timezone: string
  dateFormat: string
  maintenanceMode: boolean
  forwardEnquiriesToFrappeCrm: boolean
}

export interface DashboardData {
  kpis: {
    totalPages: number
    publishedPages: number
    draftPages: number
    totalBlogPosts: number
    publishedBlogPosts: number
    totalServices: number
    publishedServices: number
    totalEnquiries: number
    pendingEnquiries: number
    totalAdmins: number
    activeAdmins: number
    totalMedia: number
    publishedTestimonials: number
  }
  publishingStats: {
    contentBreakdown: Array<{ label: string; published: number; draft: number; scheduled: number }>
    enquiryBreakdown: Array<{ status: string; count: number }>
  }
  recentActivities: AuditLog[]
  recentlyUpdatedPages: Array<{
    id: number
    title: string
    slug: string
    pageType: string
    status: string
    updatedAt: string
    updatedByName: string
  }>
}

export interface PublicBootstrapData {
  version: number
  headerFooter: HeaderFooterSettings
  navigationMenus: { headerItems: NavItem[] }
  seoDefaults: SeoDefaults
  siteGeneral: SiteGeneralSettings
  homePage: WebsitePage | null
  careersPage: WebsitePage | null
  customPages: Array<{ id: number; title: string; slug: string; description: string; bannerImageUrl: string }>
  services: CmsService[]
  testimonials: Testimonial[]
  blogCategories: BlogCategory[]
  recentPosts: BlogPost[]
}
