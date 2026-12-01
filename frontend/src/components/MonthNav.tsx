import ChevronLeft from '@mui/icons-material/ChevronLeft'
import ChevronRight from '@mui/icons-material/ChevronRight'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { monthLabel, shiftMonth } from '../lib/period'

/** ‹ month › picker; no going past `current`, plus a shortcut back to it. */
export function MonthNav({ month, current, onChange }: { month: string; current: string; onChange: (m: string) => void }) {
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
      <IconButton aria-label="Mês anterior" onClick={() => onChange(shiftMonth(month, -1))} sx={{ border: 1, borderColor: 'divider' }}>
        <ChevronLeft />
      </IconButton>
      <Typography aria-live="polite" sx={{ minWidth: 168, textAlign: 'center', fontWeight: 700, '&::first-letter': { textTransform: 'uppercase' } }}>
        {monthLabel(month)}
      </Typography>
      <IconButton aria-label="Mês seguinte" disabled={month >= current} onClick={() => onChange(shiftMonth(month, 1))} sx={{ border: 1, borderColor: 'divider' }}>
        <ChevronRight />
      </IconButton>
      {month !== current && (
        <Button size="small" onClick={() => onChange(current)}>
          Mês atual
        </Button>
      )}
    </Stack>
  )
}
