import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined'
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined'
import DirectionsCarOutlined from '@mui/icons-material/DirectionsCarOutlined'
import LockOutlined from '@mui/icons-material/LockOutlined'
import NotificationsOutlined from '@mui/icons-material/NotificationsOutlined'
import PlaceOutlined from '@mui/icons-material/PlaceOutlined'
import TranslateOutlined from '@mui/icons-material/TranslateOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import FormControl from '@mui/material/FormControl'
import FormControlLabel from '@mui/material/FormControlLabel'
import FormLabel from '@mui/material/FormLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import TextField from '@mui/material/TextField'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { apiGet, apiSend } from '../api'
import { SetupWizard } from '../components/SetupWizard'
import { Hint, PageHeader, Section } from '../components/ui'
import { useLocale, useT, type Currency, type DateFormat, type Language, type Locale, type MessageKey, type TFunction, type Units } from '../i18n'
import { azoresDay } from '../lib/period'

interface NotificationType {
  key: string
  group: string
  label: string
  description: string
}
interface Settings {
  discord_webhook_set: boolean
  notifications: Record<string, boolean>
  notification_types: NotificationType[]
  refresh_min: number
  battery_capacity_kwh: number
  locale?: Locale // missing on an older backend: the active locale is used instead
}
interface SetupState {
  psa_connected: boolean
  otp_ready: boolean
  vin: string | null
}

const PlacesEditor = lazy(() => import('../components/PlacesEditor').then((m) => ({ default: m.PlacesEditor })))

const errorText = (e: unknown, t: TFunction) => (e instanceof Error ? e.message : t('common.unexpectedError'))

function Saved({ show }: { show: boolean }) {
  const t = useT()
  return show ? <Chip size="small" color="success" variant="outlined" icon={<CheckCircleOutlined />} label={t('common.saved')} /> : null
}

function Err({ message }: { message: string | null }) {
  return message ? (
    <Alert severity="error" sx={{ mt: 1.5 }}>
      {message}
    </Alert>
  ) : null
}

/** Form wrapper: column on phones, fields and the action on one row from sm up. */
function InlineForm({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <Box
      component="form"
      autoComplete="off"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        onSubmit()
      }}
      sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'stretch', sm: 'flex-start' }, gap: 1.5, mt: 1 }}
    >
      {children}
    </Box>
  )
}

function DiscordCard({ saved }: { saved: Settings }) {
  const t = useT()
  const qc = useQueryClient()
  const [webhook, setWebhook] = useState('') // never pre-filled: the backend does not return it
  const [replacing, setReplacing] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const showInput = !saved.discord_webhook_set || replacing
  const save = useMutation({
    mutationFn: (v: { webhook?: string }) =>
      apiSend<Settings>('PUT', '/api/settings', { discord_webhook: v.webhook }),
    onSuccess: (d) => {
      qc.setQueryData(['settings'], d)
      setWebhook('')
      setReplacing(false)
      setJustSaved(true)
    },
  })
  const test = useMutation({ mutationFn: () => apiSend<{ ok: boolean; message: string }>('POST', '/api/settings/discord-test') })
  const webhookInvalid = webhook !== '' && !webhook.startsWith('https://')

  return (
    <Section title="Discord" action={<Saved show={justSaved} />}>
      <Hint sx={{ mb: 1.5 }}>{t('settings.discord.hint')}</Hint>
      {showInput ? (
        <InlineForm onSubmit={() => save.mutate({ webhook })}>
          <TextField
            label={t('settings.discord.url')}
            type="password"
            autoComplete="off"
            placeholder="https://discord.com/api/webhooks/…"
            value={webhook}
            onChange={(e) => setWebhook(e.target.value)}
            error={webhookInvalid}
            helperText={webhookInvalid ? t('settings.discord.mustHttps') : undefined}
            sx={{ flex: 1, minWidth: 0, maxWidth: 640 }}
          />
          <Button variant="contained" type="submit" disabled={webhook === '' || webhookInvalid} loading={save.isPending && save.variables?.webhook !== ''}>
            {t('settings.discord.save')}
          </Button>
          {saved.discord_webhook_set && (
            <Button
              variant="outlined"
              onClick={() => {
                setReplacing(false)
                setWebhook('')
              }}
            >
              {t('common.cancel')}
            </Button>
          )}
        </InlineForm>
      ) : (
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <Chip size="small" color="success" label={t('settings.discord.configured')} />
          <Button variant="outlined" size="small" onClick={() => setReplacing(true)}>
            {t('settings.discord.replace')}
          </Button>
          <Button variant="outlined" size="small" color="error" loading={save.isPending && save.variables?.webhook === ''} onClick={() => save.mutate({ webhook: '' })}>
            {t('settings.discord.remove')}
          </Button>
        </Stack>
      )}
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
        <Button variant="outlined" disabled={!saved.discord_webhook_set} loading={test.isPending} onClick={() => test.mutate()}>
          {t('settings.discord.test')}
        </Button>
      </Stack>
      {test.data && (
        <Alert role="status" severity={test.data.ok ? 'success' : 'error'} sx={{ mt: 1.5 }}>
          {test.data.ok ? t('settings.discord.testOk', { message: test.data.message }) : t('settings.discord.testFailed', { message: test.data.message })}
        </Alert>
      )}
      <Err message={save.isError ? errorText(save.error, t) : test.isError ? errorText(test.error, t) : null} />
    </Section>
  )
}

