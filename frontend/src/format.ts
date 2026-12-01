// Display formatting in the active locale (i18n/core): language (decimal separator, month/weekday names), date
// order, units and currency symbol. Times are always 24 h in Atlantic/Azores. Data stays in km/kWh/the stored
// amount: imperial only converts for display, and money is never converted (only its symbol changes).
import { getLocale, translate } from './i18n/core'
import type { Locale } from './i18n/types'

const TZ = 'Atlantic/Azores'
export const KM_PER_MILE = 1.609344

function build(l: Locale) {
  const tag = l.language === 'en' ? 'en-GB' : 'pt-PT'
  return {
    tag,
    hour: new Intl.DateTimeFormat(tag, { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    date: new Intl.DateTimeFormat('en-CA', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }),
    weekdayShort: new Intl.DateTimeFormat(tag, { timeZone: TZ, weekday: 'short' }),
    weekdayLong: new Intl.DateTimeFormat(tag, { timeZone: TZ, weekday: 'long' }),
    money: new Intl.NumberFormat(tag, { style: 'currency', currency: l.currency, currencyDisplay: 'narrowSymbol' }),
    int: new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }),
    num1: new Intl.NumberFormat(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  }
}

let cachedFor: Locale | null = null
let cached = build(getLocale())
/** Formatters of the active locale (rebuilt only when it changes). */
function f() {
  const l = getLocale()
  if (l !== cachedFor) {
    cached = build(l)
    cachedFor = l
  }
  return cached
}

// Intl uses a no-break space before "%"/"km"/"€"; plain spaces keep the output predictable (wrapping is handled in CSS).
const plain = (s: string) => s.replace(/[  ]/g, ' ')
const imperial = () => getLocale().units === 'imperial'

/** BCP 47 tag of the active language (pt-PT / en-GB), for any extra Intl formatter. */
export const intlLocale = (): string => f().tag

/** Hour of an instant in Azores time: 06h50 (pt) / 06:50 (en). */
export function fmtHour(d: Date | string): string {
  const parts = f().hour.formatToParts(new Date(d))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${get('hour')}${getLocale().language === 'pt' ? 'h' : ':'}${get('minute')}`
}

/** Azores calendar day as [YYYY, MM, DD]. */
function ymd(d: Date | string): [string, string, string] {
  const [y, m, day] = f().date.format(new Date(d)).split('-')
  return [y, m, day]
}

/** Date in the chosen order: DD/MM/AAAA, AAAA-MM-DD or MM/DD/AAAA. */
export function fmtDate(d: Date | string): string {
  const [y, m, day] = ymd(d)
  const order = getLocale().date_format
  return order === 'ymd' ? `${y}-${m}-${day}` : order === 'mdy' ? `${m}/${day}/${y}` : `${day}/${m}/${y}`
}

/** Day and month only, in the chosen order (DD/MM, MM-DD, MM/DD); takes an instant or an ISO day (YYYY-MM-DD). */
export function fmtShortDate(d: Date | string): string {
  const [, m, day] = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? (d.split('-') as [string, string, string]) : ymd(d)
  const order = getLocale().date_format
  return order === 'ymd' ? `${m}-${day}` : order === 'mdy' ? `${m}/${day}` : `${day}/${m}`
}

/** Weekday name in Azores time ("qui." / "Thu", "quinta-feira" / "Thursday"). */
export const fmtWeekday = (d: Date | string, width: 'short' | 'long' = 'short'): string =>
  (width === 'short' ? f().weekdayShort : f().weekdayLong).format(new Date(d))

/** Date and hour: 12/11/2026 09h05. */
export const fmtDateTime = (d: Date | string): string => `${fmtDate(d)} ${fmtHour(d)}`

/** Percent: 78 % (pt) / 78% (en). */
export const fmtPct = (n: number): string => `${f().int.format(n)}${getLocale().language === 'pt' ? ' ' : ''}%`

/** Whole number in the active language. */
export const fmtInt = (n: number): string => f().int.format(n)

/** One decimal (15,2 in pt / 15.2 in en). */
export const fmtNum = (n: number): string => f().num1.format(n)

/** Money in the chosen currency's symbol; the amount is never converted. */
export const fmtMoney = (n: number): string => plain(f().money.format(n))

/** Symbol of the chosen currency (€, £, $). */
export const currencySymbol = (): string => f().money.formatToParts(0).find((p) => p.type === 'currency')?.value ?? '€'

// Distances and consumption: stored in km and kWh/100 km, shown in the chosen units.
/** "km" or "mi". */
export const distanceUnit = (): string => (imperial() ? 'mi' : 'km')
/** Speed unit of range gained while charging: "km/h" or "mph". */
export const speedUnit = (): string => (imperial() ? 'mph' : 'km/h')
/** "kWh/100 km" or "kWh/100 mi". */
export const consumptionUnit = (): string => `kWh/100 ${distanceUnit()}`
/** A km value (distance or km/h) in the display unit, as a number (charts). */
export const distanceValue = (km: number): number => (imperial() ? km / KM_PER_MILE : km)
/** A per-100 km value (kWh/100 km, cost/100 km) per 100 display units, as a number (charts). */
export const per100Value = (per100km: number): number => (imperial() ? per100km * KM_PER_MILE : per100km)

/** Whole distance with its unit: 312 km / 194 mi. */
export const fmtDistance = (km: number): string => `${f().int.format(distanceValue(km))} ${distanceUnit()}`
/** Range gained per hour while charging: 25 km/h / 16 mph. */
export const fmtSpeed = (kmh: number): string => `${f().int.format(distanceValue(kmh))} ${speedUnit()}`
/** Consumption with one decimal and its unit: 15,2 kWh/100 km / 24.5 kWh/100 mi. */
export const fmtConsumption = (kwh100km: number): string => `${fmtNum(per100Value(kwh100km))} ${consumptionUnit()}`
/** Cost per 100 display units: 2,10 €/100 km / £3.38/100 mi. */
export const fmtCostPer100 = (per100km: number): string => `${fmtMoney(per100Value(per100km))}/100 ${distanceUnit()}`

/** Minutes since midnight as prose: 06h50, 18h (pt) / 06:50, 18:00 (en). */
export function fmtMinutes(m: number): string {
  const h = String(Math.floor(m / 60)).padStart(2, '0')
  const min = String(m % 60).padStart(2, '0')
  if (getLocale().language === 'pt') return `${h}h${m % 60 ? min : ''}`
  return `${h}:${min}`
}

/** Minutes since midnight as an input value (06:50, 24:00). */
export const fmtClock = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** "agora mesmo" / "há 12 min" / "há 2 h"; null stays null (age unknown). */
export function ageText(min: number | null): string | null {
  if (min === null) return null
  if (min < 1) return translate('common.justNow')
  return min < 60 ? translate('common.agoMin', { n: min }) : translate('common.agoHours', { n: Math.floor(min / 60) })
}

