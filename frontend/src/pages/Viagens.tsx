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
import { CardGrid, ConfirmButton, Hint, PageHeader, StatCard } from '../components/ui'
import { consumptionUnit, distanceUnit, distanceValue, fmtConsumption, fmtDate, fmtDistance, fmtHour, fmtNum, fmtPct, per100Value } from '../format'
import { useT, type TFunction } from '../i18n'
import { PAGE_SIZE, pageQuery } from '../lib/paging'
import { azoresDay, azoresMonth, monthLabel, shiftDay, shiftMonth } from '../lib/period'

const point = (lat: number | null, lon: number | null): LatLon[] => (lat != null && lon != null ? [{ lat, lon }] : [])

/** Creates a place at an unnamed trip coordinate; the backend then names every trip end inside its radius. */
function NamePlace({ at, places, onDone }: { at: LatLon; places: Place[]; onDone: () => void }) {
  const t = useT()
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
        {t('trips.newPlaceAt', { lat: at.lat.toFixed(4), lon: at.lon.toFixed(4) })}
      </Typography>
      <TextField size="small" label={t('trips.placeName')} placeholder={t('trips.name')} value={name} onChange={(e) => setName(e.target.value)} autoFocus fullWidth />
      <TextField
        select
        size="small"
        label={t('trips.placeKind')}
        value={kind}
        onChange={(e) => setKind(e.target.value as Place['kind'])}
        fullWidth
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        <option value="other">{t('place.other')}</option>
        {!taken('home') && <option value="home">{t('place.home')}</option>}
        {!taken('work') && <option value="work">{t('place.work')}</option>}
      </TextField>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" type="submit" loading={save.isPending} disabled={name.trim() === ''}>
          {t('common.save')}
        </Button>
        <Button type="button" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </Stack>
      {save.isError && (
        <Alert severity="error" role="alert">
          {save.error instanceof Error ? save.error.message : t('trips.saveError')}
        </Alert>
      )}
    </Stack>
  )
}

const unnamed = (kind: string, name: string | null, lat: number | null) => kind === 'other' && !name && lat != null

const duration = (a: string, b: string, t: TFunction) => {
  const min = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000)
  return min >= 60
    ? t('trips.durationHours', { h: String(Math.floor(min / 60)), m: String(min % 60).padStart(2, '0') })
    : t('trips.durationMin', { m: String(min) })
}

