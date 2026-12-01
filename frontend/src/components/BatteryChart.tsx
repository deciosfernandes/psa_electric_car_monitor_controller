import Box from '@mui/material/Box'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { BatterySample } from '../api'
import { fmtHour, fmtPct } from '../format'
import { useT } from '../i18n'
import { Hint } from './ui'

const TICK = { fill: 'var(--muted)', fontSize: 11 }

export function BatteryChart({ samples }: { samples: BatterySample[] }) {
  const t = useT()
  if (samples.length < 2) return <Hint sx={{ mt: 1.5 }}>{t('chart.noBatteryData')}</Hint>
  const data = samples.map((s) => ({ t: new Date(s.at).getTime(), soc: s.soc }))
  return (
    <Box sx={{ mt: 1, height: { xs: 170, md: 210 } }} role="img" aria-label={t('chart.battery24h')}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
          <defs>
            <linearGradient id="soc-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.3} />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickFormatter={(ms: number) => fmtHour(new Date(ms))}
            tick={TICK}
            stroke="var(--border)"
            minTickGap={40}
          />
          <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v: number) => `${v}%`} tick={TICK} stroke="var(--border)" />
          <Tooltip
            labelFormatter={(ms) => fmtHour(new Date(Number(ms)))}
            formatter={(v) => [fmtPct(Number(v)), t('chart.battery')]}
            contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }}
          />
          <Area type="monotone" dataKey="soc" stroke="var(--primary)" strokeWidth={2.5} fill="url(#soc-fill)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </Box>
  )
}
