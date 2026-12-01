import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { apiGet, apiSend, type Place, type Trip } from '../api'
import { MiniMap, type LatLon } from '../components/MiniMap'
import { PAGE_SIZE, Pager, pageQuery } from '../components/Pager'
import { PlaceBadge } from '../components/PlaceBadge'
import { fmtDate, fmtHour, fmtNum } from '../format'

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

export default function Viagens() {
  const [page, setPage] = useState(0)
  const list = useQuery({
    queryKey: ['trips', page],
    queryFn: () => apiGet<Trip[]>(`/api/trips?${pageQuery(page)}`),
    placeholderData: keepPreviousData,
  })
  const places = useQuery({ queryKey: ['places'], queryFn: () => apiGet<Place[]>('/api/places') })
  const [selected, setSelected] = useState<number | null>(null)
  const [naming, setNaming] = useState<LatLon | null>(null)
  if (list.isError) return <div className="card text-danger-ink">Não foi possível obter as viagens.</div>
  const rows = (list.data ?? []).slice(0, PAGE_SIZE)
  const hasNext = (list.data?.length ?? 0) > PAGE_SIZE
  const trip = rows.find((t) => t.id === selected)
  // No trip selected: frame Casa/Trabalho instead of the map's fixed default.
  const markers = naming
    ? [naming]
    : trip
      ? [...point(trip.from_lat, trip.from_lon), ...point(trip.to_lat, trip.to_lon)]
      : (places.data ?? []).filter((p) => p.kind !== 'other')
  const nameAt = (lat: number | null, lon: number | null) => (lat != null && lon != null ? () => setNaming({ lat, lon }) : undefined)

  return (
    <section>
      <h1 className="mb-1 text-xl font-bold">Viagens</h1>
      <div className="mb-4 text-xs text-muted">Horas e distâncias aproximadas (≈): deduzidas das leituras periódicas do carro.</div>
      <div className="grid gap-[14px] lg:grid-cols-[2fr_1fr]">
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-3">Data</th>
                <th className="pr-3">Partida → Chegada</th>
                <th className="pr-3">Distância</th>
                <th className="pr-3">% gasto</th>
                <th className="pr-3">kWh</th>
                <th>kWh/100 km</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className={`cursor-pointer border-t border-line ${selected === t.id ? 'bg-line' : ''}`} onClick={() => setSelected(t.id)}>
                  <td className="py-2 pr-3">
                    {fmtDate(t.departed_at)} ≈{fmtHour(t.departed_at)}
                  </td>
                  <td className="pr-3">
                    <PlaceBadge kind={t.from_kind} name={t.from_name} lat={t.from_lat} lon={t.from_lon} onName={nameAt(t.from_lat, t.from_lon)} /> →{' '}
                    <PlaceBadge kind={t.to_kind} name={t.to_name} lat={t.to_lat} lon={t.to_lon} onName={nameAt(t.to_lat, t.to_lon)} />
                  </td>
                  <td className="pr-3">≈ {fmtNum(t.km)} km</td>
                  <td className="pr-3">{t.soc_start != null && t.soc_end != null ? `${Math.round(t.soc_start - t.soc_end)} %` : '—'}</td>
                  <td className="pr-3">{t.kwh != null ? fmtNum(t.kwh) : '—'}</td>
                  <td>{t.kwh_100km != null ? fmtNum(t.kwh_100km) : '—'}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-3 text-muted">
                    Ainda sem viagens registadas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <Pager page={page} hasNext={hasNext} onPage={setPage} />
        </div>
        <div className="card">
          <div className="label">Mapa (partida/chegada)</div>
          <div className="mt-2">
            <MiniMap markers={markers} />
          </div>
          {naming ? (
            <NamePlace key={`${naming.lat},${naming.lon}`} at={naming} places={places.data ?? []} onDone={() => setNaming(null)} />
          ) : (
            !trip && <div className="mt-2 text-xs text-muted">Clique numa viagem para ver a partida e a chegada; clique numa coordenada para lhe dar nome.</div>
          )}
        </div>
      </div>
    </section>
  )
}
