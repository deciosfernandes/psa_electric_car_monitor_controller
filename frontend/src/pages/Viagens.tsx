import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Divider from '@mui/material/Divider'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useTheme } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState, type KeyboardEvent, type ReactNode } from 'react'
import { apiGet, apiSend, type Consumption, type Place, type Trip } from '../api'
import { MiniMap, type LatLon } from '../components/MiniMap'
import { MonthNav } from '../components/MonthNav'
import { Pager } from '../components/Pager'
import { PlaceBadge } from '../components/PlaceBadge'
import { CardGrid, Hint, PageHeader, StatCard } from '../components/ui'
import { fmtDate, fmtHour, fmtKm, fmtNum } from '../format'
import { PAGE_SIZE, pageQuery } from '../lib/paging'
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
    <Stack
      component="form"
      spacing={1.5}
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim() !== '') save.mutate()
      }}
    >
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        Novo local em {at.lat.toFixed(4)}, {at.lon.toFixed(4)} (raio 150 m; ajuste em Definições → Locais)
      </Typography>
      <TextField size="small" label="Nome do local" placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} autoFocus fullWidth />
      <TextField
        select
        size="small"
        label="Tipo de local"
        value={kind}
        onChange={(e) => setKind(e.target.value as Place['kind'])}
        fullWidth
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        <option value="other">Outro</option>
        {!taken('home') && <option value="home">Casa</option>}
        {!taken('work') && <option value="work">Trabalho</option>}
      </TextField>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" type="submit" loading={save.isPending} disabled={name.trim() === ''}>
          Guardar
        </Button>
        <Button type="button" onClick={onDone}>
          Cancelar
        </Button>
      </Stack>
      {save.isError && (
        <Alert severity="error" role="alert">
          {save.error instanceof Error ? save.error.message : 'Erro ao guardar'}
        </Alert>
      )}
    </Stack>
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
  return (
    <CardGrid cols={4}>
      <StatCard label="Viagens" value={String(d.trips)} note={d.trips > 0 ? `média ${fmtKm(d.km / d.trips)}` : undefined} />
      <StatCard label="Distância" value={fmtKm(d.km)} />
      <StatCard label="Energia" value={fmtNum(d.kwh)} unit="kWh" />
      <StatCard label="Consumo médio" value={d.kwh_100km != null ? fmtNum(d.kwh_100km) : '—'} unit="kWh/100 km" />
    </CardGrid>
  )
}

/** Props that make a row or card a keyboard-operable disclosure. */
const toggleProps = (open: boolean, onToggle: () => void) => ({
  tabIndex: 0,
  'aria-expanded': open,
  onClick: onToggle,
  onKeyDown: (e: KeyboardEvent) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      onToggle()
    }
  },
})

function Battery({ t }: { t: Trip }) {
  if (t.soc_start == null || t.soc_end == null) return <>—</>
  return (
    <>
      {Math.round(t.soc_start)} % → {Math.round(t.soc_end)} %
      <Typography component="span" variant="caption" sx={{ ml: 0.5, color: 'text.secondary' }}>
        (−{Math.round(t.soc_start - t.soc_end)} %{t.kwh != null && `, ${fmtNum(t.kwh)} kWh`})
      </Typography>
    </>
  )
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Typography component="dt" variant="body2" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0 }}>
        {children}
      </Typography>
    </>
  )
}

