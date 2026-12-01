import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Divider from '@mui/material/Divider'
import LinearProgress from '@mui/material/LinearProgress'
import Link from '@mui/material/Link'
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
import { Fragment, useState, type KeyboardEvent } from 'react'
import { apiGet, apiSend, type ChargeSample, type ChargeSession, type ChargeSummary } from '../api'
import { ChargeCurve } from '../components/ChargeCurve'
import { MonthNav } from '../components/MonthNav'
import { Pager } from '../components/Pager'
import { PlaceBadge } from '../components/PlaceBadge'
import { CardGrid, Hint, PageHeader, StatCard } from '../components/ui'
import { currencySymbol, fmtDate, fmtHour, fmtMoney, fmtNum, fmtPct } from '../format'
import { useT, type TFunction } from '../i18n'
import { PAGE_SIZE, pageQuery } from '../lib/paging'
import { azoresMonth, monthLabel } from '../lib/period'

function PriceEditor({ id, onDone }: { id: number; onDone: () => void }) {
  const t = useT()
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
    <Box
      component="form"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        const n = Number(value.replace(',', '.'))
        if (value.trim() !== '' && Number.isFinite(n) && n >= 0) save.mutate(n)
      }}
      sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75 }}
    >
      <TextField
        size="small"
        placeholder={`${currencySymbol()}/kWh`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
        slotProps={{ htmlInput: { 'aria-label': t('charges.priceAria', { symbol: currencySymbol() }), inputMode: 'decimal' } }}
        sx={{ width: 96 }}
      />
      <Button size="small" variant="contained" type="submit" loading={save.isPending}>
        {t('common.save')}
      </Button>
      <Button size="small" type="button" onClick={onDone}>
        {t('common.cancel')}
      </Button>
      {save.isError && (
        <Typography role="alert" variant="caption" sx={{ color: 'error.main' }}>
          {t('charges.saveError')}
        </Typography>
      )}
    </Box>
  )
}

/** Cost of one charge, with "definir/alterar preço" for sessions whose price is unknown or set per place. */
function Cost({ c, editing, onEdit, onDone }: { c: ChargeSession; editing: boolean; onEdit: () => void; onDone: () => void }) {
  const t = useT()
  if (editing) return <PriceEditor id={c.id} onDone={onDone} />
  const edit = (text: string, sx?: object) => (
    <Link
      component="button"
      type="button"
      variant="body2"
      onClick={(e) => {
        e.stopPropagation()
        onEdit()
      }}
      sx={sx}
    >
      {text}
    </Link>
  )
  if (c.cost_eur === null) return edit(t('charges.setPrice'))
  return (
    <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
      <span>
        {c.partial ? '≈ ' : ''}
        {fmtMoney(c.cost_eur)}
      </span>
      {c.place_kind === 'other' && edit(t('charges.changePrice'), { ml: 1, fontSize: 12, color: 'text.secondary' })}
    </Box>
  )
}