/** One switch per notification type, grouped as the backend catalog orders them; each toggle saves at once. */
function NotificationTypesCard({ saved }: { saved: Settings }) {
  const t = useT()
  const qc = useQueryClient()
  const [justSaved, setJustSaved] = useState(false)
  const save = useMutation({
    mutationFn: (change: Record<string, boolean>) => apiSend<Settings>('PUT', '/api/settings', { notifications: change }),
    onMutate: async (change) => {
      setJustSaved(false)
      await qc.cancelQueries({ queryKey: ['settings'] })
      const before = qc.getQueryData<Settings>(['settings'])
      if (before) qc.setQueryData<Settings>(['settings'], { ...before, notifications: { ...before.notifications, ...change } })
      return { before }
    },
    onError: (_e, change, ctx) => {
      // roll back only the switches of this request: another toggle may have been saved meanwhile
      const previous = Object.fromEntries(Object.keys(change).map((k) => [k, ctx?.before?.notifications[k] ?? false]))
      qc.setQueryData<Settings>(['settings'], (cur) => (cur ? { ...cur, notifications: { ...cur.notifications, ...previous } } : cur))
    },
    onSuccess: (d) => {
      qc.setQueryData(['settings'], d)
      setJustSaved(true)
    },
  })
  const groups = [...new Set(saved.notification_types.map((n) => n.group))]
  return (
    <Section title={t('settings.notif.title')} action={<Saved show={justSaved && !save.isPending} />}>
      <Hint sx={{ mb: 1 }}>
        {t('settings.notif.instant')}{' '}
        {saved.discord_webhook_set ? t('settings.notif.sentTo') : t('settings.notif.nothingSent')}
      </Hint>
      {groups.map((group) => (
        <Box key={group} component="fieldset" sx={{ border: 0, p: 0, m: 0, mt: 2, minWidth: 0 }}>
          <Box component="legend" sx={{ p: 0, mb: 0.5, typography: 'subtitle2', color: 'text.secondary' }}>
            {group}
          </Box>
          {saved.notification_types
            .filter((n) => n.group === group)
            .map((n) => (
              <FormControlLabel
                key={n.key}
                labelPlacement="start"
                sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, mx: 0, py: 0.75, borderTop: 1, borderColor: 'divider', '& .MuiFormControlLabel-label': { flex: 1, minWidth: 0 } }}
                control={<Switch checked={saved.notifications[n.key] ?? false} onChange={(e) => save.mutate({ [n.key]: e.target.checked })} />}
                label={
                  <Box sx={{ minWidth: 0 }}>
                    <Box component="span" sx={{ display: 'block', typography: 'body2', fontWeight: 600 }}>
                      {n.label}
                    </Box>
                    <Box component="span" sx={{ display: 'block', typography: 'body2', color: 'text.secondary' }}>
                      {n.description}
                    </Box>
                  </Box>
                }
              />
            ))}
        </Box>
      ))}
      <Err message={save.isError ? t('settings.saveFailed', { error: errorText(save.error, t) }) : null} />
    </Section>
  )
}