function MonthStats({ month, today }: { month: string; today: string }) {
  const t = useT()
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
      <StatCard label={t('trips.title')} value={String(d.trips)} note={d.trips > 0 ? t('trips.average', { distance: fmtDistance(d.km / d.trips) }) : undefined} />
      <StatCard label={t('trips.distance')} value={fmtDistance(d.km)} />
      <StatCard label={t('trips.energy')} value={fmtNum(d.kwh)} unit="kWh" />
      <StatCard label={t('trips.avgConsumption')} value={d.kwh_100km != null ? fmtNum(per100Value(d.kwh_100km)) : '—'} unit={consumptionUnit()} />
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

function Battery({ trip }: { trip: Trip }) {
  useT() // re-render on locale change (number formats)
  if (trip.soc_start == null || trip.soc_end == null) return <>—</>
  return (
    <>
      {fmtPct(Math.round(trip.soc_start))} → {fmtPct(Math.round(trip.soc_end))}
      <Typography component="span" variant="caption" sx={{ ml: 0.5, color: 'text.secondary' }}>
        (−{fmtPct(Math.round(trip.soc_start - trip.soc_end))}
        {trip.kwh != null && `, ${fmtNum(trip.kwh)} kWh`})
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
  const t = useT()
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
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: (id: number) => apiSend('DELETE', `/api/trips/${id}`),
    onSuccess: () => {
      setSelected(null)
      void qc.invalidateQueries({ queryKey: ['trips'] })
      void qc.invalidateQueries({ queryKey: ['consumption'] })
    },
  })
  if (list.isError) return <Alert severity="error">{t('trips.loadError')}</Alert>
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
  const empty = list.isPending ? t('trips.loading') : t('trips.empty', { month: monthLabel(month) })
  const tripKm = (km: number) => `≈ ${fmtNum(distanceValue(km))} ${distanceUnit()}`

  const route = (trip: Trip) => (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5 }}>
      <PlaceBadge kind={trip.from_kind} name={trip.from_name} lat={trip.from_lat} lon={trip.from_lon} onName={nameAt(trip.id, trip.from_lat, trip.from_lon)} />
      <Box component="span" sx={{ color: 'text.secondary' }}>
        →
      </Box>
      <PlaceBadge kind={trip.to_kind} name={trip.to_name} lat={trip.to_lat} lon={trip.to_lon} onName={nameAt(trip.id, trip.to_lat, trip.to_lon)} />
    </Box>
  )

  // Inline detail of the open trip: map (start green, end red) and details, or the naming form.
  const detail = (trip: Trip) => {
    const markers = naming ? [naming] : [...point(trip.from_lat, trip.from_lon), ...point(trip.to_lat, trip.to_lon)]
    return (
      <Box onClick={(e) => e.stopPropagation()} sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, cursor: 'default' }}>
        {markers.length > 0 ? (
          <MiniMap markers={markers} />
        ) : (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('trips.noPosition')}
          </Typography>
        )}
        {naming ? (
          <NamePlace key={`${naming.lat},${naming.lon}`} at={naming} places={places.data ?? []} onDone={() => setNaming(null)} />
        ) : (
          <Box>
            <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 0.5, alignContent: 'start' }}>
              <Detail label={t('trips.departure')}>≈ {fmtHour(trip.departed_at)}</Detail>
              <Detail label={t('trips.arrival')}>≈ {fmtHour(trip.arrived_at)}</Detail>
              <Detail label={t('trips.duration')}>{duration(trip.departed_at, trip.arrived_at, t)}</Detail>
              <Detail label={t('trips.energy')}>{trip.kwh != null ? `${fmtNum(trip.kwh)} kWh` : '—'}</Detail>
            </Box>
            {markers.length === 2 && (
              <Typography variant="caption" component="div" sx={{ mt: 1, color: 'text.secondary' }}>
                {t('trips.mapLegend')}
              </Typography>
            )}
            {(unnamed(trip.from_kind, trip.from_name, trip.from_lat) || unnamed(trip.to_kind, trip.to_name, trip.to_lat)) && (
              <Typography variant="caption" component="div" sx={{ mt: 1, color: 'text.secondary' }}>
                {t('trips.nameHint')}
              </Typography>
            )}
            <Box sx={{ mt: 1.5 }}>
              <ConfirmButton size="small" color="error" question={t('trips.deleteQuestion')} disabled={remove.isPending} onConfirm={() => remove.mutate(trip.id)}>
                {t('trips.delete')}
              </ConfirmButton>
            </Box>
            {remove.isError && (
              <Alert severity="error" role="alert" sx={{ mt: 1 }}>
                {t('trips.deleteError')}
              </Alert>
            )}
          </Box>
        )}
      </Box>
    )
  }

  const note = t('trips.approxNote')

  return (
    <Box component="section">
      <PageHeader title={t('trips.title')} actions={<MonthNav month={month} current={current} onChange={changeMonth} />} />
      <MonthStats month={month} today={today} />
      {phone ? (
        <Stack spacing={1.25}>
          {rows.map((trip) => {
            const open = selected === trip.id
            return (
              <Card
                key={trip.id}
                {...toggleProps(open, () => toggle(trip.id))}
                sx={{ cursor: 'pointer', borderColor: open ? 'primary.main' : undefined, '&:focus-visible': { outline: 2, outlineColor: 'primary.main' } }}
              >
                <CardContent sx={{ '&:last-child': { pb: 2 } }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <Typography variant="subtitle2">{fmtDate(trip.departed_at)}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      ≈ {fmtHour(trip.departed_at)} · {duration(trip.departed_at, trip.arrived_at, t)}
                    </Typography>
                  </Stack>
                  <Box sx={{ mt: 1 }}>{route(trip)}</Box>
                  <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <Typography variant="h6" component="div">
                      {tripKm(trip.km)}
                    </Typography>
                    <Typography variant="body2" component="div">
                      {trip.kwh_100km != null ? fmtConsumption(trip.kwh_100km) : '—'}
                    </Typography>
                  </Stack>
                  <Typography variant="body2" component="div" sx={{ color: 'text.secondary' }}>
                    <Battery trip={trip} />
                  </Typography>
                  {open && (
                    <Box sx={{ mt: 1.5 }}>
                      <Divider sx={{ mb: 1.5 }} />
                      {detail(trip)}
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
          <Hint>
            {note} {t('trips.tapHint')}
          </Hint>
        </Stack>
      ) : (
        <Card>
          <TableContainer>
            <Table size="small" aria-label={t('trips.title')}>
              <TableHead>
                <TableRow>
                  <TableCell>{t('trips.colDate')}</TableCell>
                  <TableCell>{t('trips.colRoute')}</TableCell>
                  <TableCell align="right">{t('trips.distance')}</TableCell>
                  <TableCell>{t('trips.colBattery')}</TableCell>
                  <TableCell align="right">{consumptionUnit()}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((trip) => {
                  const open = selected === trip.id
                  return (
                    <Fragment key={trip.id}>
                      <TableRow hover selected={open} {...toggleProps(open, () => toggle(trip.id))} sx={{ cursor: 'pointer', '& > td': open ? { borderBottom: 0 } : {} }}>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <div>{fmtDate(trip.departed_at)}</div>
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            ≈ {fmtHour(trip.departed_at)} · {duration(trip.departed_at, trip.arrived_at, t)}
                          </Typography>
                        </TableCell>
                        <TableCell>{route(trip)}</TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {tripKm(trip.km)}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <Battery trip={trip} />
                        </TableCell>
                        <TableCell align="right">{trip.kwh_100km != null ? fmtNum(per100Value(trip.kwh_100km)) : '—'}</TableCell>
                      </TableRow>
                      {open && (
                        <TableRow>
                          <TableCell colSpan={5} sx={{ pt: 1, pb: 2 }}>
                            {detail(trip)}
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
            <Hint sx={{ mt: 1.5 }}>
              {note} {t('trips.clickHint')}
            </Hint>
          </CardContent>
        </Card>
      )}
    </Box>
  )
}
