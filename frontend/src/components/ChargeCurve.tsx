import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ChargeSample } from '../api'
import { distanceValue, fmtHour, fmtPct, speedUnit } from '../format'
import { useT } from '../i18n'

const TICK = { fill: 'var(--muted)', fontSize: 11 }

/** Battery % (left axis) and charge rate in km/h or mph (right axis) over one charge session. */
export function ChargeCurve({ samples }: { samples: ChargeSample[] }) {
  const t = useT()
  if (samples.length < 2) {
    return (
      <Typography variant="body2" sx={{ mt: 1.5, color: 'text.secondary' }}>
        {t('chart.notEnoughCurve')}
      </Typography>
    )
  }
  const data = samples.map((s) => ({ t: new Date(s.at).getTime(), soc: s.soc, rate: s.rate_kmh == null ? null : distanceValue(s.rate_kmh) }))
  return (
    <Box sx={{ mt: 1.5 }}>
      <Box sx={{ height: 200 }} role="img" aria-label={t('chart.chargeCurve')}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 6, right: 0, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(ms: number) => fmtHour(new Date(ms))} tick={TICK} stroke="var(--border)" minTickGap={40} />
            <YAxis yAxisId="soc" domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v: number) => `${v}%`} tick={TICK} stroke="var(--border)" />
            <YAxis yAxisId="rate" orientation="right" tick={TICK} stroke="var(--border)" />
            <Tooltip
              labelFormatter={(ms) => fmtHour(new Date(Number(ms)))}
              formatter={(v, _name, item) =>
                item.dataKey === 'soc' ? [fmtPct(Number(v)), t('chart.battery')] : [`${Math.round(Number(v))} ${speedUnit()}`, t('chart.rate')]
              }
              contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }}
            />
            <Line yAxisId="soc" type="monotone" dataKey="soc" stroke="var(--primary)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            <Line yAxisId="rate" type="monotone" dataKey="rate" stroke="var(--muted)" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </Box>
      <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
        {t('chart.curveLegend', { unit: speedUnit() })}
      </Typography>
    </Box>
  )
}
