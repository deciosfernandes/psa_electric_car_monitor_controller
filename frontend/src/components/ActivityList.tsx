import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import type { Activity } from '../api'
import { fmtDate, fmtHour } from '../format'
import { Hint } from './ui'

const when = (at: string) =>
  fmtDate(at) === fmtDate(new Date()) ? fmtHour(at) : `${fmtDate(at).slice(0, 5)} ${fmtHour(at)}`

export function ActivityList({ items }: { items: Activity[] }) {
  if (!items.length) return <Hint sx={{ mt: 1 }}>Sem atividade registada.</Hint>
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
      {items.map((a) => (
        <Box component="li" key={`${a.at}-${a.message}`} sx={{ display: 'flex', gap: 1.25, py: 0.75, fontSize: 13, borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}>
          <Typography component="b" sx={{ fontSize: 13, fontWeight: 700, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
            {when(a.at)}
          </Typography>
          <Typography component="span" sx={{ fontSize: 13, color: a.kind === 'error' ? 'error.main' : 'text.primary' }}>
            {a.message}
          </Typography>
        </Box>
      ))}
    </Box>
  )
}
