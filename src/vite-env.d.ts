/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SITE_URL?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_GOOGLE_SITE_VERIFICATION?: string
  readonly VITE_GTM_ID?: string
  readonly VITE_GA4_MEASUREMENT_ID?: string
  readonly VITE_CRM_BASE_URL?: string
  readonly VITE_FORM_ENDPOINT?: string
  readonly VITE_CAREERS_ENDPOINT?: string
  readonly VITE_CAREERS_JOBS_ENDPOINT?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
