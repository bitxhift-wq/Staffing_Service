import type { DatabaseSync } from 'node:sqlite'
import { hashPassword, validatePasswordStrength } from './security.ts'

export const PERMISSIONS_CATALOG: Array<{
  code: string
  label: string
  category: string
  description: string
}> = [
  { code: 'dashboard.view', label: 'View Dashboard', category: 'Dashboard', description: 'Access dashboard KPIs and summaries' },
  { code: 'analytics.view', label: 'View Analytics', category: 'Dashboard', description: 'View publishing and enquiry analytics' },

  { code: 'pages.read', label: 'View Website Pages', category: 'Pages & Builder', description: 'View pages and page sections' },
  { code: 'pages.write', label: 'Edit Website Pages', category: 'Pages & Builder', description: 'Create, edit, and reorder pages and sections' },
  { code: 'pages.publish', label: 'Publish / Unpublish Pages', category: 'Pages & Builder', description: 'Publish or unpublish pages to the live site' },
  { code: 'pages.delete', label: 'Delete Website Pages', category: 'Pages & Builder', description: 'Delete custom website pages' },

  { code: 'header_footer.read', label: 'View Header & Footer', category: 'Header & Footer', description: 'View header and footer settings' },
  { code: 'header_footer.write', label: 'Manage Header & Footer', category: 'Header & Footer', description: 'Update logo, contact info, social links, copyright, and CTAs' },

  { code: 'navigation.read', label: 'View Navigation Menus', category: 'Navigation', description: 'View site navigation items' },
  { code: 'navigation.write', label: 'Manage Navigation Menus', category: 'Navigation', description: 'Create, edit, reorder, and toggle menu links' },

  { code: 'services.read', label: 'View Services', category: 'Services', description: 'View staffing services' },
  { code: 'services.write', label: 'Manage Services', category: 'Services', description: 'Add, edit, publish, reorder, and delete services' },

  { code: 'blog.read', label: 'View Blog Articles', category: 'Blog & News', description: 'View articles and categories' },
  { code: 'blog.write', label: 'Manage Blog Articles', category: 'Blog & News', description: 'Create, edit, and delete blog articles and categories' },
  { code: 'blog.publish', label: 'Publish Blog Articles', category: 'Blog & News', description: 'Publish or schedule blog articles' },

  { code: 'media.read', label: 'View Media Library', category: 'Media Library', description: 'Browse and preview uploaded media' },
  { code: 'media.write', label: 'Upload & Manage Media', category: 'Media Library', description: 'Upload, replace, categorize, and delete media' },

  { code: 'testimonials.read', label: 'View Testimonials', category: 'Testimonials', description: 'View client testimonials' },
  { code: 'testimonials.write', label: 'Manage Testimonials', category: 'Testimonials', description: 'Create, edit, publish, and delete testimonials' },

  { code: 'enquiries.read', label: 'View Contact Enquiries', category: 'Enquiries', description: 'View shortlist and contact enquiries' },
  { code: 'enquiries.write', label: 'Manage Contact Enquiries', category: 'Enquiries', description: 'Update enquiry status, assign admins, and add internal notes' },
  { code: 'enquiries.export', label: 'Export Enquiries CSV', category: 'Enquiries', description: 'Export enquiry records to CSV' },

  { code: 'seo.read', label: 'View SEO Settings', category: 'SEO', description: 'View global and page SEO metadata' },
  { code: 'seo.write', label: 'Manage SEO & Sitemap', category: 'SEO', description: 'Edit meta tags, Open Graph, robots directives, and sitemap settings' },

  { code: 'users.read', label: 'View Administrators', category: 'User & Access Control', description: 'View administrator accounts and sessions' },
  { code: 'users.write', label: 'Manage Administrators', category: 'User & Access Control', description: 'Create, edit, deactivate, reset passwords, and revoke sessions' },
  { code: 'roles.read', label: 'View Roles & Permissions', category: 'User & Access Control', description: 'View RBAC roles and permission matrices' },
  { code: 'roles.write', label: 'Manage Roles & Permissions', category: 'User & Access Control', description: 'Modify role permission assignments' },

  { code: 'audit.read', label: 'View Audit Logs', category: 'Security & Settings', description: 'Inspect administrator activity and audit logs' },
  { code: 'settings.read', label: 'View Website Settings', category: 'Security & Settings', description: 'View global website configuration' },
  { code: 'settings.write', label: 'Manage Website Settings', category: 'Security & Settings', description: 'Update global website settings' },

  { code: 'jobs.read', label: 'View Jobs & Categories', category: 'Career & Recruitment', description: 'View job postings, categories, and recruitment dashboard' },
  { code: 'jobs.write', label: 'Create & Edit Jobs', category: 'Career & Recruitment', description: 'Create, edit, duplicate, and manage job drafts and categories' },
  { code: 'jobs.publish', label: 'Publish / Close Jobs', category: 'Career & Recruitment', description: 'Publish, unpublish, close, or archive job postings' },
  { code: 'jobs.delete', label: 'Delete Jobs', category: 'Career & Recruitment', description: 'Soft-delete job postings' },
  { code: 'applications.read', label: 'View Candidate Applications', category: 'Career & Recruitment', description: 'View candidate profiles and job applications' },
  { code: 'applications.write', label: 'Manage Candidate Applications', category: 'Career & Recruitment', description: 'Assign recruiters, add notes, and update application status' },
  { code: 'applications.export', label: 'Export Applications CSV', category: 'Career & Recruitment', description: 'Export candidate applications to CSV' },
  { code: 'resumes.read', label: 'Download Candidate Resumes', category: 'Career & Recruitment', description: 'View and securely download candidate resumes' },
  { code: 'recruitment.analytics', label: 'View Recruitment Analytics', category: 'Career & Recruitment', description: 'Access hiring funnel and job performance analytics' }
]

