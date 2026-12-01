import EuroOutlined from '@mui/icons-material/EuroOutlined'
import HistoryOutlined from '@mui/icons-material/HistoryOutlined'
import RuleOutlined from '@mui/icons-material/RuleOutlined'
import ScheduleOutlined from '@mui/icons-material/ScheduleOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import FormControlLabel from '@mui/material/FormControlLabel'
import InputAdornment from '@mui/material/InputAdornment'
import Paper from '@mui/material/Paper'
import Slider from '@mui/material/Slider'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { apiGet, apiSend, type Activity, type ScheduleEvent, type Tariff } from '../api'
import { ActivityList } from '../components/ActivityList'
import { EventsList } from '../components/EventsList'
import { PriceTable, TariffEditor } from '../components/TariffEditor'
import { ConfirmButton, Hint, PageHeader, Section } from '../components/ui'
import { fmtPct } from '../format'
import { useT, type TFunction } from '../i18n'
import { azoresNow } from '../lib/tariff'

interface Automation {
  enabled: boolean
  battery_limit_enabled: boolean
  offset_min: number
  battery_limit: number
}

const TABS = [
  { value: 'regras', icon: <RuleOutlined fontSize="small" /> },
  { value: 'tarifario', icon: <ScheduleOutlined fontSize="small" /> },
  { value: 'precos', icon: <EuroOutlined fontSize="small" /> },
  { value: 'atividade', icon: <HistoryOutlined fontSize="small" /> },
] as const
type TabValue = (typeof TABS)[number]['value']

const errorText = (e: unknown, t: TFunction) => (e instanceof Error ? e.message : t('common.unexpectedError'))
function Dirty() {
  const t = useT()
  return <Chip size="small" color="warning" variant="outlined" label={t('auto.unsaved')} />
}
function Saved() {
  const t = useT()
  return <Chip size="small" color="success" variant="outlined" label={t('common.saved')} />
}

function ErrorBox({ message }: { message: string | null }) {
  return message ? (
    <Alert severity="error" sx={{ mt: 1.5 }}>
      {message}
    </Alert>
  ) : null
}

/** One line of the "what happens where" explanation. */
function Rule({ place, children }: { place: string; children: ReactNode }) {
  return (
    <Box component="li" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '120px 1fr' }, gap: { xs: 0.25, sm: 1.5 }, py: 1, borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}>
      <Typography variant="body2" sx={{ fontWeight: 700 }}>
        {place}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {children}
      </Typography>
    </Box>
  )
}

function RulesExplained({ form }: { form: Automation }) {
  const t = useT()
  const limit = form.battery_limit_enabled ? fmtPct(form.battery_limit) : null
  const upTo = limit ? t('auto.rules.upTo', { limit }) : ''
  return (
    <Section title={t('auto.rules.title')}>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
        <Rule place={t('auto.rules.home')}>
          {form.enabled
            ? t('auto.rules.homeOn', { offset: Number.isFinite(form.offset_min) ? form.offset_min : 0, upTo })
            : t('auto.rules.homeOff', { onlyLimit: limit ? t('auto.rules.onlyLimit', { limit }) : '' })}
        </Rule>
        <Rule place={t('auto.rules.work')}>{t('auto.rules.workText', { upTo })}</Rule>
        <Rule place={t('auto.rules.other')}>{limit ? t('auto.rules.otherLimit', { limit }) : t('auto.rules.otherNoLimit')}</Rule>
        <Rule place={t('auto.rules.chargeNow')}>{t('auto.rules.chargeNowText')}</Rule>
      </Box>
    </Section>
  )
}

