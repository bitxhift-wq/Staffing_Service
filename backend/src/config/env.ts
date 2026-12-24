import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { z } from 'zod'

// Load backend/.env reliably regardless of process.cwd() without overriding explicit env vars
const __envDir = path.dirname(fileURLToPath(import.meta.url))
const __backendEnvPath = path.resolve(
  __envDir,
  __envDir.split(path.sep).includes('dist') ? '../../../.env' : '../../.env'
)
dotenv.config({ path: __backendEnvPath })

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),

  DATABASE_URL: z.string().optional().default(''),
  DB_POOL_MAX: z.coerce.number().int().positive().max(100).default(10),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(30_000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  DB_SSL: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),

  FRONTEND_URL: z.string().url().default('https://www.smrikaamworkforce.com'),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default('https://smrikaamworkforce.com,https://www.smrikaamworkforce.com'),

  SESSION_SECRET: z.string().optional().default(''),
  SESSION_COOKIE_NAME: z.string().min(3).default('smrikaam_session'),
  SESSION_TTL_HOURS: z.coerce.number().positive().max(720).default(12),
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SAME_SITE: z.enum(['Lax', 'Strict', 'None']).default('Lax'),

  STORAGE_DRIVER: z.enum(['local', 'r2', 's3_compatible']).default('local'),
  LOCAL_MEDIA_DIR: z.string().default('./storage/media'),
  LOCAL_RESUMES_DIR: z.string().default('./storage/resumes'),
  MAX_RESUME_BYTES: z.coerce.number().int().positive().default(4 * 1024 * 1024),
  MAX_MEDIA_BYTES: z.coerce.number().int().positive().default(4 * 1024 * 1024),

  // Cloudflare R2 (S3-compatible object storage — production)
  R2_ACCOUNT_ID: z.string().optional().default(''),
  R2_ACCESS_KEY_ID: z.string().optional().default(''),
  R2_SECRET_ACCESS_KEY: z.string().optional().default(''),
  R2_BUCKET_NAME: z.string().optional().default(''),
  R2_PUBLIC_BASE_URL: z.string().optional().default(''),

  // Frappe CRM Integration (server-only — NEVER expose via VITE_*)
  FRAPPE_CRM_BASE_URL: z.string().optional().default(''),
  FRAPPE_API_KEY: z.string().optional().default(''),
  FRAPPE_API_SECRET: z.string().optional().default(''),
  FRAPPE_CANDIDATE_APP_PATH: z
    .string()
    .default('/api/method/crm.api.candidate_application.submit_application'),
  FRAPPE_SYNC_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  FRAPPE_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(15_000),

  BOOTSTRAP_ADMIN_NAME: z.string().optional().default(''),
  BOOTSTRAP_ADMIN_EMAIL: z.string().optional().default(''),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional().default('')
})

export type AppEnv = z.infer<typeof EnvSchema> & {
  allowedOrigins: string[]
  isProduction: boolean
  isTest: boolean
  useSsl: boolean
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = EnvSchema.parse(source)
  const isProduction = parsed.NODE_ENV === 'production'
  const isTest = parsed.NODE_ENV === 'test'

  const allowedOrigins = parsed.CORS_ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)

  if (!isProduction) {
    for (const devOrigin of ['http://127.0.0.1:5173', 'http://localhost:5173']) {
      if (!allowedOrigins.includes(devOrigin)) allowedOrigins.push(devOrigin)
    }
  }

  // Enable SSL automatically for Neon / production URLs unless explicitly disabled
  const useSsl =
    parsed.DB_SSL !== undefined
      ? parsed.DB_SSL
      : isProduction || /neon\.tech|sslmode=require/i.test(parsed.DATABASE_URL)

  return {
    ...parsed,
    allowedOrigins,
    isProduction,
    isTest,
    useSsl
  }
}

export const env: AppEnv = loadEnv()