function RefreshCard({ saved }: { saved: Settings }) {
  const t = useT()
  const qc = useQueryClient()
  const [minutes, setMinutes] = useState<number>(saved.refresh_min)
  const [justSaved, setJustSaved] = useState(false)
  const ok = Number.isInteger(minutes) && minutes >= 1 && minutes <= 60
  const save = useMutation({
    mutationFn: () => apiSend<Settings>('PUT', '/api/settings', { refresh_min: minutes }),
    onSuccess: (d) => {
      qc.setQueryData(['settings'], d)
      setJustSaved(true)
    },
  })
  return (
    <Section title={t('settings.refresh.title')} action={<Saved show={justSaved} />}>
      <InlineForm onSubmit={() => ok && minutes !== saved.refresh_min && save.mutate()}>
        <TextField
          label={t('settings.refresh.label')}
          type="number"
          slotProps={{ htmlInput: { min: 1, max: 60, step: 1 } }}
          value={Number.isNaN(minutes) ? '' : minutes}
          onChange={(e) => {
            setJustSaved(false)
            setMinutes(e.target.value === '' ? NaN : Number(e.target.value))
          }}
          error={!ok}
          helperText={ok ? t('settings.refresh.help') : t('settings.refresh.invalid')}
          sx={{ width: { xs: '100%', sm: 280 } }}
        />
        <Button variant="contained" type="submit" disabled={!ok || minutes === saved.refresh_min} loading={save.isPending}>
          {t('common.save')}
        </Button>
      </InlineForm>
      <Err message={save.isError ? errorText(save.error, t) : null} />
    </Section>
  )
}

function CapacityCard({ saved }: { saved: Settings }) {
  const t = useT()
  const qc = useQueryClient()
  const [kwh, setKwh] = useState<number>(saved.battery_capacity_kwh)
  const [justSaved, setJustSaved] = useState(false)
  const ok = Number.isFinite(kwh) && kwh >= 10 && kwh <= 150
  const save = useMutation({
    mutationFn: () =>
      apiSend<Settings>('PUT', '/api/settings', { battery_capacity_kwh: kwh }),
    onSuccess: (d) => {
      qc.setQueryData(['settings'], d)
      setJustSaved(true)
    },
  })
  return (
    <Section title={t('settings.capacity.title')} action={<Saved show={justSaved} />}>
      <InlineForm onSubmit={() => ok && kwh !== saved.battery_capacity_kwh && save.mutate()}>
        <TextField
          label={t('settings.capacity.label')}
          type="number"
          slotProps={{ htmlInput: { min: 10, max: 150, step: 0.1 } }}
          value={Number.isNaN(kwh) ? '' : kwh}
          onChange={(e) => {
            setJustSaved(false)
            setKwh(e.target.value === '' ? NaN : Number(e.target.value))
          }}
          error={!ok}
          helperText={ok ? t('settings.capacity.help') : t('settings.capacity.invalid')}
          sx={{ width: { xs: '100%', sm: 280 } }}
        />
        <Button variant="contained" type="submit" disabled={!ok || kwh === saved.battery_capacity_kwh} loading={save.isPending}>
          {t('common.save')}
        </Button>
      </InlineForm>
      <Err message={save.isError ? errorText(save.error, t) : null} />
    </Section>
  )
}

function PasswordCard() {
  const t = useT()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [justSaved, setJustSaved] = useState(false)
  const save = useMutation({
    mutationFn: () => apiSend('POST', '/api/auth/password', { current, new: next }),
    onSuccess: () => {
      setCurrent('')
      setNext('')
      setAgain('')
      setJustSaved(true)
    },
  })
  const mismatch = again !== '' && again !== next
  const tooShort = next !== '' && next.length < 8
  const valid = current !== '' && next.length >= 8 && next.length <= 1024 && next === again
  const max = { htmlInput: { maxLength: 1024 } }
  return (
    <Section title={t('settings.password.title')} action={<Saved show={justSaved} />}>
      <Hint sx={{ mb: 2 }}>{t('settings.password.hint')}</Hint>
      <Box
        component="form"
        autoComplete="off"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          if (!valid) return
          setJustSaved(false)
          save.mutate()
        }}
      >
        <Box sx={{ display: 'grid', gap: 2, maxWidth: 1000, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
          <TextField label={t('settings.password.current')} type="password" autoComplete="current-password" slotProps={max} value={current} onChange={(e) => setCurrent(e.target.value)} />
          <TextField
            label={t('settings.password.new')}
            type="password"
            autoComplete="new-password"
            slotProps={max}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            error={tooShort}
            helperText={tooShort ? t('settings.password.length', { n: next.length }) : undefined}
          />
          <TextField
            label={t('settings.password.again')}
            type="password"
            autoComplete="new-password"
            slotProps={max}
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            error={mismatch}
            helperText={mismatch ? t('settings.password.mismatch') : undefined}
          />
        </Box>
        <Err message={save.isError ? errorText(save.error, t) : null} />
        <Button variant="contained" type="submit" disabled={!valid} loading={save.isPending} sx={{ mt: 2, width: { xs: '100%', sm: 'auto' } }}>
          {t('settings.password.submit')}
        </Button>
      </Box>
    </Section>
  )
}

