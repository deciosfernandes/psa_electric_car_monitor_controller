// Pure helpers for the tariff period editor: a day is 96 cells of 15 minutes.
import type { PeriodType, Slot } from '../api'
import type { DateFormat } from '../i18n/types'

export const STEP = 15
export const CELLS = 1440 / STEP
export const PERIODS: PeriodType[] = ['vazio', 'cheias', 'ponta']
export const PERIOD_COLOR: Record<PeriodType, string> = { vazio: 'var(--vazio)', cheias: 'var(--cheias)', ponta: 'var(--ponta)' }

export function slotsToCells(slots: Slot[]): PeriodType[] {
  const cells: PeriodType[] = Array<PeriodType>(CELLS).fill('vazio')
  for (const s of slots) cells.fill(s.period, s.start / STEP, s.end / STEP)
  return cells
}

export function cellsToSlots(cells: PeriodType[]): Slot[] {
  const slots: Slot[] = []
  cells.forEach((period, i) => {
    const last = slots[slots.length - 1]
    if (last && last.period === period) last.end = (i + 1) * STEP
    else slots.push({ start: i * STEP, end: (i + 1) * STEP, period })
  })
  return slots
}

/** Copy of `cells` with the inclusive range between `a` and `b` (either order) set to `period`. */
export function paintCells(cells: PeriodType[], a: number, b: number, period: PeriodType): PeriodType[] {
  const next = [...cells]
  next.fill(period, Math.min(a, b), Math.max(a, b) + 1)
  return next
}

/** ISO date -> text in the chosen date order (DD/MM/AAAA, AAAA-MM-DD or MM/DD/AAAA). */
export function isoToText(iso: string, order: DateFormat = 'dmy'): string {
  const [y, m, d] = iso.split('-')
  return order === 'ymd' ? iso : order === 'mdy' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`
}

const PATTERNS: Record<DateFormat, RegExp> = {
  dmy: /^(?<d>\d{2})\/(?<m>\d{2})\/(?<y>\d{4})$/,
  ymd: /^(?<y>\d{4})-(?<m>\d{2})-(?<d>\d{2})$/,
  mdy: /^(?<m>\d{2})\/(?<d>\d{2})\/(?<y>\d{4})$/,
}

/** Text in the chosen date order -> ISO date, or null unless it is a real calendar date. */
export function textToIso(text: string, order: DateFormat = 'dmy'): string | null {
  const g = PATTERNS[order].exec(text.trim())?.groups
  if (!g) return null
  const { d, m: mo, y } = g
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)))
  const real = date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(mo) - 1 && date.getUTCDate() === Number(d)
  return real ? `${y}-${mo}-${d}` : null
}
