import { useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { apiGet, type AuthState } from '../api'
import { LocaleContext, type LocaleContextValue } from './context'
import { applyLocale, browserLanguage, DEFAULT_LOCALE, translate } from './core'
import type { Language, Locale } from './types'

/**
 * Active locale: `/api/settings` `locale` once logged in; before that the language of `/api/auth/state` (or, on
 * first run, the picker / browser language). Shares the ['auth'] and ['settings'] queries with the pages, so a
 * setQueryData on either switches the whole app at once.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const auth = useQuery({ queryKey: ['auth'], queryFn: () => apiGet<AuthState>('/api/auth/state') })
  const loggedIn = auth.data?.logged_in === true
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiGet<{ locale?: Partial<Locale> }>('/api/settings'),
    enabled: loggedIn,
  })
  const [preview, setPreview] = useState<Language | null>(null)

  const stored = loggedIn ? settings.data?.locale : undefined
  const firstRun = auth.data != null && !auth.data.configured
  const language: Language =
    stored?.language ?? (loggedIn ? undefined : preview) ?? (firstRun ? browserLanguage() : auth.data?.language) ?? DEFAULT_LOCALE.language
  const { date_format, units, currency } = { ...DEFAULT_LOCALE, ...stored }

  const value = useMemo<LocaleContextValue>(() => {
    const locale: Locale = { language, date_format, units, currency }
    applyLocale(locale) // before the children render, so plain format helpers already see it
    return { locale, t: (key, params) => translate(key, params), setPreviewLanguage: setPreview }
  }, [language, date_format, units, currency])

  return <LocaleContext value={value}>{children}</LocaleContext>
}