function SettingsCard({ saved }: { saved: Automation }) {
  const t = useT()
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Automation | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const form = draft ?? saved
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved)
  const offsetOk = Number.isInteger(form.offset_min) && form.offset_min >= 0 && form.offset_min <= 60

  const save = useMutation({
    mutationFn: () => apiSend<Automation>('PUT', '/api/automation', form),
    onSuccess: (data) => {
      qc.setQueryData(['automation'], data)
      setDraft(null)
      setJustSaved(true)
      void qc.invalidateQueries({ queryKey: ['status'] })
      void qc.invalidateQueries({ queryKey: ['events'] })
    },
  })
  const edit = (patch: Partial<Automation>) => {
    setJustSaved(false)
    save.reset()
    setDraft({ ...form, ...patch })
  }

  return (
    <>
      <Section title={t('auto.settings.title')} action={dirty ? <Dirty /> : justSaved && <Saved />}>
        <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, mt: 1 }}>
          <Box>
            <FormControlLabel
              control={<Switch checked={form.enabled} onChange={(e) => edit({ enabled: e.target.checked })} />}
              label={t('auto.settings.switch')}
              sx={{ ml: -1, '& .MuiFormControlLabel-label': { fontWeight: 600 } }}
            />
            <Hint sx={{ fontSize: 12 }}>{form.enabled ? t('auto.settings.on') : t('auto.settings.off')}</Hint>
          </Box>
          <TextField
            label={t('auto.settings.offset')}
            type="number"
            value={Number.isNaN(form.offset_min) ? '' : form.offset_min}
            onChange={(e) => edit({ offset_min: e.target.value === '' ? NaN : Number(e.target.value) })}
            error={!offsetOk}
            helperText={offsetOk ? t('auto.settings.offsetHelp') : t('auto.settings.offsetError')}
            slotProps={{ htmlInput: { min: 0, max: 60, step: 1 }, input: { endAdornment: <InputAdornment position="end">min</InputAdornment> } }}
          />
          <Box>
            <FormControlLabel
              control={<Switch checked={form.battery_limit_enabled} onChange={(e) => edit({ battery_limit_enabled: e.target.checked })} />}
              label={t('auto.settings.limit', { limit: fmtPct(form.battery_limit) })}
              sx={{ ml: -1, '& .MuiFormControlLabel-label': { fontWeight: 600 } }}
            />
            <Box sx={{ px: 1.5 }}>
              <Slider
                aria-label={t('auto.settings.limitAria')}
                min={50}
                max={100}
                step={1}
                marks={[50, 60, 70, 80, 90, 100].map((v) => ({ value: v, label: `${v}` }))}
                valueLabelDisplay="auto"
                disabled={!form.battery_limit_enabled}
                value={form.battery_limit}
                onChange={(_, v) => edit({ battery_limit: v as number })}
              />
            </Box>
            <Hint sx={{ fontSize: 12 }}>
              {form.battery_limit_enabled ? t('auto.settings.limitOn', { limit: fmtPct(form.battery_limit) }) : t('auto.settings.limitOff')}
            </Hint>
          </Box>
        </Box>
        <ErrorBox message={save.isError ? errorText(save.error, t) : null} />
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button variant="contained" disabled={!dirty || !offsetOk} loading={save.isPending} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
          {dirty && <Button onClick={() => setDraft(null)}>{t('auto.discard')}</Button>}
        </Stack>
      </Section>
      <RulesExplained form={form} />
    </>
  )
}

/** Tariff draft shared by the Tarifário and Preços tabs, saved with one button. */
function useTariffDraft(saved: Tariff | undefined) {
  const t = useT()
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Tariff | null>(null)
  const [justSaved, setJustSaved] = useState(false)
  const tariff = draft ?? saved
  const dirty = draft !== null && saved !== undefined && JSON.stringify(draft) !== JSON.stringify(saved)

  const done = (data: Tariff) => {
    qc.setQueryData(['tariff'], data)
    setDraft(null)
    setJustSaved(true)
    void qc.invalidateQueries({ queryKey: ['status'] })
    void qc.invalidateQueries({ queryKey: ['events'] })
  }
  const save = useMutation({ mutationFn: () => apiSend<Tariff>('PUT', '/api/tariff', tariff), onSuccess: done })
  const reset = useMutation({ mutationFn: () => apiSend<Tariff>('POST', '/api/tariff/reset'), onSuccess: done })
  const edit = (next: Tariff) => {
    setJustSaved(false)
    save.reset()
    reset.reset()
    setDraft(next)
  }
  const discard = () => {
    save.reset()
    setDraft(null)
  }
  const error = save.isError ? errorText(save.error, t) : reset.isError ? errorText(reset.error, t) : null
  return { tariff, dirty, justSaved, save, reset, edit, discard, error }
}
type TariffDraft = ReturnType<typeof useTariffDraft>

/** Save/discard bar for the tariff draft; sticks to the bottom of the screen while there are unsaved changes. */
function TariffSaveBar({ draft }: { draft: TariffDraft }) {
  const t = useT()
  if (!draft.dirty && !draft.error && !draft.justSaved) return null
  return (
    <Paper
      variant="outlined"
      role="region"
      aria-label={t('auto.tariff.save')}
      sx={{ position: draft.dirty ? 'sticky' : 'static', bottom: { xs: 8, md: 16 }, zIndex: 2, p: 1.5, mt: 2, borderRadius: 2, borderColor: draft.dirty ? 'warning.main' : 'divider', boxShadow: draft.dirty ? 6 : 0 }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between' }}>
        <Box>{draft.dirty ? <Dirty /> : draft.justSaved && !draft.error && <Saved />}</Box>
        {draft.dirty && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={draft.discard}>{t('auto.discard')}</Button>
            <Button variant="contained" loading={draft.save.isPending} onClick={() => draft.save.mutate()}>
              {t('auto.tariff.save')}
            </Button>
          </Stack>
        )}
      </Stack>
      {draft.error && (
        <Alert severity="error" sx={{ mt: 1.5 }}>
          {draft.error}
        </Alert>
      )}
    </Paper>
  )
}