const ROLE_DEFINITIONS: Array<{
  slug: string
  name: string
  description: string
  isSystem: boolean
  permissions: string[]
}> = [
  {
    slug: 'super_admin',
    name: 'Super Admin',
    description: 'Complete system access including administrator management, roles, permissions, security logs, and all website content.',
    isSystem: true,
    permissions: PERMISSIONS_CATALOG.map((p) => p.code)
  },
  {
    slug: 'content_admin',
    name: 'Content Admin',
    description: 'Manages website pages, page builder sections, services, blog articles, media assets, testimonials, and navigation.',
    isSystem: true,
    permissions: [
      'dashboard.view',
      'pages.read', 'pages.write', 'pages.publish', 'pages.delete',
      'header_footer.read', 'header_footer.write',
      'navigation.read', 'navigation.write',
      'services.read', 'services.write',
      'blog.read', 'blog.write', 'blog.publish',
      'media.read', 'media.write',
      'testimonials.read', 'testimonials.write',
      'seo.read'
    ]
  },
  {
    slug: 'marketing_admin',
    name: 'Marketing Admin',
    description: 'Manages blog articles, SEO metadata, banners, testimonials, media assets, and views analytics and enquiries.',
    isSystem: true,
    permissions: [
      'dashboard.view', 'analytics.view',
      'pages.read', 'pages.write',
      'blog.read', 'blog.write', 'blog.publish',
      'media.read', 'media.write',
      'testimonials.read', 'testimonials.write',
      'seo.read', 'seo.write',
      'enquiries.read'
    ]
  },
  {
    slug: 'recruitment_admin',
    name: 'Recruitment Admin',
    description: 'Manages job postings, job categories, candidate applications, resumes, and recruitment analytics.',
    isSystem: true,
    permissions: [
      'dashboard.view',
      'jobs.read', 'jobs.write', 'jobs.publish', 'jobs.delete',
      'applications.read', 'applications.write', 'applications.export',
      'resumes.read', 'recruitment.analytics'
    ]
  },
  {
    slug: 'viewer',
    name: 'Viewer',
    description: 'Read-only access to dashboard reports, published/draft content, recruitment summaries, SEO, and audit logs.',
    isSystem: true,
    permissions: [
      'dashboard.view', 'analytics.view',
      'pages.read', 'header_footer.read', 'navigation.read',
      'services.read', 'blog.read', 'media.read',
      'testimonials.read', 'seo.read', 'settings.read',
      'jobs.read', 'applications.read', 'recruitment.analytics',
      'audit.read'
    ]
  }
]

