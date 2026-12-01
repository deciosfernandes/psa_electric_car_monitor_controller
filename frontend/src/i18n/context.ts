import { createContext, useContext } from 'react'
import { DEFAULT_LOCALE, translate, type TFunction } from './core'
import type { Language, Locale } from './types'

export interface LocaleContextValue {
  locale: Locale
  /** Translator bound to `locale` (a new function whenever the locale changes). */
  t: TFunction
  /** Language shown before login (first-run picker); null follows the server/browser. */
  setPreviewLanguage: (language: Language | null) => void
}

// Default (no provider, e.g. component tests): pt-PT and the module-level translator.
export const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  t: translate,
  setPreviewLanguage: () => {},
})

/** `t(key, params)` in the active language; components re-render when the locale changes. */
export const useT = (): TFunction => useContext(LocaleContext).t

export const useLocale = (): LocaleContextValue => useContext(LocaleContext)