function TariffTab({ draft, tariff }: { draft: TariffDraft; tariff: Tariff }) {
  const t = useT()
  return (
    <Section title={t('auto.tariff.title', { name: tariff.name })}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', justifyContent: 'space-between', mb: 2.5 }}>
        <Hint sx={{ flex: '1 1 240px' }}>{t('auto.tariff.hint')}</Hint>
        <ConfirmButton
          size="small"
          variant="outlined"
          question={`${t('auto.tariff.resetQuestion')}${draft.dirty ? t('auto.tariff.resetLoses') : ''}`}
          loading={draft.reset.isPending}
          onConfirm={() => draft.reset.mutate()}
        >
          {t('auto.tariff.reset')}
        </ConfirmButton>
      </Box>
      <TariffEditor tariff={tariff} onChange={draft.edit} />
    </Section>
  )
}

function PricesTab({ draft, tariff }: { draft: TariffDraft; tariff: Tariff }) {
  const t = useT()
  const { year, month, day } = azoresNow()
  const today = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return (
    <Section title={t('auto.prices.title')}>
      <Hint sx={{ mb: 2 }}>{t('auto.prices.hint')}</Hint>
      <TextField
        label={t('auto.prices.vat')}
        type="number"
        value={Number.isFinite(tariff.vat_pct) ? tariff.vat_pct : ''}
        onChange={(e) => draft.edit({ ...tariff, vat_pct: e.target.value === '' ? NaN : Number(e.target.value) })}
        sx={{ width: 140, mb: 2.5 }}
        slotProps={{ htmlInput: { 'aria-label': t('auto.prices.vatAria'), min: 0, max: 100, step: 'any' }, input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
      />
      <PriceTable prices={tariff.prices} today={today} vatPct={tariff.vat_pct} onChange={(prices) => draft.edit({ ...tariff, prices })} />
    </Section>
  )
}

export default function Automacao() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: TabValue = TABS.some((x) => x.value === raw) ? (raw as TabValue) : 'regras'
  const automation = useQuery({ queryKey: ['automation'], queryFn: () => apiGet<Automation>('/api/automation') })
  const tariffQ = useQuery({ queryKey: ['tariff'], queryFn: () => apiGet<Tariff>('/api/tariff') })
  const events = useQuery({
    queryKey: ['events', 7],
    queryFn: () => apiGet<ScheduleEvent[]>('/api/tariff/events?days=7'),
    refetchInterval: 60_000,
  })
  const activity = useQuery({
    queryKey: ['activity', 100],
    queryFn: () => apiGet<Activity[]>('/api/activity?limit=100'),
    refetchInterval: 30_000,
  })
  const t = useT()
  const draft = useTariffDraft(tariffQ.data)

  const a = automation.data
  const subtitle = a
    ? t('auto.subtitle', {
        state: a.enabled ? t('auto.state.on') : t('auto.state.off'),
        offset: a.offset_min,
        limit: a.battery_limit_enabled ? t('auto.limitShort', { limit: fmtPct(a.battery_limit) }) : t('auto.noLimit'),
      })
    : undefined
  const tariffError = tariffQ.isError && <Alert severity="error">{t('auto.loadTariffError')}</Alert>

  return (
    <Box component="section" sx={{ minWidth: 0 }}>
      <PageHeader title={t('auto.title')} subtitle={subtitle} />
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2.5 }}>
        <Tabs
          value={tab}
          onChange={(_, v: TabValue) => setParams((p) => {
            const next = new URLSearchParams(p)
            if (v === 'regras') next.delete('tab')
            else next.set('tab', v)
            return next
          }, { replace: true })}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label={t('auto.tabs')}
        >
          {TABS.map((x) => (
            <Tab
              key={x.value}
              value={x.value}
              id={`auto-tab-${x.value}`}
              aria-controls={`auto-panel-${x.value}`}
              icon={x.icon}
              iconPosition="start"
              label={
                draft.dirty && (x.value === 'tarifario' || x.value === 'precos') ? (
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                    <span>{t(`auto.tab.${x.value}`)}</span>
                    <Box component="span" role="img" aria-label={t('auto.unsavedDot')} sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.main' }} />
                  </Box>
                ) : (
                  t(`auto.tab.${x.value}`)
                )
              }
            />
          ))}
        </Tabs>
      </Box>

      <Box role="tabpanel" id={`auto-panel-${tab}`} aria-labelledby={`auto-tab-${tab}`}>
        {tab === 'regras' && (
          <Stack spacing={2}>
            {automation.isError && <Alert severity="error">{t('auto.loadSettingsError')}</Alert>}
            {a && <SettingsCard saved={a} />}
            <Section title={t('auto.nextEvents')}>
              <EventsList events={events.data ?? []} />
            </Section>
          </Stack>
        )}
        {tab === 'tarifario' && (tariffError || (draft.tariff && <TariffTab draft={draft} tariff={draft.tariff} />))}
        {tab === 'precos' && (tariffError || (draft.tariff && <PricesTab draft={draft} tariff={draft.tariff} />))}
        {tab === 'atividade' && (
          <Section title={t('auto.activityLog')}>
            <ActivityList items={activity.data ?? []} />
          </Section>
        )}
      </Box>

      <TariffSaveBar draft={draft} />
    </Box>
  )
}
