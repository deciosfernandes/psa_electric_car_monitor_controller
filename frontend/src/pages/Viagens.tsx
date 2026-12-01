import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { apiGet, apiSend, type Consumption, type Place, type Trip } from '../api'
import { MiniMap, type LatLon } from '../components/MiniMap'
import { MonthNav } from '../components/MonthNav'
import { Pager } from '../components/Pager'
import { PAGE_SIZE, pageQuery } from '../lib/paging'
import { PlaceBadge } from '../components/PlaceBadge'
import { fmtDate, fmtHour, fmtKm, fmtNum } from '../format'
import { azoresDay, azoresMonth, monthLabel, shiftDay, shiftMonth } from '../lib/period'

const point = (lat: number | null, lon: number | null): LatLon[] => (lat != null && lon != null ? [{ lat, lon }] : [])

/** Creates a place at an unnamed trip coordinate; the backend then names every trip end inside its radius. */
function NamePlace({ at, places, onDone }: { at: LatLon; places: Place[]; onDone: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Place['kind']>('other')
  const save = useMutation({
    mutationFn: () => apiSend('POST', '/api/places', { id: null, name: name.trim(), kind, lat: at.lat, lon: at.lon, radius_m: 150, price_eur_kwh: null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['trips'] })
      void qc.invalidateQueries({ queryKey: ['places'] })
      onDone()
    },
  })
  const taken = (k: Place['kind']) => places.some((p) => p.kind === k)
  return (
    <form
      className="mt-2 grid gap-2 text-[13px]"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim() !== '') save.mutate()
      }}
    >
      <div className="text-xs text-muted">
        Novo local em {at.lat.toFixed(4)}, {at.lon.toFixed(4)} (raio 150 m; ajuste em Definições → Locais)
      </div>
      <input aria-label="Nome do local" className="field" placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <select aria-label="Tipo de local" className="field" value={kind} onChange={(e) => setKind(e.target.value as Place['kind'])}>
        <option value="other">Outro</option>
        {!taken('home') && <option value="home">Casa</option>}
        {!taken('work') && <option value="work">Trabalho</option>}
      </select>
      <div className="flex gap-2">
        <button className="btn btn-primary" type="submit" disabled={save.isPending || name.trim() === ''}>
          Guardar
        </button>
        <button className="btn" type="button" onClick={onDone}>
          Cancelar
        </button>
      </div>
      {save.isError && (
        <div role="alert" className="text-xs text-danger-ink">
          {save.error instanceof Error ? save.error.message : 'Erro ao guardar'}
        </div>
      )}
    </form>
  )
}

const unnamed = (kind: string, name: string | null, lat: number | null) => kind === 'other' && !name && lat != null