export default function Viagens() {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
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
  if (list.isError) return <Alert severity="error">Não foi possível obter as viagens.</Alert>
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
  const empty = list.isPending ? 'A carregar…' : `Sem viagens em ${monthLabel(month)}.`

  const route = (t: Trip) => (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5 }}>
      <PlaceBadge kind={t.from_kind} name={t.from_name} lat={t.from_lat} lon={t.from_lon} onName={nameAt(t.id, t.from_lat, t.from_lon)} />
      <Box component="span" sx={{ color: 'text.secondary' }}>
        →
      </Box>
      <PlaceBadge kind={t.to_kind} name={t.to_name} lat={t.to_lat} lon={t.to_lon} onName={nameAt(t.id, t.to_lat, t.to_lon)} />
    </Box>
  )

  // Inline detail of the open trip: map (start green, end red) and details, or the naming form.
  const detail = (t: Trip) => {
    const markers = naming ? [naming] : [...point(t.from_lat, t.from_lon), ...point(t.to_lat, t.to_lon)]
    return (
      <Box onClick={(e) => e.stopPropagation()} sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, cursor: 'default' }}>
        {markers.length > 0 ? (
          <MiniMap markers={markers} />
        ) : (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Sem posição registada para esta viagem.
          </Typography>
        )}
        {naming ? (
          <NamePlace key={`${naming.lat},${naming.lon}`} at={naming} places={places.data ?? []} onDone={() => setNaming(null)} />
        ) : (
          <Box>
            <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 0.5, alignContent: 'start' }}>
              <Detail label="Partida">≈ {fmtHour(t.departed_at)}</Detail>
              <Detail label="Chegada">≈ {fmtHour(t.arrived_at)}</Detail>
              <Detail label="Duração">{duration(t.departed_at, t.arrived_at)}</Detail>
              <Detail label="Energia">{t.kwh != null ? `${fmtNum(t.kwh)} kWh` : '—'}</Detail>
            </Box>
            {markers.length === 2 && (
              <Typography variant="caption" component="div" sx={{ mt: 1, color: 'text.secondary' }}>
                No mapa: verde = partida, vermelho = chegada.
              </Typography>
            )}
            {(unnamed(t.from_kind, t.from_name, t.from_lat) || unnamed(t.to_kind, t.to_name, t.to_lat)) && (
              <Typography variant="caption" component="div" sx={{ mt: 1, color: 'text.secondary' }}>
                Clique numa coordenada sublinhada para lhe dar nome.
              </Typography>
            )}
          </Box>
        )}
      </Box>
    )
  }

  const note = 'Horas e distâncias aproximadas (≈): deduzidas das leituras periódicas do carro.'

  return (
    <Box component="section">
      <PageHeader title="Viagens" actions={<MonthNav month={month} current={current} onChange={changeMonth} />} />
      <MonthStats month={month} today={today} />
      {phone ? (
        <Stack spacing={1.25}>
          {rows.map((t) => {
            const open = selected === t.id
            return (
              <Card
                key={t.id}
                {...toggleProps(open, () => toggle(t.id))}
                sx={{ cursor: 'pointer', borderColor: open ? 'primary.main' : undefined, '&:focus-visible': { outline: 2, outlineColor: 'primary.main' } }}
              >
                <CardContent sx={{ '&:last-child': { pb: 2 } }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <Typography variant="subtitle2">{fmtDate(t.departed_at)}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      ≈ {fmtHour(t.departed_at)} · {duration(t.departed_at, t.arrived_at)}
                    </Typography>
                  </Stack>
                  <Box sx={{ mt: 1 }}>{route(t)}</Box>
                  <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <Typography variant="h6" component="div">
                      ≈ {fmtNum(t.km)} km
                    </Typography>
                    <Typography variant="body2" component="div">
                      {t.kwh_100km != null ? `${fmtNum(t.kwh_100km)} kWh/100 km` : '—'}
                    </Typography>
                  </Stack>
                  <Typography variant="body2" component="div" sx={{ color: 'text.secondary' }}>
                    <Battery t={t} />
                  </Typography>
                  {open && (
                    <Box sx={{ mt: 1.5 }}>
                      <Divider sx={{ mb: 1.5 }} />
                      {detail(t)}
                    </Box>
                  )}
                </CardContent>
              </Card>
            )
          })}
          {rows.length === 0 && (
            <Card>
              <CardContent>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {empty}
                </Typography>
              </CardContent>
            </Card>
          )}
          <Pager page={page} hasNext={hasNext} onPage={setPage} />
          <Hint>{note} Toque numa viagem para ver o mapa.</Hint>
        </Stack>
      ) : (
        <Card>
          <TableContainer>
            <Table size="small" aria-label="Viagens">
              <TableHead>
                <TableRow>
                  <TableCell>Data</TableCell>
                  <TableCell>Percurso</TableCell>
                  <TableCell align="right">Distância</TableCell>
                  <TableCell>Bateria</TableCell>
                  <TableCell align="right">kWh/100 km</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((t) => {
                  const open = selected === t.id
                  return (
                    <Fragment key={t.id}>
                      <TableRow hover selected={open} {...toggleProps(open, () => toggle(t.id))} sx={{ cursor: 'pointer', '& > td': open ? { borderBottom: 0 } : {} }}>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <div>{fmtDate(t.departed_at)}</div>
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            ≈ {fmtHour(t.departed_at)} · {duration(t.departed_at, t.arrived_at)}
                          </Typography>
                        </TableCell>
                        <TableCell>{route(t)}</TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          ≈ {fmtNum(t.km)} km
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <Battery t={t} />
                        </TableCell>
                        <TableCell align="right">{t.kwh_100km != null ? fmtNum(t.kwh_100km) : '—'}</TableCell>
                      </TableRow>
                      {open && (
                        <TableRow>
                          <TableCell colSpan={5} sx={{ pt: 1, pb: 2 }}>
                            {detail(t)}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  )
                })}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} sx={{ color: 'text.secondary' }}>
                      {empty}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <CardContent sx={{ '&:last-child': { pb: 2 } }}>
            <Pager page={page} hasNext={hasNext} onPage={setPage} />
            <Hint sx={{ mt: 1.5 }}>{note} Clique numa viagem para ver o mapa.</Hint>
          </CardContent>
        </Card>
      )}
    </Box>
  )
}