const INITIAL_HEADER_FOOTER = {
  logoUrl: '/assets/smrikaam-workforce-combined-logo.png',
  logoAlt: 'SMRIKAAM WORKFORCE — BRIDGING TALENT AND OPPORTUNITY',
  ctaLabel: 'REQUEST SHORTLIST',
  ctaHref: '#contact',
  footerDescription:
    'Specialized IT, Executive & Engineering Staffing Solutions. Connecting ambitious technology enterprises with verified high-caliber engineering talent across India and global markets.',
  footerLocation: 'Coimbatore, Tamil Nadu, India',
  contactEmail: 'contact@smrikaam.com',
  contactPhone: '+91-6383907984',
  contactAddress: 'No. 19, Nataraj Nagar, Koundampalayam, Coimbatore, Tamil Nadu, India',
  deliverySla: 'Pre-screened profiles delivered within 48 to 72 hours',
  copyrightText: '© 2026 SMRIKAAM WORKFORCE, a SMRIKAAM Technologies company. All rights reserved. Staffing & Recruitment Solutions.',
  footerTagline: 'PROGRESS THROUGH INNOVATION',
  socialLinks: [
    { label: 'LinkedIn', url: 'https://www.linkedin.com/company/smrikaam', isVisible: true },
    { label: 'X / Twitter', url: 'https://twitter.com/smrikaam', isVisible: false }
  ],
  footerColumns: [
    {
      title: 'STAFFING MODELS',
      links: [
        { label: 'Permanent Placement', href: '#permanent-placement' },
        { label: 'Executive Search', href: '#executive-search' },
        { label: 'Dedicated Offshore Teams', href: '#offshore-teams' },
        { label: 'Payroll & Compliance', href: '#payroll' }
      ]
    },
    {
      title: 'PRACTICE AREAS',
      links: [
        { label: 'Software Engineering', href: '#practice-areas' },
        { label: 'AI & Machine Learning', href: '#practice-areas' },
        { label: 'Data Engineering & Analytics', href: '#practice-areas' },
        { label: 'Cloud & DevOps', href: '#practice-areas' },
        { label: 'Cybersecurity & IIoT', href: '#practice-areas' }
      ]
    },
    {
      title: 'TALENT DESK',
      links: [
        { label: 'contact@smrikaam.com', href: 'mailto:contact@smrikaam.com' },
        { label: '+91-6383907984', href: 'tel:+916383907984' },
        { label: 'India & Global Delivery', href: '#locations' },
        { label: 'Request Candidate Profiles', href: '#contact' }
      ]
    }
  ]
}

const INITIAL_NAVIGATION_MENUS = {
  headerItems: [
    { id: 'nav-models', label: 'STAFFING MODELS', target: 'staffing-models', href: '#staffing-models', isVisible: true, sortOrder: 1 },
    { id: 'nav-perm', label: 'PERMANENT PLACEMENT', target: 'permanent-placement', href: '#permanent-placement', isVisible: true, sortOrder: 2 },
    { id: 'nav-exec', label: 'EXECUTIVE SEARCH', target: 'executive-search', href: '#executive-search', isVisible: true, sortOrder: 3 },
    { id: 'nav-practice', label: 'PRACTICE AREAS', target: 'practice-areas', href: '#practice-areas', isVisible: true, sortOrder: 4 },
    { id: 'nav-functions', label: 'JOB FUNCTIONS', target: 'key-job-functions', href: '#key-job-functions', isVisible: true, sortOrder: 5 },
    { id: 'nav-offshore', label: 'OFFSHORE TEAMS', target: 'offshore-teams', href: '#offshore-teams', isVisible: true, sortOrder: 6 },
    { id: 'nav-payroll', label: 'PAYROLL', target: 'payroll', href: '#payroll', isVisible: true, sortOrder: 7 },
    { id: 'nav-locations', label: 'LOCATIONS', target: 'locations', href: '#locations', isVisible: true, sortOrder: 8 },
    { id: 'nav-faq', label: 'FAQ', target: 'faq', href: '#faq', isVisible: true, sortOrder: 9 },
    { id: 'nav-careers', label: 'CAREERS', target: 'careers', href: '/careers', isVisible: true, sortOrder: 10 },
    { id: 'nav-blog', label: 'INSIGHTS', target: 'blog', href: '/blog', isVisible: false, sortOrder: 11 },
    { id: 'nav-contact', label: 'CONTACT', target: 'final-cta', href: '#contact', isVisible: true, sortOrder: 12 }
  ]
}

const INITIAL_SEO_DEFAULTS = {
  siteName: 'SMRIKAAM WORKFORCE',
  brandTagline: 'BRIDGING TALENT AND OPPORTUNITY',
  defaultMetaTitle: 'IT & Non-IT Staffing Services in Coimbatore | SMRIKAAM WORKFORCE',
  defaultMetaDescription:
    'SMRIKAAM WORKFORCE is a recruitment agency in Coimbatore offering IT & non-IT staffing, permanent placement, executive search & offshore teams in 48–72 hours.',
  defaultKeywords:
    'IT staffing Coimbatore, recruitment agency Coimbatore, permanent placement India, executive search, offshore engineering teams, AI ML recruitment',
  defaultOgImage: '/assets/Smrikaam_Workforce_OG_1200x630.png',
  robotsDirective: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
  twitterHandle: '@smrikaam',
  includeCareersInSitemap: true,
  includeBlogInSitemap: true
}

