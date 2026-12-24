import React, { createContext, useContext, useEffect, useState } from 'react'
import { apiUrl } from './apiUrl'
import type { PublicBootstrapData } from './types'

interface PublicCmsContextValue {
  data: PublicBootstrapData | null
  loading: boolean
  refresh: () => Promise<void>
}

const PublicCmsContext = createContext<PublicCmsContextValue>({
  data: null,
  loading: false,
  refresh: async () => {}
})

export function PublicCmsProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<PublicBootstrapData | null>(null)
  const [loading, setLoading] = useState(false)

  const refresh = async () => {
    if (typeof window === 'undefined') return
    // Do not fetch public bootstrap on /admin routes
    if (window.location.pathname.startsWith('/admin')) return
    setLoading(true)
    try {
      const res = await fetch(apiUrl('/api/public/bootstrap'), {
        headers: { Accept: 'application/json' },
        cache: 'no-cache'
      })
      if (res.ok) {
        const json = (await res.json()) as PublicBootstrapData
        setData(json)
      }
    } catch {
      // Graceful fallback to built-in static content during offline/static hosting
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  return (
    <PublicCmsContext.Provider value={{ data, loading, refresh }}>
      {children}
    </PublicCmsContext.Provider>
  )
}

export function usePublicCms(): PublicCmsContextValue {
  return useContext(PublicCmsContext)
}
