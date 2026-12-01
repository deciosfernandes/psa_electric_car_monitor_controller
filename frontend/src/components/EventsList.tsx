import Box from '@mui/material/Box'
import type { ScheduleEvent } from '../api'
import { fmtDate, fmtHour, fmtShortDate, fmtWeekday } from '../format'
import { useT } from '../i18n'
import { Hint } from './ui'

const dayLabel = (at: string) => `${fmtWeekday(at).replace('.', '').slice(0, 3)} ${fmtShortDate(at)}`

/** Planned automation events grouped by Azores calendar day, e.g. "qui 12/11 · 00h10 Desligar diferido (carregar)". */
export function EventsList({ events }: { events: ScheduleEvent[] }) {
  const t = useT()
  if (!events.length) return <Hint sx={{ mt: 1.5 }}>{t('events.empty')}</Hint>
  const days: { key: string; label: string; items: ScheduleEvent[] }[] = []
  for (const e of events) {
    const key = fmtDate(e.at)
    const last = days[days.length - 1]
    if (last?.key === key) last.items.push(e)
    else days.push({ key, label: dayLabel(e.at), items: [e] })
  }
  return (
    <Box sx={{ mt: 1, display: 'grid', columnGap: 3, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
      {days.map((d) => (
        <Box
          component="section"
          key={d.key}
          aria-label={d.label}
          sx={{ display: 'flex', gap: 1.5, py: 1, borderBottom: 1, borderColor: 'divider', fontSize: 13 }}
        >
          <Box component="b" sx={{ width: 72, flexShrink: 0 }}>
            {d.label}
          </Box>
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', minWidth: 0 }}>
            {d.items.map((e) => (
              <li key={`${e.at}-${e.action}`}>
                <b>{fmtHour(e.at)}</b> {t(`events.${e.action}`)}
              </li>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  )
}
