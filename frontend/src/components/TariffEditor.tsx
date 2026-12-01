import DeleteOutlined from '@mui/icons-material/DeleteOutlined'
import Add from '@mui/icons-material/Add'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip, { type ChipProps } from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import Stack from '@mui/material/Stack'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useId, useRef, useState } from 'react'
import type { DayType, PeriodType, Price, Slot, Tariff } from '../api'
import { currencySymbol, fmtClock, fmtMinutes, intlLocale } from '../format'
import { useLocale, useT, type TFunction } from '../i18n'
import { CELLS, cellsToSlots, isoToText, paintCells, PERIOD_COLOR, PERIODS, slotsToCells, STEP, textToIso } from '../lib/slots'
import { Hint, Label, Segmented } from './ui'

const DAY_TYPES: DayType[] = ['weekday', 'saturday', 'sunday']
const dayRows = (t: TFunction) => DAY_TYPES.map((type) => ({ type, label: t(`tariff.day.${type}`) }))

const summary = (slots: Slot[], t: TFunction) =>
  slots.map((s) => `${t(`period.${s.period}`)} ${fmtMinutes(s.start)}–${fmtMinutes(s.end)}`).join(' · ')

const toMinutes = (clock: string) => {
  const [h, m] = clock.split(':').map(Number)
  return h * 60 + m
}

const timeOptions = (from: number, to: number) => {
  const out: number[] = []
  for (let m = from; m <= to; m += STEP) out.push(m)
  return out
}

function Dot({ period }: { period: PeriodType }) {
  return <Box component="span" aria-hidden="true" sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: PERIOD_COLOR[period], flexShrink: 0 }} />
}

/** Period name as a chip with its colour dot. */
export function PeriodChip({ period, ...props }: { period: PeriodType } & Omit<ChipProps, 'label' | 'icon'>) {
  const t = useT()
  return <Chip size="small" variant="outlined" icon={<Dot period={period} />} label={t(`period.${period}`)} sx={{ pl: 0.75, '& .MuiChip-icon': { ml: 0 } }} {...props} />
}

/** Native select in an MUI field: works with touch pickers on phones and with plain change events. */
function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  const id = useId()
  return (
    <TextField id={id} select label={label} value={value} onChange={(e) => onChange(e.target.value)} slotProps={{ select: { native: true } }} sx={{ minWidth: 112 }}>
      {children}
    </TextField>
  )
}

interface DragState {
  row: DayType
  anchor: number
  base: PeriodType[]
}

interface Props {
  tariff: Tariff
  onChange: (t: Tariff) => void
}