const INITIAL_SITE_GENERAL = {
  siteName: 'SMRIKAAM WORKFORCE',
  parentOrganization: 'SMRIKAAM Technologies',
  timezone: 'Asia/Kolkata',
  dateFormat: 'YYYY-MM-DD',
  maintenanceMode: false,
  forwardEnquiriesToFrappeCrm: true
}

const INITIAL_SERVICES = [
  {
    title: 'IT and Specialized Staffing',
    slug: 'it-specialized-staffing',
    serviceType: 'IT staffing',
    shortDescription: 'IT and specialized technology staffing for AI, data, cloud, DevOps, IIoT and enterprise transformation roles.',
    fullDescription: 'Rapid sourcing and technical pre-screening for high-impact software, cloud, data, and AI engineering teams.',
    imageUrl: '/images/staffing/hero-interview.jpg',
    targetUrl: '/#staffing-models',
    features: ['48–72 hour shortlist delivery', 'Domain-specific technical screening', 'India & global delivery'],
    sortOrder: 1
  },
  {
    title: 'Permanent Placement',
    slug: 'permanent-placement',
    serviceType: 'Permanent placement recruitment',
    shortDescription: 'End-to-end hiring of full-time senior engineers, data scientists, architects and product specialists, with technical and behavioral screening.',
    fullDescription: 'Want someone to join your company for good? We find and screen full-time employees who stay and grow with your engineering organization.',
    imageUrl: '/images/staffing/permanent-placement.jpg',
    targetUrl: '/#permanent-placement',
    features: ['Role briefing to offer support', 'Engineering-led screening', 'Replacement assurance'],
    sortOrder: 2
  },
  {
    title: 'Executive Search',
    slug: 'executive-search',
    serviceType: 'Executive search and leadership recruitment',
    shortDescription: 'Confidential searches for CTO, VP of Engineering, Head of Data and other CXO, VP and Director-level technology leaders.',
    fullDescription: 'Discreet, targeted searches across India and global markets using domain mapping, leadership competency reviews, and executive reference checks.',
    imageUrl: '/images/staffing/executive-search.jpg',
    targetUrl: '/#executive-search',
    features: ['CXO / VP / Director searches', 'Active & passive market mapping', 'Executive reference checks'],
    sortOrder: 3
  },
  {
    title: 'Dedicated Offshore Teams',
    slug: 'dedicated-offshore-teams',
    serviceType: 'Dedicated offshore engineering team staffing',
    shortDescription: 'Dedicated engineering teams that work exclusively for the client, matched to its technology requirements and working methods.',
    fullDescription: 'Build and scale a dedicated offshore engineering team from India that fits your technology stack, delivery cadence, and business objectives.',
    imageUrl: '/images/staffing/offshore-team.jpg',
    targetUrl: '/#offshore-teams',
    features: ['Exclusive client-dedicated engineers', 'Custom stack & process alignment', 'Scalable capacity'],
    sortOrder: 4
  },
  {
    title: 'Payroll and Compliance Support',
    slug: 'payroll-compliance-support',
    serviceType: 'Payroll and compliance support',
    shortDescription: 'Payroll, legal and statutory compliance, onboarding, documents and records, and day-to-day workforce coordination.',
    fullDescription: 'Comprehensive workforce administration, statutory compliance, onboarding, and payroll coordination for eligible staffing engagements.',
    imageUrl: '/images/staffing/payroll-compliance.jpg',
    targetUrl: '/#payroll',
    features: ['Payroll management', 'Legal & statutory compliance', 'Onboarding & records'],
    sortOrder: 5
  },
  {
    title: 'AI and Machine Learning Recruitment',
    slug: 'ai-ml-recruitment',
    serviceType: 'AI and machine learning recruitment',
    shortDescription: 'Generative AI specialists, LLM fine-tuning architects, computer vision engineers, NLP researchers, and MLOps practitioners.',
    fullDescription: 'Specialized talent acquisition for machine learning, LLM engineering, computer vision, and production MLOps teams.',
    imageUrl: '/images/staffing/architectural-glass-building.jpg',
    targetUrl: '/#practice-areas',
    features: ['Generative AI & LLMs', 'Computer Vision & NLP', 'MLOps deployment'],
    sortOrder: 6
  },
  {
    title: 'Data Engineering and Analytics Staffing',
    slug: 'data-engineering-staffing',
    serviceType: 'Data engineering and analytics staffing',
    shortDescription: 'Lakehouse architects, real-time streaming pipeline engineers (Spark, Kafka), Snowflake/Databricks experts, and BI leaders.',
    fullDescription: 'End-to-end data platform, lakehouse, streaming pipeline, and enterprise analytics hiring.',
    imageUrl: '/images/staffing/architectural-glass-building.jpg',
    targetUrl: '/#practice-areas',
    features: ['Spark & Kafka streaming', 'Snowflake & Databricks', 'BI & Data Governance'],
    sortOrder: 7
  },
  {
    title: 'Cloud and DevOps Staffing',
    slug: 'cloud-devops-staffing',
    serviceType: 'Cloud and DevOps recruitment',
    shortDescription: 'Kubernetes administrators, Terraform infrastructure-as-code architects, AWS and Azure platform engineers, and CI/CD specialists.',
    fullDescription: 'Hire cloud-native infrastructure, SRE, Kubernetes, and DevSecOps automation engineers.',
    imageUrl: '/images/staffing/architectural-glass-building.jpg',
    targetUrl: '/#practice-areas',
    features: ['AWS, Azure & GCP', 'Kubernetes & Terraform', 'CI/CD automation'],
    sortOrder: 8
  },
  {
    title: 'Cybersecurity Recruitment',
    slug: 'cybersecurity-recruitment',
    serviceType: 'Cybersecurity recruitment',
    shortDescription: 'Information security managers, cloud security posture engineers, penetration testers, SOC analysts, and IAM architects.',
    fullDescription: 'Security leadership and hands-on AppSec, CloudSec, SOC, and IAM specialists.',
    imageUrl: '/images/staffing/architectural-glass-building.jpg',
    targetUrl: '/#practice-areas',
    features: ['Cloud & AppSec', 'SOC & Pen-testing', 'IAM & Governance'],
    sortOrder: 9
  },
  {
    title: 'IoT and Industrial IoT (IIoT) Staffing',
    slug: 'iot-iiot-staffing',
    serviceType: 'IoT and industrial IoT staffing',
    shortDescription: 'Edge computing developers, sensor integration specialists, SCADA/PLC interface engineers, and MQTT firmware architects.',
    fullDescription: 'Connected industrial systems, embedded firmware, edge telemetry, and smart manufacturing talent.',
    imageUrl: '/images/staffing/architectural-glass-building.jpg',
    targetUrl: '/#practice-areas',
    features: ['Edge & Embedded', 'SCADA / PLC', 'MQTT & Telemetry'],
    sortOrder: 10
  },
  {
    title: 'Non-Technology Recruitment',
    slug: 'non-technology-recruitment',
    serviceType: 'Non-IT and functional recruitment',
    shortDescription: 'Recruitment across Engineering & Technical, Finance & Accounting, Sales & Marketing, HR, Operations, Procurement & Customer Service.',
    fullDescription: 'Broad-spectrum permanent and specialist recruitment across core enterprise business functions.',
    imageUrl: '/images/staffing/where-we-work.jpg',
    targetUrl: '/#key-job-functions',
    features: ['Finance & Accounting', 'Sales & Marketing', 'Operations & Supply Chain'],
    sortOrder: 11
  }
]

