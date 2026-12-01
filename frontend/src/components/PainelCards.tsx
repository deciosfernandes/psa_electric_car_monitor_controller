import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Typography from '@mui/material/Typography'
import HomeIcon from '@mui/icons-material/Home'
import PowerIcon from '@mui/icons-material/Power'
import PowerOffIcon from '@mui/icons-material/PowerOff'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiSend, type Place, type Status, type Tariff } from '../api'
import { ageText, fmtDate, fmtHour, fmtKm, fmtPct } from '../format'
import { Hint, Section, StatCard } from './ui'
import type { useControl } from './useControl'

const ACTION_TEXT = { defer: 'ativar diferido', charge: 'iniciar carga' } as const

function nextEventText(at: string, action: keyof typeof ACTION_TEXT): string {
  const sameDay = fmtDate(at) === fmtDate(new Date())
  return `${ACTION_TEXT[action]} ${sameDay ? 'às' : `a ${fmtDate(at).slice(0, 5)} às`} ${fmtHour(at)}`
}


/** Battery level bar with an optional marker at the charge limit. */
export function BatteryBar({ soc, limit, height = 10 }: { soc: number | null | undefined; limit?: number | null; height?: number }) {
  return (
    <Box sx={{ position: 'relative' }}>
      <LinearProgress
        variant="determinate"
        color="success"
        value={Math.max(0, Math.min(100, soc ?? 0))}
        aria-label="Nível da bateria"
        sx={{ height, borderRadius: height / 2, bgcolor: 'action.hover' }}
      />
      {limit != null && (
        <Box
          title="Limite da bateria"
          aria-hidden="true"
          sx={{ position: 'absolute', top: -3, bottom: -3, width: 2, borderRadius: 1, bgcolor: 'text.primary', left: `${limit}%`, transform: 'translateX(-50%)' }}
        />
      )}
    </Box>
  )
}

export function CableCard({ status }: { status: Status }) {
  const plugged = status.car?.plugged
  const age = ageText(status.position_age_min)
  const where = status.place_name ? `em ${status.place_name}` : status.where === 'unknown' ? 'posição desconhecida' : null
  const note = [where, age && `posição ${age}`].filter(Boolean).join(' · ')
  const Icon = plugged ? PowerIcon : PowerOffIcon
  return (
    <StatCard
      label="Cabo"
      value={
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          {plugged != null && <Icon sx={{ fontSize: 28, color: plugged ? 'success.main' : 'text.secondary' }} aria-hidden="true" />}
          <span>{plugged == null ? '—' : plugged ? 'Ligado' : 'Desligado'}</span>
        </Stack>
      }
      note={note || undefined}
    />
  )
}

export function MileageCard({ status }: { status: Status }) {
  const km = status.mileage_km ?? status.car?.mileage_km ?? null
  return <StatCard label="Quilometragem" value={km != null ? fmtKm(Math.round(km)) : '—'} />
}

export function HealthCard({ status }: { status: Status }) {
  const health = status.car?.battery_health ?? null
  if (health == null) {
    return (
      <Section title="Vida útil da bateria">
        <Hint sx={{ mt: 1 }}>não disponível</Hint>
      </Section>
    )
  }
  return <StatCard label="Vida útil da bateria" value={fmtPct(Math.round(health))} note="valor reportado pela PSA" />
}