/** Season switch, month chips and the weekly 3 x 96 grid; edits are reported through onChange. */
export function TariffEditor({ tariff, onChange }: Props) {
  const t = useT()
  const ROWS = dayRows(t)
  const MONTHS = t('tariff.monthsShort').split(' ')
  const [seasonIdx, setSeasonIdx] = useState(0)
  const [brush, setBrush] = useState<PeriodType>('vazio')
  const drag = useRef<DragState | null>(null)
  const [painting, setPainting] = useState<{ row: DayType; a: number; b: number } | null>(null)
  const [form, setForm] = useState<{ row: DayType; start: number; end: number; period: PeriodType }>({
    row: 'weekday',
    start: 0,
    end: 420,
    period: 'vazio',
  })
  const [formError, setFormError] = useState<string | null>(null)

  const idx = Math.min(seasonIdx, tariff.seasons.length - 1)
  const season = tariff.seasons[idx]
  if (!season) return null

  function setDay(type: DayType, slots: Slot[]) {
    onChange({
      ...tariff,
      seasons: tariff.seasons.map((s, i) => (i === idx ? { ...s, days: { ...s.days, [type]: slots } } : s)),
    })
  }

  function moveMonth(month: number) {
    onChange({
      ...tariff,
      seasons: tariff.seasons.map((s, i) => ({
        ...s,
        months: i === idx ? [...s.months, month].sort((a, b) => a - b) : s.months.filter((m) => m !== month),
      })),
    })
  }

  const cellAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(CELLS - 1, Math.floor(((e.clientX - r.left) / r.width) * CELLS)))
  }

  function down(row: DayType, e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    const anchor = cellAt(e)
    const base = slotsToCells(season.days[row])
    drag.current = { row, anchor, base }
    e.currentTarget.setPointerCapture(e.pointerId)
    setPainting({ row, a: anchor, b: anchor })
    setDay(row, cellsToSlots(paintCells(base, anchor, anchor, brush)))
  }

  function move(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const at = cellAt(e)
    setPainting({ row: d.row, a: d.anchor, b: at })
    setDay(d.row, cellsToSlots(paintCells(d.base, d.anchor, at, brush)))
  }

  function up() {
    drag.current = null
    setPainting(null)
  }

  function apply() {
    if (form.end <= form.start) {
      setFormError(t('tariff.endAfterStart'))
      return
    }
    setFormError(null)
    setDay(form.row, cellsToSlots(paintCells(slotsToCells(season.days[form.row]), form.start / STEP, form.end / STEP - 1, form.period)))
  }

  const paintingText = painting
    ? `${ROWS.find((r) => r.type === painting.row)?.label}: ${fmtClock(Math.min(painting.a, painting.b) * STEP)}–${fmtClock((Math.max(painting.a, painting.b) + 1) * STEP)} → ${t(`period.${brush}`)}`
    : null

  return (
    <Stack spacing={2.5}>
      <Stack spacing={1.25}>
        <Segmented label={t('tariff.season')} value={String(idx)} options={tariff.seasons.map((s, i) => ({ value: String(i), label: s.name }))} onChange={(v) => setSeasonIdx(Number(v))} />
        <Box>
          <Hint sx={{ mb: 0.75 }}>{t('tariff.monthsHint', { season: season.name })}</Hint>
          <Box role="group" aria-label={t('tariff.monthsAria', { season: season.name })} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {MONTHS.map((name, i) => {
              const month = i + 1
              const mine = season.months.includes(month)
              return mine ? (
                <Chip key={name} label={name} color="primary" aria-pressed title={t('tariff.monthIn', { month: name, season: season.name })} />
              ) : (
                <Chip key={name} label={name} variant="outlined" aria-pressed={false} title={t('tariff.monthMove', { month: name, season: season.name })} onClick={() => moveMonth(month)} />
              )
            })}
          </Box>
        </Box>
      </Stack>

      <Box>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
          <Label>{t('tariff.brush')}</Label>
          <ToggleButtonGroup exclusive size="small" value={brush} aria-label={t('tariff.brushAria')} onChange={(_, v: PeriodType | null) => v && setBrush(v)}>
            {PERIODS.map((p) => (
              <ToggleButton key={p} value={p} sx={{ gap: 0.75 }}>
                <Dot period={p} /> {t(`period.${p}`)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Hint sx={{ fontSize: 12 }}>{t('tariff.brushHint')}</Hint>
        </Stack>

        {ROWS.map(({ type, label }) => (
          <Box key={type} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '92px 1fr' }, columnGap: 1.5, rowGap: 0.5, alignItems: 'center', mb: 1.25 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {label}
            </Typography>
            <Box sx={{ minWidth: 0 }}>
              <Box
                role="group"
                aria-label={`${label}: ${summary(season.days[type], t)}`}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${CELLS}, 1fr)`,
                  height: { xs: 40, sm: 32 },
                  borderRadius: 1.5,
                  overflow: 'hidden',
                  cursor: 'crosshair',
                  touchAction: 'none',
                  userSelect: 'none',
                  border: 1,
                  borderColor: 'divider',
                }}
                onPointerDown={(e) => down(type, e)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
              >
                {slotsToCells(season.days[type]).map((p, i) => (
                  <Box
                    component="span"
                    key={i}
                    aria-hidden="true"
                    title={`${fmtMinutes(i * STEP)} · ${t(`period.${p}`)}`}
                    sx={{
                      bgcolor: PERIOD_COLOR[p],
                      borderLeft: i === 0 ? 0 : i % 4 === 0 ? '1px solid var(--card)' : 0,
                      opacity: painting?.row === type && i >= Math.min(painting.a, painting.b) && i <= Math.max(painting.a, painting.b) ? 0.75 : 1,
                    }}
                  />
                ))}
              </Box>
              <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.25, lineHeight: 1.4 }}>
                {summary(season.days[type], t)}
              </Typography>
            </Box>
          </Box>
        ))}
        <Box aria-hidden="true" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '92px 1fr' }, columnGap: 1.5 }}>
          <Box sx={{ display: { xs: 'none', sm: 'block' } }} />
          <Box sx={{ position: 'relative', height: 16, fontSize: 10, color: 'text.secondary' }}>
            {Array.from({ length: 13 }, (_, k) => k * 2).map((h) => (
              <Box
                component="span"
                key={h}
                sx={{
                  position: 'absolute',
                  left: `${(h / 24) * 100}%`,
                  transform: h === 0 ? 'none' : h === 24 ? 'translateX(-100%)' : 'translateX(-50%)',
                  display: { xs: h % 6 === 0 ? 'inline' : 'none', sm: 'inline' },
                }}
              >
                {fmtMinutes(h * 60)}
              </Box>
            ))}
          </Box>
        </Box>
        <Box role="status" sx={{ minHeight: 22, mt: 0.5 }}>
          {paintingText && (
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {paintingText}
            </Typography>
          )}
        </Box>
      </Box>

      <Box component="fieldset" sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 2, m: 0, minWidth: 0 }}>
        <Box component="legend" sx={{ px: 0.5 }}>
          <Label>{t('tariff.byHours')}</Label>
        </Box>
        <Hint sx={{ mb: 1.5 }}>{t('tariff.byHoursHint')}</Hint>
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(120px, 1fr)) auto' }, alignItems: 'center' }}>
          <SelectField label={t('tariff.row')} value={form.row} onChange={(v) => setForm({ ...form, row: v as DayType })}>
            {ROWS.map((r) => (
              <option key={r.type} value={r.type}>
                {r.label}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('tariff.period')} value={form.period} onChange={(v) => setForm({ ...form, period: v as PeriodType })}>
            {PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`period.${p}`)}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('tariff.start')} value={fmtClock(form.start)} onChange={(v) => setForm({ ...form, start: toMinutes(v) })}>
            {timeOptions(0, 1440 - STEP).map((m) => (
              <option key={m}>{fmtClock(m)}</option>
            ))}
          </SelectField>
          <SelectField label={t('tariff.end')} value={fmtClock(form.end)} onChange={(v) => setForm({ ...form, end: toMinutes(v) })}>
            {timeOptions(STEP, 1440).map((m) => (
              <option key={m}>{fmtClock(m)}</option>
            ))}
          </SelectField>
          <Button variant="outlined" onClick={apply} sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, height: 40 }}>
            {t('tariff.apply')}
          </Button>
        </Box>
        {formError && (
          <Typography role="alert" variant="body2" sx={{ color: 'error.main', mt: 1 }}>
            {formError}
          </Typography>
        )}
      </Box>
    </Stack>
  )
}

// ---- prices -------------------------------------------------------------------------------------------------------

/** Date text input in the chosen date order; reports an ISO date once the text is a real calendar date and follows `value` when it changes. */
function DateField({ value, onChange, label }: { value: string; onChange: (iso: string) => void; label: string }) {
  const { t, locale } = useLocale()
  const order = locale.date_format
  const pattern = t(`tariff.datePattern.${order}`)
  const [text, setText] = useState(isoToText(value, order))
  const [seenOrder, setSeenOrder] = useState(order)
  if (order !== seenOrder) {
    setSeenOrder(order)
    setText(isoToText(value, order))
  }
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setText(isoToText(value, order))
  }
  const valid = textToIso(text, order) !== null
  return (
    <TextField
      value={text}
      error={!valid}
      helperText={valid ? undefined : t('tariff.invalidDate', { pattern })}
      placeholder={pattern}
      sx={{ width: 136 }}
      slotProps={{ htmlInput: { 'aria-label': label, inputMode: 'numeric' } }}
      onChange={(e) => {
        setText(e.target.value)
        const iso = textToIso(e.target.value, order)
        if (iso) onChange(iso)
      }}
      onBlur={() => setText(isoToText(value, order))}
    />
  )
}

// Stable client-side row ids (never sent to the backend): rows keep their identity when others are removed.
const rowIds = new WeakMap<Price, number>()
let nextRowId = 0
const rowId = (p: Price) => {
  let id = rowIds.get(p)
  if (id === undefined) rowIds.set(p, (id = nextRowId++))
  return id
}
const withId = (next: Price, from?: Price): Price => {
  rowIds.set(next, from ? rowId(from) : nextRowId++)
  return next
}

interface PriceProps {
  prices: Price[]
  today: string // ISO date (Azores)
  onChange: (prices: Price[]) => void
  vatPct?: number // when given, each row also shows the price with IVA
}

/** Prices per period, newest first; the latest one already valid is marked "em vigor". */
export function PriceTable({ prices, today, onChange, vatPct }: PriceProps) {
  const t = useT()
  const unit = `${currencySymbol()}/kWh`
  const kwhFmt = new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: 4, maximumFractionDigits: 4 })
  const update = (i: number, patch: Partial<Price>) => onChange(prices.map((p, k) => (k === i ? withId({ ...p, ...patch }, p) : p)))
  const withVat = vatPct !== undefined && Number.isFinite(vatPct)
  return (
    <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', xl: 'repeat(3, minmax(0, 1fr))' } }}>
      {PERIODS.map((period) => {
        const rows = prices
          .map((p, i) => ({ p, i }))
          .filter((r) => r.p.period === period)
          .sort((a, b) => b.p.valid_from.localeCompare(a.p.valid_from))
        const current = rows.find((r) => r.p.valid_from <= today)?.i
        return (
          <Box key={period} sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
              <PeriodChip period={period} />
              <Button size="small" startIcon={<Add />} onClick={() => onChange([...prices, withId({ period, eur_kwh: rows[0]?.p.eur_kwh ?? 0, valid_from: today })])}>
                {t('tariff.addPrice')}
              </Button>
            </Stack>
            {rows.length === 0 ? (
              <Hint sx={{ mb: 1 }}>{t('tariff.noPrices')}</Hint>
            ) : (
              <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>
                <Table size="small" sx={{ minWidth: 330, '& td, & th': { px: 1 } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('tariff.priceNoVat')}</TableCell>
                      <TableCell>{t('tariff.since')}</TableCell>
                      <TableCell padding="none" />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map(({ p, i }) => (
                      <TableRow key={rowId(p)} sx={{ verticalAlign: 'top', '&:last-child td': { borderBottom: 0 } }}>
                        <TableCell>
                          <TextField
                            type="number"
                            value={Number.isFinite(p.eur_kwh) ? p.eur_kwh : ''}
                            onChange={(e) => update(i, { eur_kwh: e.target.value === '' ? NaN : Number(e.target.value) })}
                            sx={{ width: 140 }}
                            slotProps={{
                              htmlInput: { 'aria-label': t('tariff.priceAria', { period: t(`period.${period}`), unit }), min: 0, step: 0.0001 },
                              input: { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> },
                            }}
                          />
                          {withVat && Number.isFinite(p.eur_kwh) && (
                            <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.25 }}>
                              {t('tariff.withVat', { price: kwhFmt.format(p.eur_kwh * (1 + vatPct / 100)), unit })}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <DateField label={t('tariff.validFrom', { period: t(`period.${period}`) })} value={p.valid_from} onChange={(iso) => update(i, { valid_from: iso })} />
                          {i === current && <Chip size="small" color="success" variant="outlined" label={t('tariff.current')} sx={{ mt: 0.5, display: 'flex', width: 'fit-content' }} />}
                        </TableCell>
                        <TableCell padding="none" sx={{ pt: 0.5 }}>
                          <IconButton aria-label={t('tariff.removePrice', { period: t(`period.${period}`) })} onClick={() => onChange(prices.filter((_, k) => k !== i))}>
                            <DeleteOutlined fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Box>
        )
      })}
    </Box>
  )
}