const INITIAL_HOME_SECTIONS = [
  {
    sectionKey: 'hero',
    sectionType: 'hero',
    title: 'TECHNICAL TALENT. BUILT FOR SPEED.',
    subtitle: 'IT and Specialized Staffing Services in Coimbatore, India',
    sortOrder: 1,
    content: {
      headingLine1: 'TECHNICAL TALENT.',
      headingLine2: 'BUILT FOR SPEED.',
      subtitle: 'IT and Specialized Staffing Services in Coimbatore, India',
      paragraph1:
        'Hiring the right tech people takes time. Good engineers are hard to find, and a slow search can delay your whole project.',
      paragraph2:
        "SMRIKAAM WORKFORCE is one of India's leading recruitment companies, based in Coimbatore. We help companies hire faster through permanent placement and executive search services. Our expertise covers AI, Data, Cloud, DevOps, IIoT and enterprise transformation.",
      primaryCtaLabel: 'REQUEST TALENT SHORTLIST',
      secondaryCtaLabel: 'TALK TO OUR TEAM',
      bannerImageUrl: '/images/staffing/hero-interview.jpg',
      bannerAlt:
        'SMRIKAAM WORKFORCE recruitment leadership interviewing specialized technical candidates in a contemporary boardroom'
    }
  },
  {
    sectionKey: 'staffing_models',
    sectionType: 'two_column',
    title: 'OUR STAFFING MODULES',
    subtitle: 'Every company has different needs. Choose the staffing model that best fits yours.',
    sortOrder: 2,
    content: {
      heading: 'OUR STAFFING MODULES',
      subheading: 'Every company has different needs. Choose the staffing model that best fits yours.',
      permanentImageUrl: '/images/staffing/permanent-placement.jpg',
      executiveImageUrl: '/images/staffing/executive-search.jpg'
    }
  },
  {
    sectionKey: 'practice_areas',
    sectionType: 'services_grid',
    title: 'TECHNOLOGY AREAS WE HIRE FOR',
    subtitle: 'We find talent in these areas:',
    sortOrder: 3,
    content: {
      eyebrow: 'SPECIALIZED ENGINEERING TALENT',
      heading: 'TECHNOLOGY AREAS WE HIRE FOR',
      subheading: 'We find talent in these areas:',
      backgroundImageUrl: '/images/staffing/architectural-glass-building.jpg'
    }
  },
  {
    sectionKey: 'dual_capacity',
    sectionType: 'two_column',
    title: 'DEDICATED OFFSHORE TEAM & PAYROLL SUPPORT',
    subtitle: 'Dedicated engineering capacity and compliant workforce administration.',
    sortOrder: 4,
    content: {
      offshoreImageUrl: '/images/staffing/offshore-team.jpg',
      offshoreTitle: 'BUILD A DEDICATED OFFSHORE TEAM',
      offshoreDescription:
        'Want a team that works exclusively for you? We can set up a dedicated engineering team that fits your technology requirements, working methods and business goals. We also help you grow and manage the team over time.',
      payrollImageUrl: '/images/staffing/payroll-compliance.jpg',
      payrollTitle: 'PAYROLL AND COMPLIANCE SUPPORT',
      payrollDescription:
        'SMRIKAAM WORKFORCE can also handle workforce administration and related paperwork.'
    }
  },
  {
    sectionKey: 'where_we_work',
    sectionType: 'image',
    title: 'WHERE WE WORK',
    subtitle: 'India & Global Delivery Footprint',
    sortOrder: 5,
    content: {
      eyebrow: 'DELIVERY FOOTPRINT',
      heading: 'WHERE WE WORK',
      paragraph1:
        'We support technology hiring and project delivery across India and international markets. The exact setup depends on the role, the engagement model and your needs.',
      paragraph2:
        'SMRIKAAM WORKFORCE operates from Coimbatore, India, and supports eligible international staffing engagements for companies in markets such as the USA, UK, Canada, Australia, the UAE and Singapore. This includes offshore engineering teams, permanent placement and executive search.',
      badge: 'COIMBATORE (TALENT HUB)',
      imageUrl: '/images/staffing/where-we-work.jpg'
    }
  },
  {
    sectionKey: 'final_cta',
    sectionType: 'cta_banner',
    title: 'READY TO HIRE SPECIALIZED TALENT?',
    subtitle: 'Talk to our talent solutions team in Coimbatore. We will send you pre-screened profiles within 48 to 72 hours.',
    sortOrder: 6,
    content: {
      eyebrow: 'TALENT ACQUISITION DESK',
      heading: 'READY TO HIRE SPECIALIZED TALENT?',
      text: 'Talk to our talent solutions team in Coimbatore. We will send you pre-screened profiles within 48 to 72 hours.',
      buttonLabel: 'REQUEST TALENT SHORTLIST'
    }
  }
]