const duration = (a: string, b: string) => {
  const min = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000)
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`
}

function MonthStats({ month, today }: { month: string; today: string }) {
  const last = shiftDay(`${shiftMonth(month, 1)}-01`, -1)
  const end = last < today ? last : today
  const q = useQuery({
    queryKey: ['consumption', `${month}-01`, end],
    queryFn: () => apiGet<Consumption>(`/api/consumption?start=${month}-01&end=${end}`),
    placeholderData: keepPreviousData,
  })
  const d = q.data
  if (!d) return null
  const items = [
    ['Viagens', String(d.trips)],
    ['Distância', fmtKm(d.km)],
    ['Energia', `${fmtNum(d.kwh)} kWh`],
    ['Consumo médio', d.kwh_100km != null ? `${fmtNum(d.kwh_100km)} kWh/100 km` : '—'],
  ]
  return (
    <div className="mb-[14px] grid grid-cols-2 gap-[14px] lg:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="card">
          <div className="label">{label}</div>
          <div className="mt-1 text-xl font-bold">{value}</div>
        </div>
      ))}
    </div>
  )
}

export default function Viagens() {
  const [now] = useState(() => new Date())
  const today = azoresDay(now)
  const current = azoresMonth(now)
  const [month, setMonth] = useState(current)
  const [page, setPage] = useState(0)
  const list = useQuery({
    queryKey: ['trips', month, page],
    queryFn: () => apiGet<Trip[]>(`/api/trips?month=${month}&${pageQuery(page)}`),
    placeholderData: keepPreviousData,
  })
  const places = useQuery({ queryKey: ['places'], queryFn: () => apiGet<Place[]>('/api/places') })
  const [selected, setSelected] = useState<number | null>(null)
  const [naming, setNaming] = useState<LatLon | null>(null)
  if (list.isError) return <div className="card text-danger-ink">Não foi possível obter as viagens.</div>
  const rows = (list.data ?? []).slice(0, PAGE_SIZE)
  const hasNext = (list.data?.length ?? 0) > PAGE_SIZE
  const changeMonth = (m: string) => {
    setMonth(m)
    setPage(0)
    setSelected(null)
    setNaming(null)
  }
  const toggle = (id: number) => {
    setNaming(null)
    setSelected((s) => (s === id ? null : id))
  }
  // Clicking an unnamed coordinate opens its trip with the naming form.
  const nameAt = (id: number, lat: number | null, lon: number | null) =>
    lat != null && lon != null
      ? () => {
          setSelected(id)
          setNaming({ lat, lon })
        }
      : undefined

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Viagens</h1>
        <MonthNav month={month} current={current} onChange={changeMonth} />
      </div>
      <MonthStats month={month} today={today} />
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 pr-3">Data</th>
              <th className="pr-3">Percurso</th>
              <th className="pr-3">Distância</th>
              <th className="pr-3">Bateria</th>
              <th>kWh/100 km</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const open = selected === t.id
              const markers = open && naming ? [naming] : [...point(t.from_lat, t.from_lon), ...point(t.to_lat, t.to_lon)]
              return (
                <Fragment key={t.id}>
                  <tr
                    className={`cursor-pointer border-t border-line hover:bg-line/60 ${open ? 'bg-line' : ''}`}
                    tabIndex={0}
                    aria-expanded={open}
                    onClick={() => toggle(t.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        toggle(t.id)
                      }
                    }}
                  >
                    <td className="py-2 pr-3">
                      <div>{fmtDate(t.departed_at)}</div>
                      <div className="text-xs text-muted">
                        ≈ {fmtHour(t.departed_at)} · {duration(t.departed_at, t.arrived_at)}
                      </div>
                    </td>
                    <td className="pr-3">
                      <PlaceBadge kind={t.from_kind} name={t.from_name} lat={t.from_lat} lon={t.from_lon} onName={nameAt(t.id, t.from_lat, t.from_lon)} />
                      <span className="mx-1 text-muted">→</span>
                      <PlaceBadge kind={t.to_kind} name={t.to_name} lat={t.to_lat} lon={t.to_lon} onName={nameAt(t.id, t.to_lat, t.to_lon)} />
                    </td>
                    <td className="pr-3">≈ {fmtNum(t.km)} km</td>
                    <td className="pr-3">
                      {t.soc_start != null && t.soc_end != null ? (
                        <>
                          {Math.round(t.soc_start)} % → {Math.round(t.soc_end)} %
                          <span className="ml-1 text-xs text-muted">
                            (−{Math.round(t.soc_start - t.soc_end)} %{t.kwh != null && `, ${fmtNum(t.kwh)} kWh`})
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{t.kwh_100km != null ? fmtNum(t.kwh_100km) : '—'}</td>
                  </tr>
                  {open && (
                    <tr className="bg-line/30">
                      <td colSpan={5} className="px-2 pb-3 pt-2">
                        <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
                          {markers.length > 0 ? <MiniMap markers={markers} /> : <div className="text-xs text-muted">Sem posição registada para esta viagem.</div>}
                          {naming ? (
                            <NamePlace key={`${naming.lat},${naming.lon}`} at={naming} places={places.data ?? []} onDone={() => setNaming(null)} />
                          ) : (
                            <dl className="grid grid-cols-[auto_1fr] content-start gap-x-3 gap-y-1 text-[13px]">
                              <dt className="text-muted">Partida</dt>
                              <dd>≈ {fmtHour(t.departed_at)}</dd>
                              <dt className="text-muted">Chegada</dt>
                              <dd>≈ {fmtHour(t.arrived_at)}</dd>
                              <dt className="text-muted">Duração</dt>
                              <dd>{duration(t.departed_at, t.arrived_at)}</dd>
                              <dt className="text-muted">Energia</dt>
                              <dd>{t.kwh != null ? `${fmtNum(t.kwh)} kWh` : '—'}</dd>
                              {(unnamed(t.from_kind, t.from_name, t.from_lat) || unnamed(t.to_kind, t.to_name, t.to_lat)) && (
                                <dd className="col-span-2 mt-2 text-xs text-muted">Clique numa coordenada sublinhada para lhe dar nome.</dd>
                              )}
                            </dl>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="py-3 text-muted">
                  {list.isPending ? 'A carregar…' : `Sem viagens em ${monthLabel(month)}.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <Pager page={page} hasNext={hasNext} onPage={setPage} />
        <div className="mt-3 text-xs text-muted">
          Horas e distâncias aproximadas (≈): deduzidas das leituras periódicas do carro. Clique numa viagem para ver o mapa.
        </div>
      </div>
    </section>
  )
}