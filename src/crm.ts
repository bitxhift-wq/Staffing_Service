export const TALENT_SHORTLIST_SOURCE_ID = 'src_smrikaam_workforce_d0d29a'
export const TALENT_SHORTLIST_WORKFLOW = 'talent_enquiry'
export const CAREERS_SOURCE_ID = 'src_talento_partner_portal_7def62'
export const CAREERS_WORKFLOW = 'candidate_application'

const TALENT_SHORTLIST_PATH = '/api/method/crm.api.booking_hub.submit_talent_enquiry'
const CANDIDATE_APPLICATION_PATH = '/api/method/crm.api.candidate_application.submit_application'

export interface TalentShortlistInput {
  fullName: string
  companyName: string
  email: string
  phone: string
  hiringModel: string
  requiredSkills: string
  positions: string
  details: string
}

export interface TalentShortlistPayload {
  customer_name: string
  company_name: string
  email: string
  phone: string
  hiring_requirement: string
  skills: string
  positions: string
  message: string
  source_website: string
  page_url: string
  source_id: string
}

export interface CandidateApplicationInput {
  fullName: string
  email: string
  phone: string
  currentLocation: string
  preferredFunction: string
  preferredIndustry: string
  experience: string
  additionalInfo: string
  applyingJob: string
}

export interface CrmEnvConfig {
  VITE_CRM_BASE_URL?: string
  VITE_FORM_ENDPOINT?: string
  VITE_CAREERS_ENDPOINT?: string
}

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function getTalentShortlistEndpoint(env: CrmEnvConfig): string {
  const explicit = (env.VITE_FORM_ENDPOINT || '').trim()
  if (explicit) return explicit
  const base = trimSlash(env.VITE_CRM_BASE_URL || '')
  return base ? `${base}${TALENT_SHORTLIST_PATH}` : ''
}

export function getCandidateApplicationEndpoint(env: CrmEnvConfig): string {
  const explicit = (env.VITE_CAREERS_ENDPOINT || '').trim()
  if (explicit) return explicit
  const base = trimSlash(env.VITE_CRM_BASE_URL || '')
  return base ? `${base}${CANDIDATE_APPLICATION_PATH}` : ''
}

export function buildTalentShortlistPayload(
  input: TalentShortlistInput,
  context: { sourceWebsite: string; pageUrl: string }
): TalentShortlistPayload {
  return {
    customer_name: input.fullName.trim(),
    company_name: input.companyName.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    hiring_requirement: input.hiringModel.trim(),
    skills: input.requiredSkills.trim(),
    positions: input.positions.trim(),
    message: input.details.trim(),
    source_website: context.sourceWebsite,
    page_url: context.pageUrl,
    source_id: TALENT_SHORTLIST_SOURCE_ID
  }
}

export function buildCandidateApplicationFields(
  input: CandidateApplicationInput,
  context: { sourceWebsite: string }
): Record<string, string> {
  const infoParts: string[] = []
  if (input.applyingJob.trim()) {
    infoParts.push(`Applying for: ${input.applyingJob.trim()}`)
  }
  if (input.additionalInfo.trim()) {
    infoParts.push(input.additionalInfo.trim())
  }
  const additionalInformation = infoParts.join('\n\n').slice(0, 2000)

  const fields: Record<string, string> = {
    applicant_name: input.fullName.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    current_location: input.currentLocation.trim(),
    preferred_job_function: input.preferredFunction.trim(),
    preferred_industry: input.preferredIndustry.trim(),
    experience: input.experience.trim(),
    source_website: context.sourceWebsite
  }

  if (additionalInformation) {
    fields.additional_information = additionalInformation
  }

  return fields
}

export function buildCandidateApplicationFormData(
  input: CandidateApplicationInput,
  resumeFile: File,
  context: { sourceWebsite: string }
): FormData {
  const fd = new FormData()
  const fields = buildCandidateApplicationFields(input, context)
  for (const [key, value] of Object.entries(fields)) {
    fd.append(key, value)
  }
  fd.append('resume', resumeFile)
  return fd
}

export interface ParsedCrmResponse {
  ok: boolean
  message: string
  errorCode?: string
  referenceId?: string
}

export function parseFrappeCrmResponse(statusCode: number, rawBody: string): ParsedCrmResponse {
  let parsed: Record<string, unknown> | null = null
  if (rawBody) {
    try {
      const json = JSON.parse(rawBody)
      if (json && typeof json === 'object') {
        parsed = json as Record<string, unknown>
      }
    } catch {
      parsed = null
    }
  }

  const inner =
    parsed && parsed.message && typeof parsed.message === 'object'
      ? (parsed.message as Record<string, unknown>)
      : parsed

  const innerStatus = typeof inner?.status === 'string' ? inner.status : undefined
  const innerMessage = typeof inner?.message === 'string' ? inner.message : ''
  const errorCode = typeof inner?.error_code === 'string' ? inner.error_code : undefined
  const referenceId =
    typeof inner?.booking_reference === 'string'
      ? inner.booking_reference
      : typeof inner?.application_id === 'string'
        ? inner.application_id
        : undefined

  const isHttpSuccess = statusCode >= 200 && statusCode < 300
  const isApiSuccess = isHttpSuccess && innerStatus !== 'error'

  if (isApiSuccess) {
    return {
      ok: true,
      message: innerMessage || 'Submitted successfully.',
      referenceId
    }
  }

  return {
    ok: false,
    message: innerMessage || `Request failed (status ${statusCode || 'network error'}). Please try again.`,
    errorCode
  }
}