const DATE_FORMATS: DateFormat[] = ['dmy', 'ymd', 'mdy']
const CURRENCIES: { value: Currency; symbol: string }[] = [
  { value: 'EUR', symbol: '€' },
  { value: 'GBP', symbol: '£' },
  { value: 'USD', symbol: '$' },
]

/** Today's Azores date in a given order (the example next to each date format). */
function dateExample(order: DateFormat): string {
  const [y, m, d] = azoresDay(new Date()).split('-')
  return order === 'ymd' ? `${y}-${m}-${d}` : order === 'mdy' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`
}

function Choice<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <FormControl component="fieldset" sx={{ minWidth: 0 }}>
      <FormLabel component="legend" sx={{ typography: 'subtitle2', mb: 0.5 }}>
        {label}
      </FormLabel>
      <RadioGroup value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <FormControlLabel key={o.value} value={o.value} control={<Radio size="small" />} label={o.label} />
        ))}
      </RadioGroup>
    </FormControl>
  )
}

/** Language, date order, units and currency symbol; saving switches the whole UI at once (shared queries). */
function LocaleCard({ saved }: { saved: Settings }) {
  const t = useT()
  const active = useLocale().locale
  const qc = useQueryClient()
  const initial = saved.locale ?? active
  const [draft, setDraft] = useState<Locale>(initial)
  const [justSaved, setJustSaved] = useState(false)
  const set = <K extends keyof Locale>(k: K, v: Locale[K]) => {
    setJustSaved(false)
    setDraft((d) => ({ ...d, [k]: v }))
  }
  const changed = (Object.keys(draft) as (keyof Locale)[]).some((k) => draft[k] !== initial[k])
  const save = useMutation({
    mutationFn: (locale: Locale) => apiSend<Settings>('PUT', '/api/settings', { locale }),
    onSuccess: (d, locale) => {
      qc.setQueryData<Settings>(['settings'], { ...d, locale: d.locale ?? locale })
      qc.setQueryData(['auth'], (a: object | undefined) => a && { ...a, language: locale.language })
      setJustSaved(true)
    },
  })
  return (
    <Section title={t('settings.tab.language')} action={<Saved show={justSaved} />}>
      <Box
        component="form"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          if (changed) save.mutate(draft)
        }}
      >
        <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
          <Choice<Language>
            label={t('locale.language')}
            value={draft.language}
            onChange={(v) => set('language', v)}
            options={[
              { value: 'pt', label: 'Português' },
              { value: 'en', label: 'English' },
            ]}
          />
          <Choice<DateFormat>
            label={t('locale.dateFormat')}
            value={draft.date_format}
            onChange={(v) => set('date_format', v)}
            options={DATE_FORMATS.map((f) => ({ value: f, label: `${t(`locale.pattern.${f}`)} — ${dateExample(f)}` }))}
          />
          <Choice<Units>
            label={t('locale.units')}
            value={draft.units}
            onChange={(v) => set('units', v)}
            options={[
              { value: 'metric', label: t('locale.units.metric') },
              { value: 'imperial', label: t('locale.units.imperial') },
            ]}
          />
          <Box sx={{ minWidth: 0 }}>
            <Choice<Currency>
              label={t('locale.currency')}
              value={draft.currency}
              onChange={(v) => set('currency', v)}
              options={CURRENCIES.map((c) => ({ value: c.value, label: `${c.symbol} ${c.value}` }))}
            />
            <Hint sx={{ mt: 0.5 }}>{t('locale.currency.hint')}</Hint>
          </Box>
        </Box>
        <Err message={save.isError ? errorText(save.error, t) : null} />
        <Button variant="contained" type="submit" disabled={!changed} loading={save.isPending} sx={{ mt: 2, width: { xs: '100%', sm: 'auto' } }}>
          {t('common.save')}
        </Button>
      </Box>
    </Section>
  )
}

const TABS = [
  { value: 'psa', label: 'settings.tab.psa', icon: <AccountCircleOutlined fontSize="small" /> },
  { value: 'carro', label: 'settings.tab.car', icon: <DirectionsCarOutlined fontSize="small" /> },
  { value: 'locais', label: 'settings.tab.places', icon: <PlaceOutlined fontSize="small" /> },
  { value: 'notificacoes', label: 'settings.tab.notifications', icon: <NotificationsOutlined fontSize="small" /> },
  { value: 'idioma', label: 'settings.tab.language', icon: <TranslateOutlined fontSize="small" /> },
  { value: 'seguranca', label: 'settings.tab.security', icon: <LockOutlined fontSize="small" /> },
] as const satisfies readonly { value: string; label: MessageKey; icon: ReactNode }[]
type TabValue = (typeof TABS)[number]['value']

function SettingsError() {
  const t = useT()
  return <Alert severity="error">{t('settings.loadError')}</Alert>
}

export default function Definicoes() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => apiGet<Settings>('/api/settings') })
  const setup = useQuery({ queryKey: ['setup-state'], queryFn: () => apiGet<SetupState>('/api/setup/state') })
  const raw = params.get('tab')
  // No (or an unknown) ?tab= lands on Conta PSA: the first thing to do when the account is not configured.
  const tab: TabValue = TABS.find((x) => x.value === raw)?.value ?? 'psa'
  const psaPending = setup.data != null && !(setup.data.psa_connected && setup.data.otp_ready)
  const select = (v: TabValue) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        n.set('tab', v)
        return n
      },
      { replace: true },
    )

  return (
    <Box sx={{ minWidth: 0 }}>
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2.5 }}>
        <Tabs value={tab} onChange={(_, v: TabValue) => select(v)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label={t('settings.tabsLabel')}>
          {TABS.map((x) => (
            <Tab
              key={x.value}
              value={x.value}
              id={`def-tab-${x.value}`}
              aria-controls={`def-panel-${x.value}`}
              icon={x.icon}
              iconPosition="start"
              label={
                x.value === 'psa' && psaPending ? (
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                    <span>{t(x.label)}</span>
                    <Box component="span" role="img" aria-label={t('settings.tab.pending')} sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.main' }} />
                  </Box>
                ) : (
                  t(x.label)
                )
              }
            />
          ))}
        </Tabs>
      </Box>

      <Box role="tabpanel" id={`def-panel-${tab}`} aria-labelledby={`def-tab-${tab}`} sx={{ display: 'grid', gap: 1.75, minWidth: 0, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: tab === 'carro' ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)' } }}>
        {tab === 'psa' && (
          <Section title={t('settings.tab.psa')}>
            <Hint sx={{ mb: 2 }}>{t('settings.psa.hint')}</Hint>
            <SetupWizard />
          </Section>
        )}
        {tab === 'carro' && (
          <>
            {settings.isError && <SettingsError />}
            {settings.data && (
              <>
                <CapacityCard saved={settings.data} />
                <RefreshCard saved={settings.data} />
              </>
            )}
          </>
        )}
        {tab === 'locais' && (
          <Suspense fallback={<Hint>{t('settings.places.loading')}</Hint>}>
            <PlacesEditor />
          </Suspense>
        )}
        {tab === 'notificacoes' && (
          <>
            {settings.isError && <SettingsError />}
            {settings.data && (
              <>
                <DiscordCard saved={settings.data} />
                <NotificationTypesCard saved={settings.data} />
              </>
            )}
          </>
        )}
        {tab === 'idioma' && (
          <>
            {settings.isError && <SettingsError />}
            {settings.data && <LocaleCard saved={settings.data} />}
          </>
        )}
        {tab === 'seguranca' && <PasswordCard />}
      </Box>
    </Box>
  )
}