export function HomeBanner({ positionAgeMin = null }: { positionAgeMin?: number | null }) {
  const qc = useQueryClient()
  const define = useMutation({
    mutationFn: () => apiSend<Place>('POST', '/api/places/from-car', { name: 'Casa', kind: 'home' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['status'] }),
  })
  const age = ageText(positionAgeMin)
  return (
    <Card sx={{ mb: 1.75, borderColor: 'primary.main' }}>
      <CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { xs: 'stretch', sm: 'center' } }}>
          <HomeIcon color="primary" sx={{ display: { xs: 'none', sm: 'block' } }} aria-hidden="true" />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" component="div" sx={{ fontWeight: 700 }}>
              Defina o local Casa
            </Typography>
            <Hint>A automação só atua em Casa. Com o carro estacionado em casa, use a posição atual.</Hint>
            {age && <Hint>Posição do carro {age}</Hint>}
            {define.isError && (
              <Alert severity="error" role="alert" sx={{ mt: 1 }}>
                {define.error instanceof Error ? define.error.message : 'Erro inesperado'}
              </Alert>
            )}
          </Box>
          <Button variant="contained" loading={define.isPending} onClick={() => define.mutate()} sx={{ whiteSpace: 'normal' }}>
            Usar posição atual do carro
          </Button>
        </Stack>
      </CardContent>
    </Card>
  )
}

export function AutomationCard({
  status,
  tariff,
  run,
  pending,
}: {
  status: Status
  tariff?: Tariff
  run: ReturnType<typeof useControl>['run']
  pending: string | null
}) {
  const qc = useQueryClient()
  const { automation, override, next_event, last_command, where } = status
  const toggle = useMutation({
    mutationFn: () => apiSend('PUT', '/api/automation', { ...automation, enabled: !automation.enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['status'] }),
  })
  const awayDeferred = (where === 'work' || where === 'other') && last_command?.mode === 'defer'
  return (
    <Section
      title="Automação"
      action={
        <Switch
          checked={automation.enabled}
          disabled={toggle.isPending}
          onChange={() => toggle.mutate()}
          color="success"
          slotProps={{ input: { 'aria-label': 'Automação' } }}
        />
      }
    >
      {override ? (
        <>
          <Typography variant="h3" component="div">
            Carga manual ativa
          </Typography>
          <Hint sx={{ mt: 0.5, fontSize: 12 }}>Desde as {fmtHour(override.started_at)} · até ao limite ou desligar o cabo</Hint>
          <Button
            size="small"
            variant="outlined"
            sx={{ mt: 1.5 }}
            disabled={pending !== null && pending !== 'cancel'}
            loading={pending === 'cancel'}
            onClick={() => void run('cancel', '/api/control/cancel-override')}
          >
            Cancelar
          </Button>
        </>
      ) : (
        <>
          <Typography variant="h3" component="div" sx={{ color: automation.enabled ? 'success.main' : 'text.primary' }}>
            {automation.enabled ? 'Ligada' : 'Desligada'} · só em Casa
          </Typography>
          {tariff && <Hint sx={{ fontSize: 12 }}>{tariff.name}</Hint>}
          {automation.enabled && where !== 'home' && (
            <Typography variant="body2" sx={{ mt: 1.25, fontWeight: 600, color: 'warning.main' }}>
              Em pausa · {status.paused_reason ?? 'fora de Casa'}
            </Typography>
          )}
          {automation.enabled && where === 'home' && (
            <Typography variant="body2" sx={{ mt: 1.25 }}>
              Próximo:{' '}
              {next_event ? (
                <b>{nextEventText(next_event.at, next_event.action)}</b>
              ) : (
                <Box component="span" sx={{ color: 'text.secondary' }}>
                  sem eventos previstos
                </Box>
              )}
            </Typography>
          )}
          <Hint sx={{ mt: 1, fontSize: 12 }}>
            desvio {automation.offset_min} min ·{' '}
            {automation.battery_limit_enabled === false ? 'fora de Casa: sem comandos' : `fora de Casa: só o limite de ${automation.battery_limit} %`}
          </Hint>
          {awayDeferred && (
            <Typography variant="body2" sx={{ mt: 0.75, fontWeight: 600 }}>
              Programa diferido ativo no carro
            </Typography>
          )}
        </>
      )}
      {toggle.isError && (
        <Alert severity="error" role="alert" sx={{ mt: 1.5 }}>
          {toggle.error instanceof Error ? toggle.error.message : 'Erro inesperado'}
        </Alert>
      )}
    </Section>
  )
}
