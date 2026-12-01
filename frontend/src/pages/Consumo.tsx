import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { apiGet, type Consumption } from '../api'
import { CardGrid, PageHeader, Section, Segmented, StatCard } from '../components/ui'
import { consumptionUnit, currencySymbol, distanceUnit, distanceValue, fmtDate, fmtDistance, fmtMoney, fmtNum, fmtPct, per100Value } from '../format'
import { useT, type MessageKey } from '../i18n'
import { azoresDay, shiftDay, shortDay, shortMonth } from '../lib/period'

const TICK = { fill: 'var(--muted)', fontSize: 11 }
const AXIS_LABEL = { fill: 'var(--muted)', fontSize: 11 }
const TOOLTIP = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }
const LEGEND = { fontSize: 12, color: 'var(--muted)' }

type PresetKey = '7d' | '30d' | '3m' | '12m' | 'year' | 'last-year'
type Range = { start: string; end: string }
const PRESETS: { value: PresetKey; label: MessageKey; range: (today: string) => Range }[] = [
  { value: '7d', label: 'consumption.preset7d', range: (t) => ({ start: shiftDay(t, -6), end: t }) },
  { value: '30d', label: 'consumption.preset30d', range: (t) => ({ start: shiftDay(t, -29), end: t }) },
  { value: '3m', label: 'consumption.preset3m', range: (t) => ({ start: shiftDay(t, -90), end: t }) },
  { value: '12m', label: 'consumption.preset12m', range: (t) => ({ start: shiftDay(t, -364), end: t }) },
  { value: 'year', label: 'consumption.presetYear', range: (t) => ({ start: `${t.slice(0, 4)}-01-01`, end: t }) },
  { value: 'last-year', label: 'consumption.presetLastYear', range: (t) => ({ start: `${Number(t.slice(0, 4)) - 1}-01-01`, end: `${Number(t.slice(0, 4)) - 1}-12-31` }) },
]

/** ISO day (YYYY-MM-DD) in the chosen date format; noon UTC is the same calendar day in Azores. */
const dayLabel = (d: string) => fmtDate(`${d}T12:00:00Z`)

function Chart({ title, label, empty, children }: { title: string; label: string; empty: string | null; children: ReactNode }) {
  return (
    <Section title={title}>
      {empty ? (
        <Typography variant="body2" sx={{ mt: 1, color: 'text.secondary' }}>
          {empty}
        </Typography>
      ) : (
        <Box sx={{ height: { xs: 240, sm: 280 }, mt: 1 }} role="img" aria-label={label}>
          {children}
        </Box>
      )}
    </Section>
  )
}

