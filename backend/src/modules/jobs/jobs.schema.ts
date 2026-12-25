import { z } from 'zod'

export const JobStatusSchema = z.enum(['draft', 'pending_approval', 'published', 'closed', 'archived'])

/**
 * Coerces empty strings / whitespace-only strings to `null`.
 */
const emptyToNull = (val: unknown) => {
  if (val === '' || val === undefined) return null
  if (typeof val === 'string' && !val.trim()) return null
  return val
}

/**
 * Coerces numeric strings or numbers to finite numbers, and empty strings to `null`.
 */
const optionalNullableNumber = z.preprocess(
  (val) => {
    if (val === '' || val === null || val === undefined) return null
    if (typeof val === 'string') {
      const trimmed = val.trim()
      if (!trimmed) return null
      const num = Number(trimmed)
      return Number.isNaN(num) ? val : num
    }
    return val
  },
  z.number().finite().nonnegative().nullable().optional()
)

const optionalExperience = (fallback: number) =>
  z.preprocess(
    (val) => {
      if (val === '' || val === null || val === undefined) return undefined
      if (typeof val === 'string') {
        const trimmed = val.trim()
        if (!trimmed) return undefined
        const num = Number(trimmed)
        return Number.isNaN(num) ? val : num
      }
      return val
    },
    z.number().finite().min(0, 'Experience cannot be negative.').max(100, 'Experience cannot exceed 100 years.').optional().default(fallback)
  )

const optionalInt = (fallback: number, min = 0) =>
  z.preprocess(
    (val) => {
      if (val === '' || val === null || val === undefined) return undefined
      if (typeof val === 'string') {
        const trimmed = val.trim()
        if (!trimmed) return undefined
        const num = Number(trimmed)
        return Number.isNaN(num) ? val : num
      }
      return val
    },
    z.number().int().min(min).max(1000).optional().default(fallback)
  )

/**
 * Accepts either a string[] (canonical API) or a string (newline/comma text from admin forms)
 * and normalizes it to a clean string[] without empty entries.
 */
const stringListField = z
  .union([z.array(z.string()), z.string(), z.null(), z.undefined()])
  .transform((val): string[] => {
    if (Array.isArray(val)) {
      return val.map((item) => item.trim()).filter(Boolean)
    }
    if (typeof val === 'string') {
      return val
        .split(/\r?\n/)
        .map((line) => line.replace(/^[-•*]\s*/, '').trim())
        .filter(Boolean)
    }
    return []
  })

