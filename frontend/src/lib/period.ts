// Calendar helpers on Azores days/months as ISO strings (YYYY-MM-DD / YYYY-MM).
import { fmtShortDate, intlLocale } from '../format'

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Azores', year: 'numeric', month: '2-digit', day: '2-digit' })

export const azoresDay = (d: Date): string => dayFmt.format(d)
export const azoresMonth = (d: Date): string => azoresDay(d).slice(0, 7)

/** ISO day shifted by whole days (calendar arithmetic in UTC, so no DST surprises). */
export const shiftDay = (day: string, by: number): string => {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

export const shiftMonth = (m: string, by: number): string =>
  new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + by, 15)).toISOString().slice(0, 7)

const mid = (m: string) => new Date(`${m}-15T12:00:00Z`)
/** "novembro de 2026" / "November 2026". */
export const monthLabel = (m: string): string =>
  new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(mid(m))
/** "nov. 26" / "Nov 26". */
export const shortMonth = (m: string): string =>
  new Intl.DateTimeFormat(intlLocale(), { timeZone: 'UTC', month: 'short', year: '2-digit' }).format(mid(m))
/** Day and month of an ISO day in the chosen date order (DD/MM, MM-DD, MM/DD). */
export const shortDay = (day: string): string => fmtShortDate(day)