const BLOG_CATEGORIES = [
  { name: 'Staffing Insights', slug: 'staffing-insights', description: 'Hiring market trends and workforce strategy' },
  { name: 'Tech Hiring', slug: 'tech-hiring', description: 'Engineering, AI, Cloud, and Data talent insights' },
  { name: 'Executive Search', slug: 'executive-search', description: 'Leadership recruitment and CXO advisory' },
  { name: 'Workforce Compliance', slug: 'workforce-compliance', description: 'Payroll, statutory compliance, and offshore operations' }
]

export async function seedDatabase(db: DatabaseSync): Promise<void> {
  const insertPerm = db.prepare(`
    INSERT INTO admin_permissions (code, label, category, description)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      label = excluded.label,
      category = excluded.category,
      description = excluded.description
  `)
  for (const p of PERMISSIONS_CATALOG) {
    insertPerm.run(p.code, p.label, p.category, p.description)
  }

  const insertRole = db.prepare(`
    INSERT INTO admin_roles (slug, name, description, is_system)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name,
      description = excluded.description
  `)
  const getRoleBySlug = db.prepare('SELECT id FROM admin_roles WHERE slug = ?')
  const countRolePerms = db.prepare('SELECT COUNT(*) AS cnt FROM role_permissions WHERE role_id = ?')
  const getPermByCode = db.prepare('SELECT id FROM admin_permissions WHERE code = ?')
  const insertRolePerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)')

  for (const roleDef of ROLE_DEFINITIONS) {
    insertRole.run(roleDef.slug, roleDef.name, roleDef.description, roleDef.isSystem ? 1 : 0)
    const roleRow = getRoleBySlug.get(roleDef.slug) as { id: number }
    const existingCount = (countRolePerms.get(roleRow.id) as { cnt: number }).cnt
    if (existingCount === 0 || roleDef.slug === 'super_admin') {
      for (const permCode of roleDef.permissions) {
        const permRow = getPermByCode.get(permCode) as { id: number } | undefined
        if (permRow) {
          insertRolePerm.run(roleRow.id, permRow.id)
        }
      }
    }
  }

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO website_settings (key, value_json)
    VALUES (?, ?)
  `)
  insertSetting.run('header_footer', JSON.stringify(INITIAL_HEADER_FOOTER))
  insertSetting.run('navigation_menus', JSON.stringify(INITIAL_NAVIGATION_MENUS))
  insertSetting.run('seo_defaults', JSON.stringify(INITIAL_SEO_DEFAULTS))
  insertSetting.run('site_general', JSON.stringify(INITIAL_SITE_GENERAL))

  const pageCount = (db.prepare('SELECT COUNT(*) AS cnt FROM website_pages').get() as { cnt: number }).cnt
  if (pageCount === 0) {
    const homeInsert = db.prepare(`
      INSERT INTO website_pages (
        title, slug, page_type, description, banner_image_url, status,
        meta_title, meta_description, meta_keywords, canonical_url,
        og_title, og_description, og_image, robots, published_at
      ) VALUES (?, ?, ?, ?, ?, 'published', ?, ?, ?, ?, ?, ?, ?, 'index, follow', datetime('now'))
    `).run(
      'Home — IT & Non-IT Staffing Services',
      'home',
      'system_home',
      'Primary landing page for SMRIKAAM WORKFORCE staffing and executive search services.',
      '/images/staffing/hero-interview.jpg',
      INITIAL_SEO_DEFAULTS.defaultMetaTitle,
      INITIAL_SEO_DEFAULTS.defaultMetaDescription,
      INITIAL_SEO_DEFAULTS.defaultKeywords,
      '/',
      INITIAL_SEO_DEFAULTS.defaultMetaTitle,
      INITIAL_SEO_DEFAULTS.defaultMetaDescription,
      INITIAL_SEO_DEFAULTS.defaultOgImage
    )
    const homePageId = Number(homeInsert.lastInsertRowid)
    const insertSection = db.prepare(`
      INSERT INTO page_sections (page_id, section_key, section_type, title, subtitle, content_json, sort_order, is_visible)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `)
    for (const s of INITIAL_HOME_SECTIONS) {
      insertSection.run(homePageId, s.sectionKey, s.sectionType, s.title, s.subtitle, JSON.stringify(s.content), s.sortOrder)
    }

    const careersInsert = db.prepare(`
      INSERT INTO website_pages (
        title, slug, page_type, description, banner_image_url, status,
        meta_title, meta_description, meta_keywords, canonical_url,
        og_title, og_description, og_image, robots, published_at
      ) VALUES (?, ?, ?, ?, ?, 'published', ?, ?, ?, ?, ?, ?, ?, 'index, follow', datetime('now'))
    `).run(
      'Careers & Job Opportunities',
      'careers',
      'system_careers',
      'Explore IT, engineering, manufacturing, finance & sales job opportunities in Coimbatore and across India.',
      '/images/staffing/careers-hero.jpg',
      'Careers & Job Opportunities in Coimbatore | SMRIKAAM WORKFORCE',
      'Explore IT, engineering, manufacturing, finance & sales job opportunities in Coimbatore and across India through SMRIKAAM WORKFORCE. Submit your resume today.',
      'careers Coimbatore, IT jobs Coimbatore, submit resume SMRIKAAM WORKFORCE',
      '/careers',
      'Careers & Job Opportunities in Coimbatore | SMRIKAAM WORKFORCE',
      'Explore IT, engineering, manufacturing, finance & sales job opportunities in Coimbatore and across India through SMRIKAAM WORKFORCE.',
      INITIAL_SEO_DEFAULTS.defaultOgImage
    )
    const careersPageId = Number(careersInsert.lastInsertRowid)
    insertSection.run(
      careersPageId,
      'careers_hero',
      'hero',
      'FIND THE RIGHT OPPORTUNITY FOR YOUR NEXT CAREER MOVE.',
      'Explore job opportunities across industries, roles and locations through SMRIKAAM WORKFORCE.',
      JSON.stringify({
        eyebrow: 'CAREERS',
        heading: 'FIND THE RIGHT OPPORTUNITY FOR YOUR NEXT CAREER MOVE.',
        description: 'Explore job opportunities across industries, roles and locations through SMRIKAAM WORKFORCE.',
        bannerImageUrl: '/images/staffing/careers-hero.jpg'
      }),
      1
    )
  }

  const servicesCount = (db.prepare('SELECT COUNT(*) AS cnt FROM services').get() as { cnt: number }).cnt
  if (servicesCount === 0) {
    const insertService = db.prepare(`
      INSERT INTO services (title, slug, service_type, short_description, full_description, image_url, target_url, features_json, status, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?)
    `)
    for (const svc of INITIAL_SERVICES) {
      insertService.run(
        svc.title,
        svc.slug,
        svc.serviceType,
        svc.shortDescription,
        svc.fullDescription,
        svc.imageUrl,
        svc.targetUrl,
        JSON.stringify(svc.features),
        svc.sortOrder
      )
    }
  }

  const catCount = (db.prepare('SELECT COUNT(*) AS cnt FROM blog_categories').get() as { cnt: number }).cnt
  if (catCount === 0) {
    const insertCat = db.prepare('INSERT INTO blog_categories (name, slug, description) VALUES (?, ?, ?)')
    for (const c of BLOG_CATEGORIES) {
      insertCat.run(c.name, c.slug, c.description)
    }
  }

  // Seed real taxonomy job categories (NO mock jobs!)
  const jobCatCount = (db.prepare('SELECT COUNT(*) AS cnt FROM job_categories').get() as { cnt: number }).cnt
  if (jobCatCount === 0) {
    const insertJobCat = db.prepare('INSERT OR IGNORE INTO job_categories (name, slug, description) VALUES (?, ?, ?)')
    const JOB_CATEGORIES = [
      { name: 'Software Engineering', slug: 'software-engineering', description: 'Full-stack, backend, frontend, and mobile roles' },
      { name: 'AI & Machine Learning', slug: 'ai-machine-learning', description: 'Generative AI, LLMs, computer vision, and MLOps' },
      { name: 'Data Engineering & Analytics', slug: 'data-engineering-analytics', description: 'Data platforms, Spark, Kafka, Snowflake, and BI' },
      { name: 'Cloud & DevOps', slug: 'cloud-devops', description: 'AWS, Azure, Kubernetes, Terraform, and SRE' },
      { name: 'Cybersecurity', slug: 'cybersecurity', description: 'AppSec, CloudSec, SOC, and IAM' },
      { name: 'IoT & Industrial Engineering', slug: 'iot-industrial-engineering', description: 'IIoT, embedded systems, SCADA/PLC, and manufacturing' },
      { name: 'Executive Leadership', slug: 'executive-leadership', description: 'CTO, VP Engineering, Director, and CXO roles' },
      { name: 'Finance, HR & Operations', slug: 'finance-hr-operations', description: 'Non-technology enterprise business functions' }
    ]
    for (const jc of JOB_CATEGORIES) {
      insertJobCat.run(jc.name, jc.slug, jc.description)
    }
  }

  const adminCount = (db.prepare('SELECT COUNT(*) AS cnt FROM admin_users').get() as { cnt: number }).cnt
  const initEmail = (process.env.ADMIN_INITIAL_EMAIL || '').trim().toLowerCase()
  const initPassword = process.env.ADMIN_INITIAL_PASSWORD || ''
  const initName = (process.env.ADMIN_INITIAL_NAME || 'Super Administrator').trim()

  if (adminCount === 0 && initEmail && initPassword) {
    const pwErr = validatePasswordStrength(initPassword)
    if (pwErr) {
      console.warn(`[CMS Bootstrap] ADMIN_INITIAL_PASSWORD rejected: ${pwErr}`)
    } else {
      const superRole = getRoleBySlug.get('super_admin') as { id: number }
      const pwHash = await hashPassword(initPassword)
      db.prepare(`
        INSERT INTO admin_users (full_name, email, password_hash, role_id, job_title, is_active)
        VALUES (?, ?, ?, ?, 'Super Administrator', 1)
      `).run(initName, initEmail, pwHash, superRole.id)
      console.log(`[CMS Bootstrap] Created initial Super Admin from environment configuration (${initEmail}).`)
    }
  }
}
