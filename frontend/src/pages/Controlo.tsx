import AcUnitIcon from '@mui/icons-material/AcUnit'
import BoltIcon from '@mui/icons-material/Bolt'
import CampaignIcon from '@mui/icons-material/Campaign'
import EvStationIcon from '@mui/icons-material/EvStation'
import HighlightIcon from '@mui/icons-material/Highlight'
import LockIcon from '@mui/icons-material/Lock'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { apiGet, type Activity, type CarSnapshot } from '../api'
import { ActivityList } from '../components/ActivityList'
import { BatteryBar } from '../components/PainelCards'
import { ConfirmButton, PageHeader, Section } from '../components/ui'
import { useControl } from '../components/useControl'
import { fmtHour } from '../format'
import { useStatus } from '../useStatus'

type Last = { key: string; ok: boolean; message: string } | null
type Tone = 'ok' | 'warn' | 'muted' | 'primary'

const DOT: Record<Tone, string> = { ok: 'success.main', warn: 'warning.main', primary: 'primary.main', muted: 'text.disabled' }
const ICON = { fontSize: 'small', sx: { color: 'text.secondary' } } as const

function Result({ last, ids }: { last: Last; ids: string[] }) {
  if (!last || !ids.includes(last.key)) return null
  return (
    <Typography role="status" variant="caption" component="div" sx={{ mt: 1.5, fontWeight: 600, color: last.ok ? 'success.main' : 'error.main' }}>
      {last.ok ? `Confirmado · ${last.message}` : `Falhou: ${last.message}`}
    </Typography>
  )
}

/** One car function: current state up front (big), what it means below, then the action(s) that change it. */
function ControlCard(props: { title: string; icon?: ReactNode; state: string; tone?: Tone; detail?: ReactNode; children: ReactNode; last: Last; ids: string[] }) {
  return (
    <Section
      title={props.title}
      action={props.icon}
      sx={{ display: 'flex', flexDirection: 'column', '& > .MuiCardContent-root': { flex: 1, display: 'flex', flexDirection: 'column' } }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        {props.tone && <Box aria-hidden="true" sx={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, bgcolor: DOT[props.tone] }} />}
        <Typography component="span" sx={{ fontSize: 22, fontWeight: 700, lineHeight: 1.2 }}>
          {props.state}
        </Typography>
      </Stack>
      {props.detail && (
        <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.5 }}>
          {props.detail}
        </Typography>
      )}
      <Box sx={{ mt: 'auto', pt: 2.5, display: 'flex', flexWrap: 'wrap', gap: 1 }}>{props.children}</Box>
      <Result last={props.last} ids={props.ids} />
    </Section>
  )
}

function chargeState(car: CarSnapshot | null): { state: string; tone: Tone; detail?: string } {
  if (!car || car.plugged == null) return { state: 'Desconhecido', tone: 'muted' }
  if (car.charging) return { state: 'A carregar', tone: 'ok', detail: car.charge_rate_kmh ? `${car.charge_rate_kmh} km/h` : undefined }
  if (car.plugged) return { state: 'Ligado, em espera', tone: 'primary' }
  return { state: 'Desligado', tone: 'muted', detail: 'Cabo não ligado' }
}

