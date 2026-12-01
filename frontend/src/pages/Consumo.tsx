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
import { fmtEur, fmtKm, fmtNum, fmtPct } from '../format'
import { azoresDay, shiftDay, shortDay, shortMonth } from '../lib/period'

const TICK = { fill: 'var(--muted)', fontSize: 11 }
const AXIS_LABEL = { fill: 'var(--muted)', fontSize: 11 }
const TOOLTIP = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }
const LEGEND = { fontSize: 12, color: 'var(--muted)' }

type PresetKey = '7d' | '30d' | '3m' | '12m' | 'year' | 'last-year'
type Range = { start: string; end: string }
const PRESETS: { value: PresetKey; label: string; range: (today: string) => Range }[] = [
  { value: '7d', label: '7 dias', range: (t) => ({ start: shiftDay(t, -6), end: t }) },
  { value: '30d', label: '30 dias', range: (t) => ({ start: shiftDay(t, -29), end: t }) },
  { value: '3m', label: '3 meses', range: (t) => ({ start: shiftDay(t, -90), end: t }) },
  { value: '12m', label: '12 meses', range: (t) => ({ start: shiftDay(t, -364), end: t }) },
  { value: 'year', label: 'Este ano', range: (t) => ({ start: `${t.slice(0, 4)}-01-01`, end: t }) },
  { value: 'last-year', label: 'Ano passado', range: (t) => ({ start: `${Number(t.slice(0, 4)) - 1}-01-01`, end: `${Number(t.slice(0, 4)) - 1}-12-31` }) },
]

