#!/usr/bin/env node
/**
 * SMRIKAAM WORKFORCE — Safe Pre-Deployment Environment Variable Check
 *
 * Checks presence and basic format of required production backend variables
 * WITHOUT ever printing secret values, tokens, passwords, or connection strings.
 *
 * Usage:
 *   node backend/scripts/check-prod-env.mjs
 *
 * Exits with code 0 when all required checks pass, or code 1 if any blocker is missing.
 */

const env = process.env

const checks = []
function check(name, ok, note) {
  checks.push({ name, status: ok ? 'OK' : 'MISSING/INVALID', note })
}

function isPresent(name) {
  return typeof env[name] === 'string' && env[name].trim().length > 0
}

// Core runtime & database
check('NODE_ENV', env.NODE_ENV === 'production', 'Expected "production"')
check('DATABASE_URL', isPresent('DATABASE_URL') && /^postgres(ql)?:\/\//i.test(env.DATABASE_URL.trim()), 'Must be a valid postgresql:// URL (value redacted)')
check('SESSION_SECRET', isPresent('SESSION_SECRET') && env.SESSION_SECRET.trim().length >= 32, 'Must be present and >= 32 chars (value redacted)')
check('FRONTEND_URL', isPresent('FRONTEND_URL') && /^https:\/\//i.test(env.FRONTEND_URL.trim()), 'Expected HTTPS frontend origin')
check('CORS_ALLOWED_ORIGINS', isPresent('CORS_ALLOWED_ORIGINS') && !env.CORS_ALLOWED_ORIGINS.includes('*'), 'Comma-separated allowlist; wildcard "*" forbidden')

// Cookie & session policy
const sameSite = (env.COOKIE_SAME_SITE || 'Lax').trim()
check('COOKIE_SAME_SITE', ['Lax', 'Strict', 'None'].includes(sameSite), 'Use Lax for api.smrikaamworkforce.com, None for cross-site *.onrender.com')

// Storage contract
const driver = (env.STORAGE_DRIVER || '').trim().toLowerCase()
check('STORAGE_DRIVER', ['r2', 's3_compatible', 'local'].includes(driver), 'Production should use "r2" (local disk on Render free tier is ephemeral)')

if (driver === 'r2' || driver === 's3_compatible') {
  check('R2_ACCOUNT_ID', isPresent('R2_ACCOUNT_ID'), 'Required by R2StorageAdapter (backend does NOT read R2_ENDPOINT)')
  check('R2_BUCKET_NAME', isPresent('R2_BUCKET_NAME'), 'Private R2 bucket name')
  check('R2_ACCESS_KEY_ID', isPresent('R2_ACCESS_KEY_ID'), 'Presence check only (value redacted)')
  check('R2_SECRET_ACCESS_KEY', isPresent('R2_SECRET_ACCESS_KEY'), 'Presence check only (value redacted)')
} else if (driver === 'local') {
  check('STORAGE_PERSISTENCE_WARNING', false, 'STORAGE_DRIVER=local is ephemeral on Render free Docker instances')
}

// Optional Frappe CRM integration
const frappeEnabled = (env.FRAPPE_SYNC_ENABLED || 'false').trim().toLowerCase() === 'true'
if (frappeEnabled) {
  check('FRAPPE_CRM_BASE_URL', isPresent('FRAPPE_CRM_BASE_URL'), 'Required when FRAPPE_SYNC_ENABLED=true')
  check('FRAPPE_API_KEY', isPresent('FRAPPE_API_KEY'), 'Presence check only (value redacted)')
  check('FRAPPE_API_SECRET', isPresent('FRAPPE_API_SECRET'), 'Presence check only (value redacted)')
}

let failed = 0
for (const c of checks) {
  if (c.status !== 'OK') failed++
  console.log(`[${c.status}] ${c.name} — ${c.note}`)
}

if (failed > 0) {
  console.log(`\nRESULT: FAIL (${failed} blocker(s) found). Do NOT deploy until resolved.`)
  process.exit(1)
}
console.log('\nRESULT: PASS (all required environment variables present; no secret values printed).')