export default function Controlo() {
  const { data } = useStatus()
  const { run, pending, last, toast } = useControl()
  const activity = useQuery({ queryKey: ['activity', 'control'], queryFn: () => apiGet<Activity[]>('/api/activity?limit=100'), refetchInterval: 30_000 })
  const commands = (activity.data ?? []).filter((a) => a.source === 'control').slice(0, 10)
  const car = data?.car ?? null
  const off = !car || pending !== null

  const btn = (id: string, label: string, path: string, body?: unknown, opts?: { primary?: boolean; confirm?: string; icon?: ReactNode }) => {
    const common = {
      variant: opts?.primary ? ('contained' as const) : ('outlined' as const),
      disabled: off,
      loading: pending === id,
      loadingPosition: 'start' as const,
      startIcon: opts?.icon,
      sx: { flex: { xs: '1 1 auto', sm: '0 0 auto' } },
    }
    return opts?.confirm ? (
      <ConfirmButton key={id} {...common} question={opts.confirm} onConfirm={() => void run(id, path, body)}>
        {label}
      </ConfirmButton>
    ) : (
      <Button key={id} {...common} onClick={() => void run(id, path, body)}>
        {label}
      </Button>
    )
  }

  const charge = chargeState(car)
  const locked = car?.locked
  const precond = car?.precond_on
  const limit = data?.automation?.battery_limit_enabled ? data.automation.battery_limit : null

  return (
    <Box component="section">
      <PageHeader title="Controlo" subtitle="Estado de cada função e as ações que o alteram" />
      {!car && (
        <Alert severity="info" sx={{ mb: 1.75 }}>
          Sem ligação ao carro: configure a conta PSA em Definições.
        </Alert>
      )}

      <Box sx={{ display: 'grid', gap: 1.75, mb: 1.75, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', xl: 'repeat(4, 1fr)' } }}>
        <ControlCard
          title="Carga"
          icon={<EvStationIcon {...ICON} />}
          state={data?.override ? 'Carga manual' : charge.state}
          tone={data?.override ? 'warn' : charge.tone}
          detail={
            <>
              {data?.override ? `Desde ${fmtHour(data.override.started_at)}; a automação retoma ao desligar o cabo` : charge.detail}
              {car?.soc != null && (
                <Box sx={{ mt: 1.5 }}>
                  <BatteryBar soc={car.soc} limit={limit} height={8} />
                  <Box sx={{ mt: 0.75 }}>
                    {Math.round(car.soc)} %{limit != null && ` · limite ${limit} %`}
                  </Box>
                </Box>
              )}
            </>
          }
          last={last}
          ids={['charge', 'cancel']}
        >
          {data?.override
            ? btn('cancel', 'Cancelar carga manual', '/api/control/cancel-override', undefined, { primary: true })
            : btn('charge', 'Carregar agora', '/api/control/charge-now', undefined, { primary: true, icon: <BoltIcon /> })}
        </ControlCard>

        <ControlCard
          title="Climatização"
          icon={<AcUnitIcon {...ICON} />}
          state={precond == null ? 'Desconhecido' : precond ? 'Ligada' : 'Desligada'}
          tone={precond ? 'ok' : 'muted'}
          last={last}
          ids={['precond-on', 'precond-off']}
        >
          {precond !== true && btn('precond-on', 'Ligar', '/api/control/precondition', { on: true }, { primary: precond === false })}
          {precond !== false && btn('precond-off', 'Desligar', '/api/control/precondition', { on: false })}
        </ControlCard>

        <ControlCard
          title="Fechaduras"
          icon={locked === false ? <LockOpenIcon fontSize="small" sx={{ color: 'warning.main' }} /> : <LockIcon {...ICON} />}
          state={locked == null ? 'Desconhecido' : locked ? 'Trancado' : 'Destrancado'}
          tone={locked == null ? 'muted' : locked ? 'ok' : 'warn'}
          last={last}
          ids={['lock', 'unlock']}
        >
          {locked !== true && btn('lock', 'Trancar', '/api/control/lock', { locked: true }, { primary: locked === false })}
          {locked !== false && btn('unlock', 'Destrancar', '/api/control/lock', { locked: false }, { confirm: 'Destrancar o carro?' })}
        </ControlCard>

        <ControlCard
          title="Sinalizar"
          icon={<CampaignIcon {...ICON} />}
          state="Buzina e luzes"
          detail="Para encontrar o carro"
          last={last}
          ids={['horn', 'lights']}
        >
          {btn('lights', 'Piscar luzes', '/api/control/lights', undefined, { icon: <HighlightIcon /> })}
          {btn('horn', 'Buzina', '/api/control/horn', undefined, { confirm: 'Tocar a buzina?', icon: <CampaignIcon /> })}
        </ControlCard>
      </Box>

      <Section title="Comandos recentes">
        <ActivityList items={commands} />
      </Section>
      {toast}
    </Box>
  )
}
