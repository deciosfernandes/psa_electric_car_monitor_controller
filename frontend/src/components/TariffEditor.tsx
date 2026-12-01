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
import { fmtClock, fmtMinutes } from '../format'
import { CELLS, cellsToSlots, isoToPt, paintCells, PERIOD_COLOR, PERIODS, ptToIso, slotsToCells, STEP } from '../lib/slots'
import { Hint, Label, Segmented } from './ui'

const ROWS: { type: DayType; label: string }[] = [
  { type: 'weekday', label: 'Dias úteis' },
  { type: 'saturday', label: 'Sábado' },
  { type: 'sunday', label: 'Domingo' },
]
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

const kwhFmt = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 4, maximumFractionDigits: 4 })

const summary = (slots: Slot[]) => slots.map((s) => `${s.period} ${fmtMinutes(s.start)}–${fmtMinutes(s.end)}`).join(' · ')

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
  return <Chip size="small" variant="outlined" icon={<Dot period={period} />} label={period} sx={{ pl: 0.75, '& .MuiChip-icon': { ml: 0 } }} {...props} />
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
      setFormError('O fim tem de ser depois do início.')
      return
    }
    setFormError(null)
    setDay(form.row, cellsToSlots(paintCells(slotsToCells(season.days[form.row]), form.start / STEP, form.end / STEP - 1, form.period)))
  }

  const paintingText = painting
    ? `${ROWS.find((r) => r.type === painting.row)?.label}: ${fmtClock(Math.min(painting.a, painting.b) * STEP)}–${fmtClock((Math.max(painting.a, painting.b) + 1) * STEP)} → ${brush}`
    : null

  return (
    <Stack spacing={2.5}>
      <Stack spacing={1.25}>
        <Segmented label="Estação" value={String(idx)} options={tariff.seasons.map((s, i) => ({ value: String(i), label: s.name }))} onChange={(v) => setSeasonIdx(Number(v))} />
        <Box>
          <Hint sx={{ mb: 0.75 }}>Meses de {season.name} (toque noutro mês para o passar para esta estação):</Hint>
          <Box role="group" aria-label={`Meses de ${season.name}`} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {MONTHS.map((name, i) => {
              const month = i + 1
              const mine = season.months.includes(month)
              return mine ? (
                <Chip key={name} label={name} color="primary" aria-pressed title={`${name} pertence a ${season.name}`} />
              ) : (
                <Chip key={name} label={name} variant="outlined" aria-pressed={false} title={`Passar ${name} para ${season.name}`} onClick={() => moveMonth(month)} />
              )
            })}
          </Box>
        </Box>
      </Stack>

      <Box>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
          <Label>Pincel</Label>
          <ToggleButtonGroup exclusive size="small" value={brush} aria-label="Período a pintar" onChange={(_, v: PeriodType | null) => v && setBrush(v)}>
            {PERIODS.map((p) => (
              <ToggleButton key={p} value={p} sx={{ gap: 0.75 }}>
                <Dot period={p} /> {p}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Hint sx={{ fontSize: 12 }}>Toque ou arraste sobre a grelha para pintar.</Hint>
        </Stack>

        {ROWS.map(({ type, label }) => (
          <Box key={type} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '92px 1fr' }, columnGap: 1.5, rowGap: 0.5, alignItems: 'center', mb: 1.25 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {label}
            </Typography>
            <Box sx={{ minWidth: 0 }}>
              <Box
                role="group"
                aria-label={`${label}: ${summary(season.days[type])}`}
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
                    title={`${fmtMinutes(i * STEP)} · ${p}`}
                    sx={{
                      bgcolor: PERIOD_COLOR[p],
                      borderLeft: i === 0 ? 0 : i % 4 === 0 ? '1px solid var(--card)' : 0,
                      opacity: painting?.row === type && i >= Math.min(painting.a, painting.b) && i <= Math.max(painting.a, painting.b) ? 0.75 : 1,
                    }}
                  />
                ))}
              </Box>
              <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.25, lineHeight: 1.4 }}>
                {summary(season.days[type])}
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
                {String(h).padStart(2, '0')}h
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
          <Label>Editar por horas</Label>
        </Box>
        <Hint sx={{ mb: 1.5 }}>Alternativa precisa à grelha: escolha a linha, o intervalo e o período.</Hint>
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(120px, 1fr)) auto' }, alignItems: 'center' }}>
          <SelectField label="Linha" value={form.row} onChange={(v) => setForm({ ...form, row: v as DayType })}>
            {ROWS.map((r) => (
              <option key={r.type} value={r.type}>
                {r.label}
              </option>
            ))}
          </SelectField>
          <SelectField label="Período" value={form.period} onChange={(v) => setForm({ ...form, period: v as PeriodType })}>
            {PERIODS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </SelectField>
          <SelectField label="Início" value={fmtClock(form.start)} onChange={(v) => setForm({ ...form, start: toMinutes(v) })}>
            {timeOptions(0, 1440 - STEP).map((m) => (
              <option key={m}>{fmtClock(m)}</option>
            ))}
          </SelectField>
          <SelectField label="Fim" value={fmtClock(form.end)} onChange={(v) => setForm({ ...form, end: toMinutes(v) })}>
            {timeOptions(STEP, 1440).map((m) => (
              <option key={m}>{fmtClock(m)}</option>
            ))}
          </SelectField>
          <Button variant="outlined" onClick={apply} sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, height: 40 }}>
            Aplicar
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

/** DD/MM/AAAA text input that reports an ISO date once the text is a real calendar date; follows `value` when it changes. */
function DateField({ value, onChange, label }: { value: string; onChange: (iso: string) => void; label: string }) {
  const [text, setText] = useState(isoToPt(value))
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setText(isoToPt(value))
  }
  const valid = ptToIso(text) !== null
  return (
    <TextField
      value={text}
      error={!valid}
      helperText={valid ? undefined : 'Data inválida (DD/MM/AAAA)'}
      placeholder="DD/MM/AAAA"
      sx={{ width: 136 }}
      slotProps={{ htmlInput: { 'aria-label': label, inputMode: 'numeric' } }}
      onChange={(e) => {
        setText(e.target.value)
        const iso = ptToIso(e.target.value)
        if (iso) onChange(iso)
      }}
      onBlur={() => setText(isoToPt(value))}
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
                Adicionar preço
              </Button>
            </Stack>
            {rows.length === 0 ? (
              <Hint sx={{ mb: 1 }}>Sem preços.</Hint>
            ) : (
              <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>
                <Table size="small" sx={{ minWidth: 330, '& td, & th': { px: 1 } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Preço s/ IVA</TableCell>
                      <TableCell>Desde</TableCell>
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
                              htmlInput: { 'aria-label': `Preço ${period} (€/kWh)`, min: 0, step: 0.0001 },
                              input: { endAdornment: <InputAdornment position="end">€/kWh</InputAdornment> },
                            }}
                          />
                          {withVat && Number.isFinite(p.eur_kwh) && (
                            <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.25 }}>
                              {kwhFmt.format(p.eur_kwh * (1 + vatPct / 100))} €/kWh c/ IVA
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <DateField label={`Em vigor desde (${period})`} value={p.valid_from} onChange={(iso) => update(i, { valid_from: iso })} />
                          {i === current && <Chip size="small" color="success" variant="outlined" label="em vigor" sx={{ mt: 0.5, display: 'flex', width: 'fit-content' }} />}
                        </TableCell>
                        <TableCell padding="none" sx={{ pt: 0.5 }}>
                          <IconButton aria-label={`Remover preço ${period}`} onClick={() => onChange(prices.filter((_, k) => k !== i))}>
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
