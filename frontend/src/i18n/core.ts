import { en } from './en'
import { pt, type MessageKey } from './pt'
import type { Language, Locale, Msg, Params } from './types'

export const DEFAULT_LOCALE: Locale = { language: 'pt', date_format: 'dmy', units: 'metric', currency: 'EUR' }

const DICTS: Record<Language, Record<MessageKey, Msg>> = { pt, en }

/** BCP 47 tag used for Intl and <html lang>. */
export const intlTag = (language: Language): string => (language === 'en' ? 'en-GB' : 'pt-PT')

/** Language the browser prefers: English when it asks for any English, else Portuguese. */
export const browserLanguage = (): Language =>
  typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'pt'

// The active locale lives here (not only in React context) so plain helpers (format.ts, api.ts) can read it.
// LocaleProvider applies it before its children render; without a provider (tests) it stays DEFAULT_LOCALE.
let current: Locale = DEFAULT_LOCALE
let plural = new Intl.PluralRules(intlTag(current.language))
let number = new Intl.NumberFormat(intlTag(current.language))

export const getLocale = (): Locale => current

export function applyLocale(locale: Locale): void {
  if (locale.language !== current.language) {
    plural = new Intl.PluralRules(intlTag(locale.language))
    number = new Intl.NumberFormat(intlTag(locale.language))
  }
  current = locale
  if (typeof document !== 'undefined') document.documentElement.lang = intlTag(locale.language)
}

/**
 * Message of `key` in the active language. `{name}` placeholders take `params[name]` (numbers formatted for the
 * language); plural messages pick their form from `params.count`.
 */
export function translate(key: MessageKey, params?: Params): string {
  let msg = DICTS[current.language][key] ?? pt[key] ?? key
  if (typeof msg !== 'string') {
    const count = Number(params?.count ?? 0)
    msg = (count === 0 && msg.zero) || (plural.select(count) === 'one' ? msg.one : msg.other)
  }
  if (!params) return msg
  return msg.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = params[name]
    if (v === undefined) return whole
    return typeof v === 'number' ? number.format(v) : v
  })
}

export type TFunction = (key: MessageKey, params?: Params) => string
