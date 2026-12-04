import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TALENT_SHORTLIST_SOURCE_ID,
  buildCandidateApplicationFields,
  buildCandidateApplicationFormData,
  buildTalentShortlistPayload,
  getCandidateApplicationEndpoint,
  getTalentShortlistEndpoint,
  parseFrappeCrmResponse
} from '../src/crm.ts'

test('endpoint resolution uses local CRM base URL and respects explicit overrides', () => {
  assert.equal(
    getTalentShortlistEndpoint({ VITE_CRM_BASE_URL: 'http://crm.localhost:8000/' }),
    'http://crm.localhost:8000/api/method/crm.api.booking_hub.submit_talent_enquiry'
  )
  assert.equal(
    getCandidateApplicationEndpoint({ VITE_CRM_BASE_URL: 'http://crm.localhost:8000' }),
    'http://crm.localhost:8000/api/method/crm.api.candidate_application.submit_application'
  )
  assert.equal(
    getTalentShortlistEndpoint({
      VITE_CRM_BASE_URL: 'http://crm.localhost:8000',
      VITE_FORM_ENDPOINT: 'http://crm.localhost:8000/custom'
    }),
    'http://crm.localhost:8000/custom'
  )
  assert.equal(getTalentShortlistEndpoint({}), '')
  assert.equal(getCandidateApplicationEndpoint({}), '')
})

test('buildTalentShortlistPayload maps form fields to Frappe Booking Hub contract', () => {
  const payload = buildTalentShortlistPayload(
    {
      fullName: '  Anand Sundaram ',
      companyName: ' Acme Tech ',
      email: 'anand@acme.com',
      phone: '+91 98765 43210',
      hiringModel: 'Permanent Placement',
      requiredSkills: 'React, Node.js',
      positions: '3-5',
      details: 'Need senior engineers'
    },
    {
      sourceWebsite: 'http://127.0.0.1:5173/',
      pageUrl: 'http://127.0.0.1:5173/#contact'
    }
  )

  assert.deepEqual(payload, {
    customer_name: 'Anand Sundaram',
    company_name: 'Acme Tech',
    email: 'anand@acme.com',
    phone: '+91 98765 43210',
    hiring_requirement: 'Permanent Placement',
    skills: 'React, Node.js',
    positions: '3-5',
    message: 'Need senior engineers',
    source_website: 'http://127.0.0.1:5173/',
    page_url: 'http://127.0.0.1:5173/#contact',
    source_id: TALENT_SHORTLIST_SOURCE_ID
  })
})

test('buildCandidateApplicationFields and FormData map careers fields and resume', () => {
  const fields = buildCandidateApplicationFields(
    {
      fullName: ' Karthik Raja ',
      email: 'karthik@example.com',
      phone: '+91 98765 43210',
      currentLocation: 'Coimbatore',
      preferredFunction: 'Engineering & Technical',
      preferredIndustry: 'IT & Technology',
      experience: '4 Years',
      additionalInfo: 'Immediate joiner',
      applyingJob: 'Senior Python Developer'
    },
    { sourceWebsite: 'http://127.0.0.1:5173/careers' }
  )

  assert.deepEqual(fields, {
    applicant_name: 'Karthik Raja',
    email: 'karthik@example.com',
    phone: '+91 98765 43210',
    current_location: 'Coimbatore',
    preferred_job_function: 'Engineering & Technical',
    preferred_industry: 'IT & Technology',
    experience: '4 Years',
    source_website: 'http://127.0.0.1:5173/careers',
    additional_information: 'Applying for: Senior Python Developer\n\nImmediate joiner'
  })

  const file = new File(['%PDF-1.4 test'], 'resume.pdf', { type: 'application/pdf' })
  const fd = buildCandidateApplicationFormData(
    {
      fullName: 'Karthik Raja',
      email: 'karthik@example.com',
      phone: '+91 98765 43210',
      currentLocation: 'Coimbatore',
      preferredFunction: 'Engineering & Technical',
      preferredIndustry: 'IT & Technology',
      experience: '4 Years',
      additionalInfo: '',
      applyingJob: ''
    },
    file,
    { sourceWebsite: 'http://127.0.0.1:5173/careers' }
  )

  assert.equal(fd.get('applicant_name'), 'Karthik Raja')
  assert.equal(fd.get('additional_information'), null)
  assert.equal((fd.get('resume') as File).name, 'resume.pdf')
})

test('parseFrappeCrmResponse handles success, Frappe error payloads, and network/non-JSON errors', () => {
  const okShortlist = parseFrappeCrmResponse(
    200,
    JSON.stringify({
      message: {
        status: 'success',
        message: 'Talent Shortlist enquiry submitted successfully.',
        booking_reference: 'BK-WRK-202612031418-A1B2C3'
      }
    })
  )
  assert.equal(okShortlist.ok, true)
  assert.equal(okShortlist.referenceId, 'BK-WRK-202612031418-A1B2C3')

  const okCareers = parseFrappeCrmResponse(
    200,
    JSON.stringify({
      message: {
        status: 'success',
        message: 'Your application has been submitted successfully.',
        application_id: 'APP-2026-00029'
      }
    })
  )
  assert.equal(okCareers.ok, true)
  assert.equal(okCareers.referenceId, 'APP-2026-00029')

  const apiErr = parseFrappeCrmResponse(
    409,
    JSON.stringify({
      message: {
        status: 'error',
        error_code: 'DUPLICATE_SUBMISSION',
        message: 'A duplicate enquiry was recently received.'
      }
    })
  )
  assert.equal(apiErr.ok, false)
  assert.equal(apiErr.errorCode, 'DUPLICATE_SUBMISSION')
  assert.equal(apiErr.message, 'A duplicate enquiry was recently received.')

  const bodyErrOn200 = parseFrappeCrmResponse(
    200,
    JSON.stringify({
      message: {
        status: 'error',
        error_code: 'DOMAIN_MISMATCH',
        message: 'Request origin does not match.'
      }
    })
  )
  assert.equal(bodyErrOn200.ok, false)
  assert.equal(bodyErrOn200.errorCode, 'DOMAIN_MISMATCH')

  const nonJsonErr = parseFrappeCrmResponse(502, 'Bad Gateway')
  assert.equal(nonJsonErr.ok, false)
  assert.match(nonJsonErr.message, /status 502/)
})
