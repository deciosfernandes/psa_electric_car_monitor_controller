import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { apiGet, apiSend, type ChargeSample, type ChargeSession, type ChargeSummary } from '../api'
import { ChargeCurve } from '../components/ChargeCurve'
import { MonthNav } from '../components/MonthNav'
import { Pager } from '../components/Pager'
import { PAGE_SIZE, pageQuery } from '../lib/paging'
import { azoresMonth, monthLabel } from '../lib/period'
import { PlaceBadge } from '../components/PlaceBadge'
import { fmtDate, fmtEur, fmtHour, fmtNum, fmtPct } from '../format'


function PriceEditor({ id, onDone }: { id: number; onDone: () => void }) {
  const qc = useQueryClient()
  const [value, setValue] = useState('')
  const save = useMutation({
    mutationFn: (eur: number) => apiSend('PUT', `/api/charges/${id}/price`, { eur_kwh: eur }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['charges'] })
      void qc.invalidateQueries({ queryKey: ['charges-summary'] })
      onDone()
    },
  })
  return (
    <form
      className="flex items-center gap-1"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        const n = Number(value.replace(',', '.'))
        if (value.trim() !== '' && Number.isFinite(n) && n >= 0) save.mutate(n)
      }}
    >
      <input aria-label="Preço (€/kWh)" className="field !w-20 !py-1" inputMode="decimal" placeholder="€/kWh" value={value} onChange={(e) => setValue(e.target.value)} />
      <button className="btn btn-primary !px-2 !py-1 !text-xs" type="submit" disabled={save.isPending}>
        Guardar
      </button>
      <button className="btn !px-2 !py-1 !text-xs" type="button" onClick={onDone}>
        Cancelar
      </button>
      {save.isError && (
        <span role="alert" className="text-xs text-danger-ink">
          Erro ao guardar
        </span>
      )}
    </form>
  )
}

