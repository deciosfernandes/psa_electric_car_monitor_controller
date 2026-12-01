export type Language = 'pt' | 'en'
export type DateFormat = 'dmy' | 'ymd' | 'mdy'
export type Units = 'metric' | 'imperial'
export type Currency = 'EUR' | 'GBP' | 'USD'

/** Mirrors `locale` of GET/PUT /api/settings. */
export interface Locale {
  language: Language
  date_format: DateFormat
  units: Units
  currency: Currency
}

/** Plural forms picked with Intl.PluralRules (`zero` wins for a count of 0 when present). */
export interface Plural {
  zero?: string
  one: string
  other: string
}
export type Msg = string | Plural

/** Another language's dictionary for an area: exactly the keys of the pt one. */
export type Dict<T> = { [K in keyof T]: Msg }

export type Params = Record<string, string | number>