const skillsListField = z
  .union([z.array(z.string()), z.string(), z.null(), z.undefined()])
  .transform((val): string[] => {
    if (Array.isArray(val)) {
      return val.map((item) => item.trim()).filter(Boolean)
    }
    if (typeof val === 'string') {
      return val
        .split(/[,\r\n]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    }
    return []
  })

const RawJobObjectSchema = z.object({
  title: z.string().trim().min(2, 'Position title must be at least 2 characters.').max(200),
  slug: z.preprocess(
    (val) => (typeof val === 'string' && !val.trim() ? undefined : val),
    z.string().trim().max(160).optional()
  ),
  jobRefId: z.string().trim().max(64).optional().default(''),
  categoryId: z.preprocess(emptyToNull, z.string().uuid('Category ID must be a valid UUID.').nullable().optional()),

  // Function / Department aliases
  department: z.string().trim().max(120).optional(),
  jobFunction: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(120).optional().default(''),

  // Location
  location: z.string().trim().max(160).optional().default(''),
  country: z.string().trim().max(120).optional().default('India'),
  employmentType: z.string().trim().max(80).optional().default('Full-time'),
  workMode: z.string().trim().max(60).optional().default(''),
  shift: z.string().trim().max(80).optional().default(''),

  // Experience
  experience: z.string().trim().max(80).optional(),
  experienceMin: optionalExperience(0),
  experienceMax: optionalExperience(0),

  // Compensation (genuinely optional)
  salaryMin: optionalNullableNumber,
  salaryMax: optionalNullableNumber,
  salaryCurrency: z.string().trim().max(12).optional().default('INR'),

  // Description & Skills aliases
  description: z.string().trim().optional(),
  summary: z.string().trim().optional(),
  descriptionHtml: z.string().optional().default(''),
  responsibilities: stringListField.optional(),
  requirements: skillsListField.optional(),
  skills: skillsListField.optional(),
  qualifications: z.string().trim().optional().default(''),
  benefits: stringListField.optional(),

  // Logistics & Metadata
  openingsCount: optionalInt(1, 1),
  applicationDeadline: z.preprocess(
    emptyToNull,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Application deadline must use YYYY-MM-DD format.').nullable().optional()
  ),
  deadline: z.preprocess(
    emptyToNull,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Application deadline must use YYYY-MM-DD format.').nullable().optional()
  ),
  clientName: z.string().trim().max(200).optional().default(''),
  isClientConfidential: z.boolean().optional().default(true),
  isFeatured: z.boolean().optional().default(false),
  seoTitle: z.string().trim().max(200).optional().default(''),
  seoDescription: z.string().trim().max(500).optional().default(''),

  status: JobStatusSchema.optional().default('draft')
})

function formatExperienceLabel(min: number, max: number): string {
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(1))))
  if (min === 0.5 && max === 0.5) return '6 Months'
  if (min > 0 && max > 0) return min === max ? `${fmt(min)} Year${min === 1 ? '' : 's'}` : `${fmt(min)}–${fmt(max)} Years`
  if (min === 0.5) return '6+ Months'
  if (min > 0) return `${fmt(min)}+ Years`
  if (max === 0.5) return '0–6 Months'
  if (max > 0) return `0–${fmt(max)} Years`
  return ''
}

export const CreateJobSchema = RawJobObjectSchema.superRefine((data, ctx) => {
  if (data.experienceMax > 0 && data.experienceMax < data.experienceMin) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['experienceMax'],
      message: 'Maximum experience cannot be less than minimum experience.'
    })
  }
  if (data.salaryMin !== null && data.salaryMin !== undefined && data.salaryMax !== null && data.salaryMax !== undefined) {
    if (data.salaryMax < data.salaryMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['salaryMax'],
        message: 'Maximum salary cannot be less than minimum salary.'
      })
    }
  }
}).transform((data) => {
  const department = (data.department || data.jobFunction || '').trim()
  const description = (data.description || data.summary || '').trim()
  const summary = (data.summary || data.description || '').trim()
  const requirements = (data.requirements && data.requirements.length > 0 ? data.requirements : data.skills) || []
  const responsibilities = data.responsibilities || []
  const benefits = data.benefits || []
  const experience = (data.experience || formatExperienceLabel(data.experienceMin, data.experienceMax)).trim()
  const applicationDeadline = data.applicationDeadline ?? data.deadline ?? null

  return {
    title: data.title,
    slug: data.slug,
    jobRefId: data.jobRefId.toUpperCase(),
    categoryId: data.categoryId ?? null,
    department,
    industry: data.industry || department,
    location: data.location,
    country: data.country || 'India',
    employmentType: data.employmentType || 'Full-time',
    workMode: data.workMode || '',
    shift: data.shift || '',
    experience,
    experienceMin: data.experienceMin,
    experienceMax: data.experienceMax,
    salaryMin: data.salaryMin ?? null,
    salaryMax: data.salaryMax ?? null,
    salaryCurrency: data.salaryCurrency || 'INR',
    description,
    summary,
    descriptionHtml: data.descriptionHtml || '',
    responsibilities,
    requirements,
    qualifications: data.qualifications || '',
    benefits,
    openingsCount: Math.max(1, data.openingsCount || 1),
    applicationDeadline,
    clientName: data.clientName || '',
    isClientConfidential: data.isClientConfidential ?? true,
    isFeatured: data.isFeatured ?? false,
    seoTitle: data.seoTitle || '',
    seoDescription: data.seoDescription || '',
    status: data.status
  }
})

