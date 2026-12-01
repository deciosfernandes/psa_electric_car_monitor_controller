import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined'
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined'
import DirectionsCarOutlined from '@mui/icons-material/DirectionsCarOutlined'
import LockOutlined from '@mui/icons-material/LockOutlined'
import NotificationsOutlined from '@mui/icons-material/NotificationsOutlined'
import PlaceOutlined from '@mui/icons-material/PlaceOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import FormControlLabel from '@mui/material/FormControlLabel'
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
}
interface SetupState {
  psa_connected: boolean
  otp_ready: boolean
  vin: string | null
}

const PlacesEditor = lazy(() => import('../components/PlacesEditor').then((m) => ({ default: m.PlacesEditor })))

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Erro inesperado')

function Saved({ show }: { show: boolean }) {
  return show ? <Chip size="small" color="success" variant="outlined" icon={<CheckCircleOutlined />} label="Guardado" /> : null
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
      <Hint sx={{ mb: 1.5 }}>As notificações da aplicação são enviadas para um webhook do Discord. Escolha abaixo os tipos a enviar.</Hint>
      {showInput ? (
        <InlineForm onSubmit={() => save.mutate({ webhook })}>
          <TextField
            label="URL do webhook"
            type="password"
            autoComplete="off"
            placeholder="https://discord.com/api/webhooks/…"
            value={webhook}
            onChange={(e) => setWebhook(e.target.value)}
            error={webhookInvalid}
            helperText={webhookInvalid ? 'O webhook tem de começar por https://' : undefined}
            sx={{ flex: 1, minWidth: 0, maxWidth: 640 }}
          />
          <Button variant="contained" type="submit" disabled={webhook === '' || webhookInvalid} loading={save.isPending && save.variables?.webhook !== ''}>
            Guardar webhook
          </Button>
          {saved.discord_webhook_set && (
            <Button
              variant="outlined"
              onClick={() => {
                setReplacing(false)
                setWebhook('')
              }}
            >
              Cancelar
            </Button>
          )}
        </InlineForm>
      ) : (
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <Chip size="small" color="success" label="Webhook configurado" />
          <Button variant="outlined" size="small" onClick={() => setReplacing(true)}>
            Substituir
          </Button>
          <Button variant="outlined" size="small" color="error" loading={save.isPending && save.variables?.webhook === ''} onClick={() => save.mutate({ webhook: '' })}>
            Remover
          </Button>
        </Stack>
      )}
      <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
        <Button variant="outlined" disabled={!saved.discord_webhook_set} loading={test.isPending} onClick={() => test.mutate()}>
          Enviar teste
        </Button>
      </Stack>
      {test.data && (
        <Alert role="status" severity={test.data.ok ? 'success' : 'error'} sx={{ mt: 1.5 }}>
          {test.data.ok ? `Confirmado · ${test.data.message}` : `Falhou: ${test.data.message}`}
        </Alert>
      )}
      <Err message={save.isError ? errorText(save.error) : test.isError ? errorText(test.error) : null} />
    </Section>
  )
}

/** One switch per notification type, grouped as the backend catalog orders them; each toggle saves at once. */
function NotificationTypesCard({ saved }: { saved: Settings }) {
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
  const groups = [...new Set(saved.notification_types.map((t) => t.group))]
  return (
    <Section title="Tipos de notificação" action={<Saved show={justSaved && !save.isPending} />}>
      <Hint sx={{ mb: 1 }}>
        Cada alteração é guardada de imediato.{' '}
        {saved.discord_webhook_set ? 'As mensagens são enviadas para o webhook do Discord acima.' : 'Nada é enviado enquanto o webhook do Discord não estiver definido.'}
      </Hint>
      {groups.map((group) => (
        <Box key={group} component="fieldset" sx={{ border: 0, p: 0, m: 0, mt: 2, minWidth: 0 }}>
          <Box component="legend" sx={{ p: 0, mb: 0.5, typography: 'subtitle2', color: 'text.secondary' }}>
            {group}
          </Box>
          {saved.notification_types
            .filter((t) => t.group === group)
            .map((t) => (
              <FormControlLabel
                key={t.key}
                labelPlacement="start"
                sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, mx: 0, py: 0.75, borderTop: 1, borderColor: 'divider', '& .MuiFormControlLabel-label': { flex: 1, minWidth: 0 } }}
                control={<Switch checked={saved.notifications[t.key] ?? false} onChange={(e) => save.mutate({ [t.key]: e.target.checked })} />}
                label={
                  <Box sx={{ minWidth: 0 }}>
                    <Box component="span" sx={{ display: 'block', typography: 'body2', fontWeight: 600 }}>
                      {t.label}
                    </Box>
                    <Box component="span" sx={{ display: 'block', typography: 'body2', color: 'text.secondary' }}>
                      {t.description}
                    </Box>
                  </Box>
                }
              />
            ))}
        </Box>
      ))}
      <Err message={save.isError ? `Não foi possível guardar: ${errorText(save.error)}` : null} />
    </Section>
  )
}