export default function Consumo() {
  const t = useT()
  const [today] = useState(() => azoresDay(new Date()))
  const [range, setRange] = useState<Range>(() => PRESETS[1].range(today))
  const valid = range.start !== '' && range.end !== '' && range.start <= range.end
  const q = useQuery({
    queryKey: ['consumption', range.start, range.end],
    queryFn: () => apiGet<Consumption>(`/api/consumption?start=${range.start}&end=${range.end}`),
    enabled: valid,
    placeholderData: keepPreviousData,
  })
  const active = PRESETS.find((p) => {
    const r = p.range(today)
    return r.start === range.start && r.end === range.end
  })

  const d = q.data
  const label = (k: string) => (d?.bucket === 'month' ? shortMonth(k) : shortDay(k))
  // Charts plot display units (km or mi); the data stays in km.
  const series = (d?.series ?? []).map((p) => ({
    ...p,
    label: label(p.key),
    km: distanceValue(p.km),
    kwh_100km: p.kwh_100km == null ? null : per100Value(p.kwh_100km),
  }))
  const charged = d?.charged_kwh ?? 0
  const share = (n: number) => (charged > 0 ? fmtPct((n / charged) * 100) : '—')
  const knownTrips = d ? d.trips - d.unknown_trips : 0

  return (
    <Box component="section">
      <PageHeader title={t('consumption.title')} subtitle={d ? `${dayLabel(d.start)} – ${dayLabel(d.end)}` : undefined} />

      <Card sx={{ mb: 1.75 }}>
        <CardContent sx={{ '&:last-child': { pb: 2 } }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', md: 'center' }, justifyContent: 'space-between' }}>
            <Segmented
              label={t('consumption.period')}
              value={active?.value ?? null}
              options={PRESETS.map(({ value, label }) => ({ value, label: t(label) }))}
              onChange={(v) => setRange(PRESETS.find((p) => p.value === v)!.range(today))}
            />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
              <TextField
                size="small"
                type="date"
                label={t('consumption.startDate')}
                value={range.start}
                onChange={(e) => setRange((r) => ({ ...r, start: e.target.value }))}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
                sx={{ flex: '1 1 140px', minWidth: 0 }}
              />
              <Box component="span" sx={{ color: 'text.secondary' }}>
                →
              </Box>
              <TextField
                size="small"
                type="date"
                label={t('consumption.endDate')}
                value={range.end}
                onChange={(e) => setRange((r) => ({ ...r, end: e.target.value }))}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
                sx={{ flex: '1 1 140px', minWidth: 0 }}
              />
            </Box>
          </Stack>
          {!valid && (
            <Alert severity="error" sx={{ mt: 1.5 }}>
              {t('consumption.invalidRange')}
            </Alert>
          )}
        </CardContent>
      </Card>

      {q.isError && <Alert severity="error">{t('consumption.loadError')}</Alert>}
      {d && (
        <>
          <CardGrid cols={3}>
            <StatCard
              label={t('consumption.avgConsumption')}
              value={d.kwh_100km != null ? fmtNum(per100Value(d.kwh_100km)) : '—'}
              unit={consumptionUnit()}
              note={d.unknown_trips > 0 ? t('consumption.unknownTrips', { count: d.unknown_trips }) : t('consumption.approxNote')}
            />
            <StatCard
              label={t('consumption.distance')}
              value={fmtDistance(d.km)}
              note={`${t('consumption.trips', { count: d.trips })}${d.trips > 0 ? ` · ${t('consumption.average', { distance: fmtDistance(d.km / d.trips) })}` : ''}`}
            />
            <StatCard label={t('consumption.energyUsed')} value={fmtNum(d.kwh)} unit="kWh" note={t('consumption.knownTrips', { count: knownTrips })} />
            <StatCard
              label={t('consumption.energyCharged')}
              value={fmtNum(d.charged_kwh)}
              unit="kWh"
              note={t('consumption.byPlace', { home: share(d.charged_by_place.home), work: share(d.charged_by_place.work), other: share(d.charged_by_place.other) })}
            />
            <StatCard
              label={t('consumption.chargeCost')}
              value={`${d.unpriced > 0 ? '≈ ' : ''}${fmtMoney(d.cost_eur)}`}
              note={d.unpriced > 0 ? t('consumption.unpriced', { count: d.unpriced }) : t('consumption.allPriced')}
            />
            <StatCard
              label={t('consumption.costPer100', { unit: distanceUnit() })}
              value={d.eur_100km != null ? fmtMoney(per100Value(d.eur_100km)) : '—'}
              note={t('consumption.costPer100Note')}
            />
          </CardGrid>

          <Box sx={{ display: 'grid', gap: 1.75, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
            <Chart
              title={d.bucket === 'month' ? t('consumption.distanceChartMonth') : t('consumption.distanceChartDay')}
              label={t('consumption.distanceChartAria', { distance: distanceUnit(), consumption: consumptionUnit() })}
              empty={d.trips === 0 ? t('consumption.noTrips') : null}
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 6, right: 0, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={TICK} stroke="var(--border)" minTickGap={12} />
                  <YAxis yAxisId="km" width={44} tick={TICK} stroke="var(--border)" label={{ value: distanceUnit(), angle: -90, position: 'insideLeft', ...AXIS_LABEL }} />
                  <YAxis
                    yAxisId="c"
                    orientation="right"
                    width={52}
                    tick={TICK}
                    stroke="var(--border)"
                    label={{ value: consumptionUnit(), angle: 90, position: 'insideRight', ...AXIS_LABEL }}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP}
                    formatter={(v, name, item) =>
                      item.dataKey === 'km'
                        ? [`${fmtNum(Number(v))} ${distanceUnit()}`, name]
                        : [`${fmtNum(Number(v))} ${consumptionUnit()}`, name]
                    }
                  />
                  <Legend wrapperStyle={LEGEND} />
                  <Bar yAxisId="km" dataKey="km" name={t('consumption.distance')} fill="var(--primary)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Line yAxisId="c" dataKey="kwh_100km" name={t('consumption.consumption')} stroke="var(--muted)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </Chart>

            <Chart
              title={t('consumption.chargedChart')}
              label={t('consumption.chargedChartAria', { symbol: currencySymbol() })}
              empty={charged === 0 ? t('consumption.noCharges') : null}
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 6, right: 0, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={TICK} stroke="var(--border)" minTickGap={12} />
                  <YAxis yAxisId="kwh" width={44} tick={TICK} stroke="var(--border)" label={{ value: 'kWh', angle: -90, position: 'insideLeft', ...AXIS_LABEL }} />
                  <YAxis yAxisId="eur" orientation="right" width={44} tick={TICK} stroke="var(--border)" label={{ value: currencySymbol(), angle: 90, position: 'insideRight', ...AXIS_LABEL }} />
                  <Tooltip contentStyle={TOOLTIP} formatter={(v, name, item) => (item.dataKey === 'cost_eur' ? [fmtMoney(Number(v)), name] : [`${fmtNum(Number(v))} kWh`, name])} />
                  <Legend wrapperStyle={LEGEND} />
                  <Bar yAxisId="kwh" stackId="kwh" dataKey="charged_home" name={t('place.home')} fill="var(--primary)" isAnimationActive={false} />
                  <Bar yAxisId="kwh" stackId="kwh" dataKey="charged_work" name={t('place.work')} fill="var(--ok)" isAnimationActive={false} />
                  <Bar yAxisId="kwh" stackId="kwh" dataKey="charged_other" name={t('consumption.others')} fill="var(--cheias)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Line yAxisId="eur" dataKey="cost_eur" name={t('consumption.cost')} stroke="var(--muted)" strokeWidth={2} dot={false} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </Chart>
          </Box>
        </>
      )}
    </Box>
  )
}