/** Rewrites kWh and cost of ended charges since a date with the current tariff, IVA, capacity and place prices. */
function Recalculate({ today }: { today: Date }) {
  const t = useT()
  const qc = useQueryClient()
  const [since, setSince] = useState(() => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`)
  const run = useMutation({
    mutationFn: () => apiSend<{ updated: number }>('POST', '/api/charges/recalculate', { since }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['charges'] })
      void qc.invalidateQueries({ queryKey: ['charges-summary'] })
    },
  })
  // Rarely needed: tucked away, collapsed, at the bottom of the page.
  return (
    <Accordion disableGutters sx={{ mt: 1.75 }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('charges.recalcTitle')}
        </Typography>
      </AccordionSummary>
      <AccordionDetails>
        <Box
          component="form"
          onSubmit={(e) => {
            e.preventDefault()
            if (since) run.mutate()
          }}
          sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}
        >
          <TextField
            size="small"
            type="date"
            label={t('charges.recalcSince')}
            value={since}
            onChange={(e) => setSince(e.target.value)}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'aria-label': t('charges.recalcSinceAria') } }}
          />
          <Button variant="outlined" type="submit" loading={run.isPending} disabled={!since}>
            {t('charges.recalc')}
          </Button>
          {run.isSuccess && <Typography variant="body2">{t('charges.recalcDone', { count: run.data.updated })}</Typography>}
          {run.isError && (
            <Typography role="alert" variant="body2" sx={{ color: 'error.main' }}>
              {run.error instanceof Error ? run.error.message : t('charges.recalcError')}
            </Typography>
          )}
        </Box>
        <Hint sx={{ mt: 1.5 }}>
          {t('charges.recalcHint')}
        </Hint>
      </AccordionDetails>
    </Accordion>
  )
}

const hours = (c: ChargeSession, t: TFunction) => `${fmtHour(c.started_at)} → ${c.ended_at ? fmtHour(c.ended_at) : t('charges.ongoing')}`
const battery = (c: ChargeSession) => `${fmtPct(Math.round(c.soc_start))} → ${c.soc_end != null ? fmtPct(Math.round(c.soc_end)) : '—'}`
const energy = (c: ChargeSession) => (c.kwh != null ? `${c.partial ? '≈ ' : ''}${fmtNum(c.kwh)}` : '—')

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

export default function Cargas() {
  const t = useT()
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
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

  if (list.isError || summary.isError) return <Alert severity="error">{t('charges.loadError')}</Alert>
  const rows = (list.data ?? []).slice(0, PAGE_SIZE)
  const hasNext = (list.data?.length ?? 0) > PAGE_SIZE
  const s = summary.data
  // The summary counts unknown-cost sessions as 0 EUR: the totals are exact only when every session of the month is complete and priced.
  const inexact = s != null && (s.unpriced > 0 || s.partial > 0)
  const approx = inexact ? '≈ ' : ''
  const empty = list.isPending ? t('charges.loading') : t('charges.empty', { month: monthLabel(month) })
  const cost = (c: ChargeSession) => (
    <Cost c={c} editing={editing === c.id} onEdit={() => setEditing(c.id)} onDone={() => setEditing(null)} />
  )
  const curve = samples.isPending ? (
    <Typography variant="caption" component="div" sx={{ py: 3, textAlign: 'center', color: 'text.secondary' }}>
      {t('charges.loadingCurve')}
    </Typography>
  ) : (
    <ChargeCurve samples={samples.data ?? []} />
  )

  return (
    <Box component="section">
      <PageHeader title={t('charges.title')} actions={<MonthNav month={month} current={current} onChange={changeMonth} />} />
      {s && (
        <CardGrid cols={4}>
          <StatCard label={t('charges.charged')} value={`${approx}${fmtNum(s.kwh)}`} unit="kWh" />
          <StatCard label={t('charges.cost')} value={`${approx}${fmtMoney(s.cost_eur)}`} note={inexact ? t('charges.inexact') : undefined} />
          <StatCard label={t('charges.workHome')} value={`${fmtPct(s.work_pct)} / ${fmtPct(s.home_pct)}`}>
            <LinearProgress
              variant="determinate"
              value={Math.min(100, Math.max(0, s.work_pct))}
              color="success"
              aria-label={t('charges.workShare')}
              sx={{ mt: 1.5, height: 8, borderRadius: 4 }}
            />
          </StatCard>
          <StatCard label={t('charges.avgHome', { symbol: currencySymbol() })} value={s.avg_home_eur_kwh != null ? fmtMoney(s.avg_home_eur_kwh) : '—'} />
        </CardGrid>
      )}

      {phone ? (
        <Stack spacing={1.25}>
          {rows.map((c) => {
            const open = selected === c.id
            return (
              <Card
                key={c.id}
                {...toggleProps(open, () => toggle(c.id))}
                sx={{ cursor: 'pointer', borderColor: open ? 'primary.main' : undefined, '&:focus-visible': { outline: 2, outlineColor: 'primary.main' } }}
              >
                <CardContent sx={{ '&:last-child': { pb: 2 } }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                    <Typography variant="subtitle2">{fmtDate(c.started_at)}</Typography>
                    <PlaceBadge kind={c.place_kind} name={c.place_name} />
                  </Stack>
                  <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
                    {hours(c, t)} · {battery(c)}
                  </Typography>
                  <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <Typography variant="h6" component="div">
                      <span>{energy(c)}</span>
                      <Typography component="span" variant="body2" sx={{ ml: 0.5, color: 'text.secondary' }}>
                        kWh
                      </Typography>
                    </Typography>
                    {cost(c)}
                  </Stack>
                  {open && (
                    <Box onClick={(e) => e.stopPropagation()} sx={{ mt: 1.5, cursor: 'default' }}>
                      <Divider sx={{ mb: 1 }} />
                      {curve}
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
          {rows.length > 0 && selected === null && <Hint sx={{ mt: 1.5 }}>{t('charges.tapHint')}</Hint>}
        </Stack>
      ) : (
        <Card>
          <TableContainer>
            <Table size="small" aria-label={t('charges.title')}>
              <TableHead>
                <TableRow>
                  <TableCell>{t('charges.colDate')}</TableCell>
                  <TableCell>{t('charges.colPlace')}</TableCell>
                  <TableCell>{t('charges.colStartEnd')}</TableCell>
                  <TableCell>{t('charges.colBattery')}</TableCell>
                  <TableCell align="right">kWh</TableCell>
                  <TableCell>{t('charges.cost')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((c) => {
                  const open = selected === c.id
                  return (
                    <Fragment key={c.id}>
                      <TableRow hover selected={open} {...toggleProps(open, () => toggle(c.id))} sx={{ cursor: 'pointer', '& > td': open ? { borderBottom: 0 } : {} }}>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(c.started_at)}</TableCell>
                        <TableCell>
                          <PlaceBadge kind={c.place_kind} name={c.place_name} />
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{hours(c, t)}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{battery(c)}</TableCell>
                        <TableCell align="right">{energy(c)}</TableCell>
                        <TableCell>{cost(c)}</TableCell>
                      </TableRow>
                      {open && (
                        <TableRow>
                          <TableCell colSpan={6} sx={{ pt: 0, pb: 2 }}>
                            {curve}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  )
                })}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} sx={{ color: 'text.secondary' }}>
                      {empty}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <CardContent sx={{ '&:last-child': { pb: 2 } }}>
            <Pager page={page} hasNext={hasNext} onPage={setPage} />
            {rows.length > 0 && selected === null && <Hint sx={{ mt: 1.5 }}>{t('charges.clickHint')}</Hint>}
          </CardContent>
        </Card>
      )}
      <Recalculate today={today} />
    </Box>
  )
}