/** "1 viagem" / "3 viagens": count with the singular or plural wording. */
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
/** YYYY-MM-DD -> DD/MM/AAAA, without going through Date (no timezone shift). */
const dayLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`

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
  const series = (d?.series ?? []).map((p) => ({ ...p, label: label(p.key) }))
  const charged = d?.charged_kwh ?? 0
  const share = (n: number) => (charged > 0 ? fmtPct((n / charged) * 100) : '—')
  const per = d?.bucket === 'month' ? 'mês' : 'dia'
  const knownTrips = d ? d.trips - d.unknown_trips : 0

  return (
    <Box component="section">
      <PageHeader title="Consumo" subtitle={d ? `${dayLabel(d.start)} – ${dayLabel(d.end)}` : undefined} />

      <Card sx={{ mb: 1.75 }}>
        <CardContent sx={{ '&:last-child': { pb: 2 } }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', md: 'center' }, justifyContent: 'space-between' }}>
            <Segmented
              label="Período"
              value={active?.value ?? null}
              options={PRESETS.map(({ value, label }) => ({ value, label }))}
              onChange={(v) => setRange(PRESETS.find((p) => p.value === v)!.range(today))}
            />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
              <TextField
                size="small"
                type="date"
                label="Data inicial"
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
                label="Data final"
                value={range.end}
                onChange={(e) => setRange((r) => ({ ...r, end: e.target.value }))}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
                sx={{ flex: '1 1 140px', minWidth: 0 }}
              />
            </Box>
          </Stack>
          {!valid && (
            <Alert severity="error" sx={{ mt: 1.5 }}>
              A data inicial tem de ser anterior à final.
            </Alert>
          )}
        </CardContent>
      </Card>

      {q.isError && <Alert severity="error">Não foi possível obter o consumo.</Alert>}
      {d && (
        <>
          <CardGrid cols={3}>
            <StatCard
              label="Consumo médio"
              value={d.kwh_100km != null ? fmtNum(d.kwh_100km) : '—'}
              unit="kWh/100 km"
              note={
                d.unknown_trips > 0
                  ? plural(d.unknown_trips, 'viagem sem energia conhecida excluída', 'viagens sem energia conhecida excluídas')
                  : 'Aproximado: deduzido da descida da bateria'
              }
            />
            <StatCard label="Distância" value={fmtKm(d.km)} note={`${plural(d.trips, 'viagem', 'viagens')}${d.trips > 0 ? ` · média ${fmtKm(d.km / d.trips)}` : ''}`} />
            <StatCard label="Energia gasta" value={fmtNum(d.kwh)} unit="kWh" note={`Em ${plural(knownTrips, 'viagem', 'viagens')} com energia conhecida`} />
            <StatCard
              label="Energia carregada"
              value={fmtNum(d.charged_kwh)}
              unit="kWh"
              note={`Casa ${share(d.charged_by_place.home)} · Trabalho ${share(d.charged_by_place.work)} · Outros ${share(d.charged_by_place.other)}`}
            />
            <StatCard
              label="Custo das cargas"
              value={`${d.unpriced > 0 ? '≈ ' : ''}${fmtEur(d.cost_eur)}`}
              note={d.unpriced > 0 ? plural(d.unpriced, 'carga sem preço', 'cargas sem preço') : 'Todas as cargas com preço'}
            />
            <StatCard label="Custo por 100 km" value={d.eur_100km != null ? fmtEur(d.eur_100km) : '—'} note="Custo das cargas a dividir pela distância" />
          </CardGrid>

          <Box sx={{ display: 'grid', gap: 1.75, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
            <Chart
              title={`Distância e consumo por ${per}`}
              label="Distância em km (barras) e consumo em kWh por 100 km (linha) por período"
              empty={d.trips === 0 ? 'Sem viagens neste período.' : null}
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 6, right: 0, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={TICK} stroke="var(--border)" minTickGap={12} />
                  <YAxis yAxisId="km" width={44} tick={TICK} stroke="var(--border)" label={{ value: 'km', angle: -90, position: 'insideLeft', ...AXIS_LABEL }} />
                  <YAxis
                    yAxisId="c"
                    orientation="right"
                    width={52}
                    tick={TICK}
                    stroke="var(--border)"
                    label={{ value: 'kWh/100 km', angle: 90, position: 'insideRight', ...AXIS_LABEL }}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP}
                    formatter={(v, name) => (name === 'Distância' ? [fmtKm(Number(v)), name] : [`${fmtNum(Number(v))} kWh/100 km`, name])}
                  />
                  <Legend wrapperStyle={LEGEND} />
                  <Bar yAxisId="km" dataKey="km" name="Distância" fill="var(--primary)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Line yAxisId="c" dataKey="kwh_100km" name="Consumo" stroke="var(--muted)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </Chart>

            <Chart
              title="Energia carregada por período"
              label="Energia carregada em kWh por local (barras empilhadas) e custo em euros (linha) por período"
              empty={charged === 0 ? 'Sem cargas neste período.' : null}
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 6, right: 0, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={TICK} stroke="var(--border)" minTickGap={12} />
                  <YAxis yAxisId="kwh" width={44} tick={TICK} stroke="var(--border)" label={{ value: 'kWh', angle: -90, position: 'insideLeft', ...AXIS_LABEL }} />
                  <YAxis yAxisId="eur" orientation="right" width={44} tick={TICK} stroke="var(--border)" label={{ value: '€', angle: 90, position: 'insideRight', ...AXIS_LABEL }} />
                  <Tooltip contentStyle={TOOLTIP} formatter={(v, name) => (name === 'Custo' ? [fmtEur(Number(v)), name] : [`${fmtNum(Number(v))} kWh`, name])} />
                  <Legend wrapperStyle={LEGEND} />
                  <Bar yAxisId="kwh" stackId="kwh" dataKey="charged_home" name="Casa" fill="var(--primary)" isAnimationActive={false} />
                  <Bar yAxisId="kwh" stackId="kwh" dataKey="charged_work" name="Trabalho" fill="var(--ok)" isAnimationActive={false} />
                  <Bar yAxisId="kwh" stackId="kwh" dataKey="charged_other" name="Outros" fill="var(--cheias)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Line yAxisId="eur" dataKey="cost_eur" name="Custo" stroke="var(--muted)" strokeWidth={2} dot={false} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </Chart>
          </Box>
        </>
      )}
    </Box>
  )
}
