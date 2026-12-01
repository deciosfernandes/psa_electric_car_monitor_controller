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
import { azoresNow } from '../lib/tariff'

interface Automation {
  enabled: boolean
  battery_limit_enabled: boolean
  offset_min: number
  battery_limit: number
}

const TABS = [
  { value: 'regras', label: 'Regras', icon: <RuleOutlined fontSize="small" /> },
  { value: 'tarifario', label: 'Tarifário', icon: <ScheduleOutlined fontSize="small" /> },
  { value: 'precos', label: 'Preços', icon: <EuroOutlined fontSize="small" /> },
  { value: 'atividade', label: 'Atividade', icon: <HistoryOutlined fontSize="small" /> },
] as const
type TabValue = (typeof TABS)[number]['value']

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Erro inesperado')
const Dirty = () => <Chip size="small" color="warning" variant="outlined" label="Alterações por guardar" />
const Saved = () => <Chip size="small" color="success" variant="outlined" label="Guardado" />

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
  const limit = form.battery_limit_enabled ? `${form.battery_limit} %` : null
  const upTo = limit ? ` até ${limit}` : ''
  return (
    <Section title="O que acontece em cada local">
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
        <Rule place="Casa">
          {form.enabled
            ? `No início do vazio (+${Number.isFinite(form.offset_min) ? form.offset_min : 0} min) o carro passa a carregar${upTo}; antes do fim do vazio liga o diferido para não carregar em cheias ou ponta.`
            : `Automação desligada: o horário do tarifário não é aplicado${limit ? `; só o limite de ${limit} é respeitado` : ''}.`}
        </Rule>
        <Rule place="Trabalho">Carrega ao ligar o cabo (uma vez por ligação){upTo}.</Rule>
        <Rule place="Outros locais">{limit ? `Não mexe no carregamento, exceto para parar aos ${limit}.` : 'Não mexe no carregamento.'}</Rule>
        <Rule place="Carregar agora">Em Controlo, carrega já em qualquer local e ignora o horário até desligar o cabo.</Rule>
      </Box>
    </Section>
  )
}

function SettingsCard({ saved }: { saved: Automation }) {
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
      <Section title="Carregamento diferido automático" action={dirty ? <Dirty /> : justSaved && <Saved />}>
        <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, mt: 1 }}>
          <Box>
            <FormControlLabel
              control={<Switch checked={form.enabled} onChange={(e) => edit({ enabled: e.target.checked })} />}
              label="Automação (horário em Casa)"
              sx={{ ml: -1, '& .MuiFormControlLabel-label': { fontWeight: 600 } }}
            />
            <Hint sx={{ fontSize: 12 }}>{form.enabled ? 'Ativa: segue o tarifário quando o carro está em Casa.' : 'Desligada: o horário do tarifário não é aplicado.'}</Hint>
          </Box>
          <TextField
            label="Desvio (minutos)"
            type="number"
            value={Number.isNaN(form.offset_min) ? '' : form.offset_min}
            onChange={(e) => edit({ offset_min: e.target.value === '' ? NaN : Number(e.target.value) })}
            error={!offsetOk}
            helperText={offsetOk ? 'Depois do início do vazio desligar o diferido; antes do fim, ligar (0–60).' : 'O desvio tem de ser um número inteiro entre 0 e 60 minutos.'}
            slotProps={{ htmlInput: { min: 0, max: 60, step: 1 }, input: { endAdornment: <InputAdornment position="end">min</InputAdornment> } }}
          />
          <Box>
            <FormControlLabel
              control={<Switch checked={form.battery_limit_enabled} onChange={(e) => edit({ battery_limit_enabled: e.target.checked })} />}
              label={`Limite da bateria: ${form.battery_limit} %`}
              sx={{ ml: -1, '& .MuiFormControlLabel-label': { fontWeight: 600 } }}
            />
            <Box sx={{ px: 1.5 }}>
              <Slider
                aria-label="Limite da bateria (%)"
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
              {form.battery_limit_enabled ? `Aplica-se sempre em carga, em qualquer local (para aos ${form.battery_limit} %).` : 'Limite desativado.'}
            </Hint>
          </Box>
        </Box>
        <ErrorBox message={save.isError ? errorText(save.error) : null} />
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button variant="contained" disabled={!dirty || !offsetOk} loading={save.isPending} onClick={() => save.mutate()}>
            Guardar
          </Button>
          {dirty && <Button onClick={() => setDraft(null)}>Descartar alterações</Button>}
        </Stack>
      </Section>
      <RulesExplained form={form} />
    </>
  )
}

/** Tariff draft shared by the Tarifário and Preços tabs, saved with one button. */
function useTariffDraft(saved: Tariff | undefined) {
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
  const edit = (t: Tariff) => {
    setJustSaved(false)
    save.reset()
    reset.reset()
    setDraft(t)
  }
  const discard = () => {
    save.reset()
    setDraft(null)
  }
  const error = save.isError ? errorText(save.error) : reset.isError ? errorText(reset.error) : null
  return { tariff, dirty, justSaved, save, reset, edit, discard, error }
}
type TariffDraft = ReturnType<typeof useTariffDraft>

