import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import { useEffect, useState } from 'react'
import type { PeriodType, Tariff } from '../api'
import { azoresNow, daySegments, seasonAt } from '../lib/tariff'
import { Section } from './ui'

const COLOR: Record<PeriodType, string> = { vazio: 'var(--vazio)', cheias: 'var(--cheias)', ponta: 'var(--ponta)' }
const WEEKDAY = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Atlantic/Azores', weekday: 'long' })

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`
const pct = (m: number) => `${(m / 1440) * 100}%`

export function TariffStrip({ tariff }: { tariff: Tariff }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])

  const segments = daySegments(tariff, now)
  const season = seasonAt(tariff, now)
  const { minute } = azoresNow(now)
  const ticks = [...new Set([0, ...segments.map((s) => s.end)])]
  const summary = segments.map((s) => `${s.period} ${clock(s.start)}–${clock(s.end)}`).join(', ')

  return (
    <Section
      title={
        <>
          Hoje · {WEEKDAY.format(now).split('-')[0]}
          {season && ` · ${season.name.toLowerCase()}`}
        </>
      }
      action={
        <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', justifyContent: 'flex-end', fontSize: 11, color: 'text.secondary' }}>
          {(['vazio', 'cheias', 'ponta'] as const).map((p) => (
            <Stack key={p} direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
              <Box aria-hidden="true" sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: COLOR[p] }} />
              <span>{p}</span>
            </Stack>
          ))}
        </Stack>
      }
    >
      <Box sx={{ position: 'relative', mt: 0.5, height: 22, borderRadius: 1.5, overflow: 'hidden', bgcolor: 'action.hover' }}>
        <Box sx={{ display: 'flex', height: '100%' }} role="img" aria-label={`Períodos de hoje: ${summary}`}>
          {segments.map((s) => (
            <Box
              component="span"
              key={s.start}
              title={`${s.period} · ${clock(s.start)}–${clock(s.end)}`}
              sx={{ width: pct(s.end - s.start), bgcolor: COLOR[s.period] }}
            />
          ))}
        </Box>
        <Box
          component="span"
          data-testid="now-marker"
          title={`Agora · ${clock(minute)}`}
          sx={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            width: 3,
            borderRadius: 1,
            transform: 'translateX(-50%)',
            bgcolor: 'text.primary',
            boxShadow: '0 0 0 1px var(--mui-palette-background-paper)',
            left: pct(minute),
          }}
        />
      </Box>
      <Box sx={{ position: 'relative', mt: 0.5, height: 14, fontSize: 10, color: 'text.secondary' }}>
        {ticks.map((m) => (
          <Box
            component="span"
            key={m}
            sx={{
              position: 'absolute',
              left: pct(m),
              transform: m === 0 ? 'none' : m === 1440 ? 'translateX(-100%)' : 'translateX(-50%)',
              whiteSpace: 'nowrap',
            }}
          >
            {clock(m)}
          </Box>
        ))}
      </Box>
    </Section>
  )
}