function RefreshCard({ saved }: { saved: Settings }) {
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
    <Section title="Atualização" action={<Saved show={justSaved} />}>
      <InlineForm onSubmit={() => ok && minutes !== saved.refresh_min && save.mutate()}>
        <TextField
          label="Intervalo de atualização (minutos)"
          type="number"
          slotProps={{ htmlInput: { min: 1, max: 60, step: 1 } }}
          value={Number.isNaN(minutes) ? '' : minutes}
          onChange={(e) => {
            setJustSaved(false)
            setMinutes(e.target.value === '' ? NaN : Number(e.target.value))
          }}
          error={!ok}
          helperText={ok ? 'Com que frequência a aplicação lê o estado do carro.' : 'Indique um número inteiro entre 1 e 60.'}
          sx={{ width: { xs: '100%', sm: 280 } }}
        />
        <Button variant="contained" type="submit" disabled={!ok || minutes === saved.refresh_min} loading={save.isPending}>
          Guardar
        </Button>
      </InlineForm>
      <Err message={save.isError ? errorText(save.error) : null} />
    </Section>
  )
}

function CapacityCard({ saved }: { saved: Settings }) {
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
    <Section title="Bateria" action={<Saved show={justSaved} />}>
      <InlineForm onSubmit={() => ok && kwh !== saved.battery_capacity_kwh && save.mutate()}>
        <TextField
          label="Capacidade útil da bateria (kWh)"
          type="number"
          slotProps={{ htmlInput: { min: 10, max: 150, step: 0.1 } }}
          value={Number.isNaN(kwh) ? '' : kwh}
          onChange={(e) => {
            setJustSaved(false)
            setKwh(e.target.value === '' ? NaN : Number(e.target.value))
          }}
          error={!ok}
          helperText={ok ? 'Usada para calcular kWh, custos e consumo das cargas e viagens.' : 'Indique um valor entre 10 e 150 kWh.'}
          sx={{ width: { xs: '100%', sm: 280 } }}
        />
        <Button variant="contained" type="submit" disabled={!ok || kwh === saved.battery_capacity_kwh} loading={save.isPending}>
          Guardar
        </Button>
      </InlineForm>
      <Err message={save.isError ? errorText(save.error) : null} />
    </Section>
  )
}

function PasswordCard() {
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
    <Section title="Palavra-passe" action={<Saved show={justSaved} />}>
      <Hint sx={{ mb: 2 }}>Alterar a palavra-passe termina todas as outras sessões abertas.</Hint>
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
          <TextField label="Atual" type="password" autoComplete="current-password" slotProps={max} value={current} onChange={(e) => setCurrent(e.target.value)} />
          <TextField
            label="Nova (mínimo 8 caracteres)"
            type="password"
            autoComplete="new-password"
            slotProps={max}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            error={tooShort}
            helperText={tooShort ? `${next.length} de 8 caracteres` : undefined}
          />
          <TextField
            label="Repetir a nova"
            type="password"
            autoComplete="new-password"
            slotProps={max}
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            error={mismatch}
            helperText={mismatch ? 'As palavras-passe não coincidem.' : undefined}
          />
        </Box>
        <Err message={save.isError ? errorText(save.error) : null} />
        <Button variant="contained" type="submit" disabled={!valid} loading={save.isPending} sx={{ mt: 2, width: { xs: '100%', sm: 'auto' } }}>
          Alterar palavra-passe
        </Button>
      </Box>
    </Section>
  )
}

const TABS = [
  { value: 'psa', label: 'Conta PSA', icon: <AccountCircleOutlined fontSize="small" /> },
  { value: 'carro', label: 'Carro', icon: <DirectionsCarOutlined fontSize="small" /> },
  { value: 'locais', label: 'Locais', icon: <PlaceOutlined fontSize="small" /> },
  { value: 'notificacoes', label: 'Notificações', icon: <NotificationsOutlined fontSize="small" /> },
  { value: 'seguranca', label: 'Segurança', icon: <LockOutlined fontSize="small" /> },
] as const
type TabValue = (typeof TABS)[number]['value']

function SettingsError() {
  return <Alert severity="error">Não foi possível obter as definições.</Alert>
}

export default function Definicoes() {
  const [params, setParams] = useSearchParams()
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => apiGet<Settings>('/api/settings') })
  const setup = useQuery({ queryKey: ['setup-state'], queryFn: () => apiGet<SetupState>('/api/setup/state') })
  const raw = params.get('tab')
  // No (or an unknown) ?tab= lands on Conta PSA: the first thing to do when the account is not configured.
  const tab: TabValue = TABS.find((t) => t.value === raw)?.value ?? 'psa'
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
      <PageHeader title="Definições" subtitle="Conta PSA, carro, locais, notificações e acesso à aplicação." />
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2.5 }}>
        <Tabs value={tab} onChange={(_, v: TabValue) => select(v)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label="Secções das definições">
          {TABS.map((t) => (
            <Tab
              key={t.value}
              value={t.value}
              id={`def-tab-${t.value}`}
              aria-controls={`def-panel-${t.value}`}
              icon={t.icon}
              iconPosition="start"
              label={
                t.value === 'psa' && psaPending ? (
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                    <span>{t.label}</span>
                    <Box component="span" role="img" aria-label="por configurar" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.main' }} />
                  </Box>
                ) : (
                  t.label
                )
              }
            />
          ))}
        </Tabs>
      </Box>

      <Box role="tabpanel" id={`def-panel-${tab}`} aria-labelledby={`def-tab-${tab}`} sx={{ display: 'grid', gap: 1.75, minWidth: 0, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: tab === 'carro' ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)' } }}>
        {tab === 'psa' && (
          <Section title="Conta PSA">
            <Hint sx={{ mb: 2 }}>Ligação à conta da aplicação móvel do carro (MyPeugeot ou semelhante), necessária para ler o estado e enviar comandos.</Hint>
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
          <Suspense fallback={<Hint>A carregar locais…</Hint>}>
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
        {tab === 'seguranca' && <PasswordCard />}
      </Box>
    </Box>
  )
}