/** Rewrites kWh and cost of ended charges since a date with the current tariff, IVA, capacity and place prices. */
function Recalculate({ today }: { today: Date }) {
  const qc = useQueryClient()
  const [since, setSince] = useState(() => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`)
  const run = useMutation({
    mutationFn: () => apiSend<{ updated: number }>('POST', '/api/charges/recalculate', { since }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['charges'] })
      void qc.invalidateQueries({ queryKey: ['charges-summary'] })
    },
  })
  // Rarely needed: tucked behind a native disclosure at the bottom of the page.
  return (
    <details className="card mt-[14px] text-[13px]">
      <summary className="cursor-pointer text-xs text-muted">Recalcular custos…</summary>
      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (since) run.mutate()
        }}
      >
        <label className="flex items-center gap-2">
          Cargas desde
          <input aria-label="Recalcular desde" className="field !w-auto !py-1" type="date" value={since} onChange={(e) => setSince(e.target.value)} />
        </label>
        <button className="btn !py-1" type="submit" disabled={run.isPending || !since}>
          {run.isPending && <span className="spinner" aria-hidden="true" />}
          Recalcular
        </button>
        {run.isSuccess && <span className="text-xs">{run.data.updated} cargas recalculadas.</span>}
        {run.isError && (
          <span role="alert" className="text-xs text-danger-ink">
            {run.error instanceof Error ? run.error.message : 'Erro ao recalcular'}
          </span>
        )}
      </form>
      <div className="mt-2 text-xs text-muted">
        Substitui kWh e custo das cargas terminadas desde essa data, com o tarifário, IVA, capacidade e preços dos locais atuais. Preços definidos à mão mantêm-se.
      </div>
    </details>
  )
}

export default function Cargas() {
  const [today] = useState(() => new Date())
  const current = azoresMonth(today)
  const [month, setMonth] = useState(current)
  const [page, setPage] = useState(0)
  const list = useQuery({
    queryKey: ['charges', month, page],
    queryFn: () => apiGet<ChargeSession[]>(`/api/charges?month=${month}&${pageQuery(page)}`),
    placeholderData: keepPreviousData,
  })
  const summary = useQuery({
    queryKey: ['charges-summary', month],
    queryFn: () => apiGet<ChargeSummary>(`/api/charges/summary?month=${month}`),
    placeholderData: keepPreviousData,
  })
  const [selected, setSelected] = useState<number | null>(null)
  const changeMonth = (m: string) => {
    setMonth(m)
    setPage(0)
    setSelected(null)
  }
  const toggle = (id: number) => setSelected((s) => (s === id ? null : id))
  const [editing, setEditing] = useState<number | null>(null)
  const samples = useQuery({
    queryKey: ['charge-samples', selected],
    queryFn: () => apiGet<ChargeSample[]>(`/api/charges/${selected}/samples`),
    enabled: selected !== null,
  })

  if (list.isError || summary.isError) return <div className="card text-danger-ink">Não foi possível obter as cargas.</div>
  const rows = (list.data ?? []).slice(0, PAGE_SIZE)
  const hasNext = (list.data?.length ?? 0) > PAGE_SIZE
  const s = summary.data
  // The summary counts unknown-cost sessions as 0 EUR: the totals are exact only when every session of the month is complete and priced.
  const inexact = s != null && (s.unpriced > 0 || s.partial > 0)
  const approx = inexact ? '≈ ' : ''

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Cargas</h1>
        <MonthNav month={month} current={current} onChange={changeMonth} />
      </div>
      {s && (
        <div className="mb-[14px] grid gap-[14px] md:grid-cols-4">
          <div className="card">
            <div className="label">Carregado</div>
            <div className="big">
              {approx}
              {fmtNum(s.kwh)} <span className="text-lg">kWh</span>
            </div>
          </div>
          <div className="card">
            <div className="label">Custo</div>
            <div className="big">
              {approx}
              {fmtEur(s.cost_eur)}
            </div>
            {inexact && <div className="mt-1 text-xs text-muted">Há cargas sem preço ou incompletas</div>}
          </div>
          <div className="card">
            <div className="label">Trabalho / Casa</div>
            <div className="big !text-xl">
              {fmtPct(s.work_pct)} / {fmtPct(s.home_pct)}
            </div>
            <div className="mt-2 h-[8px] overflow-hidden rounded bg-line">
              <div className="h-full bg-vazio" style={{ width: `${s.work_pct}%` }} />
            </div>
          </div>
          <div className="card">
            <div className="label">€/kWh médio em casa</div>
            <div className="big">{s.avg_home_eur_kwh != null ? fmtEur(s.avg_home_eur_kwh) : '—'}</div>
          </div>
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-3">Data</th>
              <th className="pr-3">Local</th>
              <th className="pr-3">Início → Fim</th>
              <th className="pr-3">Bateria</th>
              <th className="pr-3">kWh</th>
              <th>Custo</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const a = c.partial ? '≈ ' : ''
              const open = selected === c.id
              return (
                <Fragment key={c.id}>
                <tr
                  className={`cursor-pointer border-t border-line hover:bg-line/60 ${open ? 'bg-line' : ''}`}
                  tabIndex={0}
                  aria-expanded={open}
                  onClick={() => toggle(c.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      toggle(c.id)
                    }
                  }}
                >
                  <td className="py-2 pr-3">{fmtDate(c.started_at)}</td>
                  <td className="pr-3">
                    <PlaceBadge kind={c.place_kind} name={c.place_name} />
                  </td>
                  <td className="pr-3">
                    {fmtHour(c.started_at)} → {c.ended_at ? fmtHour(c.ended_at) : 'em curso'}
                  </td>
                  <td className="pr-3">
                    {Math.round(c.soc_start)} % → {c.soc_end != null ? `${Math.round(c.soc_end)} %` : '—'}
                  </td>
                  <td className="pr-3">{c.kwh != null ? `${a}${fmtNum(c.kwh)}` : '—'}</td>
                  <td>
                    {editing === c.id ? (
                      <PriceEditor id={c.id} onDone={() => setEditing(null)} />
                    ) : c.cost_eur === null ? (
                      <button
                        className="underline"
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditing(c.id)
                        }}
                      >
                        definir preço
                      </button>
                    ) : (
                      <>
                        {a}
                        {fmtEur(c.cost_eur)}
                        {c.place_kind === 'other' && (
                          <button
                            className="ml-2 text-xs text-muted underline"
                            onClick={(e) => {
                              e.stopPropagation()
                              setEditing(c.id)
                            }}
                          >
                            alterar preço
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
                {open && (
                  <tr className="bg-line/30">
                    <td colSpan={6} className="px-2 pb-3">
                      {samples.isPending ? <div className="py-6 text-center text-xs text-muted">A carregar curva…</div> : <ChargeCurve samples={samples.data ?? []} />}
                    </td>
                  </tr>
                )}
                </Fragment>
              )
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-muted">
                  {list.isPending ? 'A carregar…' : `Sem cargas em ${monthLabel(month)}.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <Pager page={page} hasNext={hasNext} onPage={setPage} />
        {rows.length > 0 && selected === null && <div className="mt-3 text-xs text-muted">Clique numa carga para ver a curva de carregamento.</div>}
      </div>
      <Recalculate today={today} />
    </section>
  )
}
