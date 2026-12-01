// Calendar helpers on Azores days/months as ISO strings (YYYY-MM-DD / YYYY-MM).

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Azores', year: 'numeric', month: '2-digit', day: '2-digit' })
const monthLabelFmt = new Intl.DateTimeFormat('pt-PT', { timeZone: 'UTC', month: 'long', year: 'numeric' })
const shortMonthFmt = new Intl.DateTimeFormat('pt-PT', { timeZone: 'UTC', month: 'short', year: '2-digit' })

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

export const monthLabel = (m: string): string => monthLabelFmt.format(new Date(`${m}-15T12:00:00Z`)) // "novembro de 2026"
export const shortMonth = (m: string): string => shortMonthFmt.format(new Date(`${m}-15T12:00:00Z`)) // "nov. 26"
export const shortDay = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}` // DD/MM