export const UpdateJobSchema = RawJobObjectSchema.partial()
  .superRefine((data, ctx) => {
    if (
      data.experienceMin !== undefined &&
      data.experienceMax !== undefined &&
      data.experienceMax > 0 &&
      data.experienceMax < data.experienceMin
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['experienceMax'],
        message: 'Maximum experience cannot be less than minimum experience.'
      })
    }
    if (data.salaryMin !== null && data.salaryMin !== undefined && data.salaryMax !== null && data.salaryMax !== undefined) {
      if (data.salaryMax < data.salaryMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['salaryMax'],
          message: 'Maximum salary cannot be less than minimum salary.'
        })
      }
    }
  })
  .transform((data) => {
    const out: Record<string, unknown> = {}
    if (data.title !== undefined) out.title = data.title
    if (data.slug !== undefined) out.slug = data.slug
    if (data.jobRefId !== undefined) out.jobRefId = data.jobRefId.toUpperCase()
    if (data.categoryId !== undefined) out.categoryId = data.categoryId
    if (data.department !== undefined || data.jobFunction !== undefined) {
      out.department = (data.department ?? data.jobFunction ?? '').trim()
    }
    if (data.industry !== undefined) out.industry = data.industry
    if (data.location !== undefined) out.location = data.location
    if (data.country !== undefined) out.country = data.country
    if (data.employmentType !== undefined) out.employmentType = data.employmentType
    if (data.workMode !== undefined) out.workMode = data.workMode
    if (data.shift !== undefined) out.shift = data.shift
    if (data.experience !== undefined) out.experience = data.experience
    if (data.experienceMin !== undefined) out.experienceMin = data.experienceMin
    if (data.experienceMax !== undefined) out.experienceMax = data.experienceMax
    if (data.experience === undefined && (data.experienceMin !== undefined || data.experienceMax !== undefined)) {
      const label = formatExperienceLabel(data.experienceMin ?? 0, data.experienceMax ?? 0)
      if (label) out.experience = label
    }
    if (data.salaryMin !== undefined) out.salaryMin = data.salaryMin
    if (data.salaryMax !== undefined) out.salaryMax = data.salaryMax
    if (data.salaryCurrency !== undefined) out.salaryCurrency = data.salaryCurrency
    if (data.description !== undefined || data.summary !== undefined) {
      out.description = (data.description ?? data.summary ?? '').trim()
      out.summary = (data.summary ?? data.description ?? '').trim()
    }
    if (data.descriptionHtml !== undefined) out.descriptionHtml = data.descriptionHtml
    if (data.responsibilities !== undefined) out.responsibilities = data.responsibilities
    if (data.requirements !== undefined || data.skills !== undefined) {
      out.requirements = data.requirements !== undefined ? data.requirements : data.skills
    }
    if (data.qualifications !== undefined) out.qualifications = data.qualifications
    if (data.benefits !== undefined) out.benefits = data.benefits
    if (data.openingsCount !== undefined) out.openingsCount = Math.max(1, data.openingsCount)
    if (data.applicationDeadline !== undefined || data.deadline !== undefined) {
      out.applicationDeadline = data.applicationDeadline ?? data.deadline ?? null
    }
    if (data.clientName !== undefined) out.clientName = data.clientName
    if (data.isClientConfidential !== undefined) out.isClientConfidential = data.isClientConfidential
    if (data.isFeatured !== undefined) out.isFeatured = data.isFeatured
    if (data.seoTitle !== undefined) out.seoTitle = data.seoTitle
    if (data.seoDescription !== undefined) out.seoDescription = data.seoDescription
    if (data.status !== undefined) out.status = data.status
    return out
  })

export const JobPublishSchema = z.object({
  status: JobStatusSchema
})
