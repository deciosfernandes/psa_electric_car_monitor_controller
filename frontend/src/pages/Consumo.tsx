import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { apiGet, type Consumption } from '../api'
import { fmtEur, fmtKm, fmtNum, fmtPct } from '../format'
import { azoresDay, shiftDay, shortDay, shortMonth } from '../lib/period'

const TICK = { fill: 'var(--muted)', fontSize: 11 }
const TOOLTIP = { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }

type Range = { start: string; end: string }
const PRESETS: { label: string; range: (today: string) => Range }[] = [
  { label: '7 dias', range: (t) => ({ start: shiftDay(t, -6), end: t }) },
  { label: '30 dias', range: (t) => ({ start: shiftDay(t, -29), end: t }) },
  { label: '3 meses', range: (t) => ({ start: shiftDay(t, -90), end: t }) },
  { label: '12 meses', range: (t) => ({ start: shiftDay(t, -364), end: t }) },
  { label: 'Este ano', range: (t) => ({ start: `${t.slice(0, 4)}-01-01`, end: t }) },
  { label: 'Ano passado', range: (t) => ({ start: `${Number(t.slice(0, 4)) - 1}-01-01`, end: `${Number(t.slice(0, 4)) - 1}-12-31` }) },
]

function Stat({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <div className="card">
      <div className="label">{label}</div>
      <div className="big">
        {value} {unit && <span className="text-lg">{unit}</span>}
      </div>
      {note && <div className="mt-1 text-xs text-muted">{note}</div>}
    </div>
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

  return (
    <section>
      <h1 className="mb-4 text-xl font-bold">Consumo</h1>

      <div className="card mb-[14px] flex flex-wrap items-center gap-2 text-[13px]">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Período">
          {PRESETS.map((p) => (
            <button key={p.label} className={`btn !px-3 !py-1 !text-xs ${active === p ? 'btn-primary' : ''}`} aria-pressed={active === p} onClick={() => setRange(p.range(today))}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <input aria-label="Data inicial" className="field !w-auto !py-1" type="date" max={today} value={range.start} onChange={(e) => setRange((r) => ({ ...r, start: e.target.value }))} />
          <span className="text-muted">→</span>
          <input aria-label="Data final" className="field !w-auto !py-1" type="date" max={today} value={range.end} onChange={(e) => setRange((r) => ({ ...r, end: e.target.value }))} />
        </div>
        {!valid && (
          <div role="alert" className="w-full text-xs text-danger-ink">
            A data inicial tem de ser anterior à final.
          </div>
        )}
      </div>

      {q.isError && <div className="card text-danger-ink">Não foi possível obter o consumo.</div>}
      {d && (
        <>
          <div className="mb-[14px] grid gap-[14px] sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Consumo médio"
              value={d.kwh_100km != null ? fmtNum(d.kwh_100km) : '—'}
              unit="kWh/100 km"
              note={d.unknown_trips > 0 ? `${d.unknown_trips} viagem(ns) sem energia conhecida excluída(s)` : 'Aproximado: deduzido da descida da bateria'}
            />
            <Stat label="Distância" value={fmtKm(d.km)} note={`${d.trips} viagem(ns)${d.trips > 0 ? ` · média ${fmtKm(d.km / d.trips)}` : ''}`} />
            <Stat label="Energia carregada" value={fmtNum(d.charged_kwh)} unit="kWh" note={`Casa ${share(d.charged_by_place.home)} · Trabalho ${share(d.charged_by_place.work)} · Outros ${share(d.charged_by_place.other)}`} />
            <Stat
              label="Custo por 100 km"
              value={d.eur_100km != null ? fmtEur(d.eur_100km) : '—'}
              note={`${d.unpriced > 0 ? '≈ ' : ''}${fmtEur(d.cost_eur)} em cargas${d.unpriced > 0 ? ` · ${d.unpriced} sem preço` : ''}`}
            />
          </div>

          <div className="card">
            <div className="label">Distância e consumo por {d.bucket === 'month' ? 'mês' : 'dia'}</div>
            {d.trips === 0 ? (
              <div className="mt-3 text-[13px] text-muted">Sem viagens neste período.</div>
            ) : (
              <div className="mt-2 h-[280px]" role="img" aria-label="Distância (barras) e consumo em kWh por 100 km (linha) por período">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={series} margin={{ top: 6, right: 0, bottom: 0, left: -12 }}>
                    <CartesianGrid stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={TICK} stroke="var(--border)" minTickGap={12} />
                    <YAxis yAxisId="km" tick={TICK} stroke="var(--border)" />
                    <YAxis yAxisId="c" orientation="right" tick={TICK} stroke="var(--border)" />
                    <Tooltip
                      contentStyle={TOOLTIP}
                      formatter={(v, name) => (name === 'Distância' ? [fmtKm(Number(v)), name] : [`${fmtNum(Number(v))} kWh/100 km`, name])}
                    />
                    <Legend wrapperStyle={{ fontSize: 12, color: 'var(--muted)' }} />
                    <Bar yAxisId="km" dataKey="km" name="Distância" fill="var(--primary)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Line yAxisId="c" dataKey="kwh_100km" name="Consumo" stroke="var(--muted)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}
