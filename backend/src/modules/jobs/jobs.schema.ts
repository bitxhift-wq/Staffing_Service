import { z } from 'zod'

export const JobStatusSchema = z.enum(['draft', 'published', 'closed', 'archived'])

export const CreateJobSchema = z.object({
  title: z.string().trim().min(2).max(200),
  slug: z.string().trim().max(160).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  department: z.string().trim().max(120).optional().default(''),
  location: z.string().trim().max(160).optional().default(''),
  employmentType: z.string().trim().max(80).optional().default('Full-time'),
  experience: z.string().trim().max(80).optional().default(''),
  description: z.string().trim().optional().default(''),
  responsibilities: z.array(z.string().trim()).optional().default([]),
  requirements: z.array(z.string().trim()).optional().default([]),
  benefits: z.array(z.string().trim()).optional().default([]),
  applicationDeadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: JobStatusSchema.optional().default('draft')
})

export const UpdateJobSchema = CreateJobSchema.partial()

export const JobPublishSchema = z.object({
  status: z.enum(['draft', 'published', 'closed', 'archived'])
})