/** Save/discard bar for the tariff draft; sticks to the bottom of the screen while there are unsaved changes. */
function TariffSaveBar({ t }: { t: TariffDraft }) {
  if (!t.dirty && !t.error && !t.justSaved) return null
  return (
    <Paper
      variant="outlined"
      role="region"
      aria-label="Guardar tarifário"
      sx={{ position: t.dirty ? 'sticky' : 'static', bottom: { xs: 8, md: 16 }, zIndex: 2, p: 1.5, mt: 2, borderRadius: 2, borderColor: t.dirty ? 'warning.main' : 'divider', boxShadow: t.dirty ? 6 : 0 }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between' }}>
        <Box>{t.dirty ? <Dirty /> : t.justSaved && !t.error && <Saved />}</Box>
        {t.dirty && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={t.discard}>Descartar alterações</Button>
            <Button variant="contained" loading={t.save.isPending} onClick={() => t.save.mutate()}>
              Guardar tarifário
            </Button>
          </Stack>
        )}
      </Stack>
      {t.error && (
        <Alert severity="error" sx={{ mt: 1.5 }}>
          {t.error}
        </Alert>
      )}
    </Paper>
  )
}

function TariffTab({ t, tariff }: { t: TariffDraft; tariff: Tariff }) {
  return (
    <Section title={`Tarifário · ${tariff.name}`}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', justifyContent: 'space-between', mb: 2.5 }}>
        <Hint sx={{ flex: '1 1 240px' }}>Horas de vazio, cheias e ponta por estação. Corrija aqui se a EDA as alterar.</Hint>
        <ConfirmButton
          size="small"
          variant="outlined"
          question={`Repor o tarifário EDA?${t.dirty ? ' As alterações por guardar perdem-se.' : ''}`}
          loading={t.reset.isPending}
          onConfirm={() => t.reset.mutate()}
        >
          Repor EDA
        </ConfirmButton>
      </Box>
      <TariffEditor tariff={tariff} onChange={t.edit} />
    </Section>
  )
}

function PricesTab({ t, tariff }: { t: TariffDraft; tariff: Tariff }) {
  const { year, month, day } = azoresNow()
  const today = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return (
    <Section title="Preços (sem IVA)">
      <Hint sx={{ mb: 2 }}>Cada preço vale a partir da data indicada; o mais recente já em vigor é usado no custo das cargas em Casa.</Hint>
      <TextField
        label="IVA"
        type="number"
        value={Number.isFinite(tariff.vat_pct) ? tariff.vat_pct : ''}
        onChange={(e) => t.edit({ ...tariff, vat_pct: e.target.value === '' ? NaN : Number(e.target.value) })}
        sx={{ width: 140, mb: 2.5 }}
        slotProps={{ htmlInput: { 'aria-label': 'IVA (%)', min: 0, max: 100, step: 'any' }, input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
      />
      <PriceTable prices={tariff.prices} today={today} vatPct={tariff.vat_pct} onChange={(prices) => t.edit({ ...tariff, prices })} />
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
  const t = useTariffDraft(tariffQ.data)

  const a = automation.data
  const subtitle = a
    ? `${a.enabled ? 'Automação ativa' : 'Automação desligada'} · desvio ${a.offset_min} min · ${a.battery_limit_enabled ? `limite ${a.battery_limit} %` : 'sem limite'}`
    : undefined
  const tariffError = tariffQ.isError && <Alert severity="error">Não foi possível obter o tarifário.</Alert>

  return (
    <Box component="section" sx={{ minWidth: 0 }}>
      <PageHeader title="Automação" subtitle={subtitle} />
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
          aria-label="Secções da automação"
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
                t.dirty && (x.value === 'tarifario' || x.value === 'precos') ? (
                  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                    <span>{x.label}</span>
                    <Box component="span" role="img" aria-label="alterações por guardar" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.main' }} />
                  </Box>
                ) : (
                  x.label
                )
              }
            />
          ))}
        </Tabs>
      </Box>

      <Box role="tabpanel" id={`auto-panel-${tab}`} aria-labelledby={`auto-tab-${tab}`}>
        {tab === 'regras' && (
          <Stack spacing={2}>
            {automation.isError && <Alert severity="error">Não foi possível obter as definições da automação.</Alert>}
            {a && <SettingsCard saved={a} />}
            <Section title="Próximos eventos · 7 dias">
              <EventsList events={events.data ?? []} />
            </Section>
          </Stack>
        )}
        {tab === 'tarifario' && (tariffError || (t.tariff && <TariffTab t={t} tariff={t.tariff} />))}
        {tab === 'precos' && (tariffError || (t.tariff && <PricesTab t={t} tariff={t.tariff} />))}
        {tab === 'atividade' && (
          <Section title="Registo de atividade">
            <ActivityList items={activity.data ?? []} />
          </Section>
        )}
      </Box>

      <TariffSaveBar t={t} />
    </Box>
  )
}
