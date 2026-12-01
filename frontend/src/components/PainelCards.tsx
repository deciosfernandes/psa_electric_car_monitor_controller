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
import { ageText, fmtDate, fmtDistance, fmtHour, fmtPct, fmtShortDate } from '../format'
import { useT, type TFunction } from '../i18n'
import { Hint, Section, StatCard } from './ui'
import type { useControl } from './useControl'

function nextEventText(t: TFunction, at: string, action: 'defer' | 'charge'): string {
  const what = t(action === 'defer' ? 'painel.actionDefer' : 'painel.actionCharge')
  return fmtDate(at) === fmtDate(new Date())
    ? t('painel.nextToday', { action: what, hour: fmtHour(at) })
    : t('painel.nextOn', { action: what, date: fmtShortDate(at), hour: fmtHour(at) })
}


/** Battery level bar with an optional marker at the charge limit. */
export function BatteryBar({ soc, limit, height = 10 }: { soc: number | null | undefined; limit?: number | null; height?: number }) {
  const t = useT()
  return (
    <Box sx={{ position: 'relative' }}>
      <LinearProgress
        variant="determinate"
        color="success"
        value={Math.max(0, Math.min(100, soc ?? 0))}
        aria-label={t('painel.batteryLevel')}
        sx={{ height, borderRadius: height / 2, bgcolor: 'action.hover' }}
      />
      {limit != null && (
        <Box
          title={t('painel.batteryLimit')}
          aria-hidden="true"
          sx={{ position: 'absolute', top: -3, bottom: -3, width: 2, borderRadius: 1, bgcolor: 'text.primary', left: `${limit}%`, transform: 'translateX(-50%)' }}
        />
      )}
    </Box>
  )
}

export function CableCard({ status }: { status: Status }) {
  const t = useT()
  const plugged = status.car?.plugged
  const age = ageText(status.position_age_min)
  const where = status.place_name ? t('painel.atPlace', { place: status.place_name }) : status.where === 'unknown' ? t('painel.positionUnknown') : null
  const note = [where, age && t('painel.positionAge', { age })].filter(Boolean).join(' · ')
  const Icon = plugged ? PowerIcon : PowerOffIcon
  return (
    <StatCard
      label={t('painel.cable')}
      value={
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          {plugged != null && <Icon sx={{ fontSize: 28, color: plugged ? 'success.main' : 'text.secondary' }} aria-hidden="true" />}
          <span>{plugged == null ? '—' : plugged ? t('car.plugged') : t('car.unplugged')}</span>
        </Stack>
      }
      note={note || undefined}
    />
  )
}

export function MileageCard({ status }: { status: Status }) {
  const t = useT()
  const km = status.mileage_km ?? status.car?.mileage_km ?? null
  return <StatCard label={t('painel.mileage')} value={km != null ? fmtDistance(Math.round(km)) : '—'} />
}

export function HealthCard({ status }: { status: Status }) {
  const t = useT()
  const health = status.car?.battery_health ?? null
  if (health == null) {
    return (
      <Section title={t('painel.batteryHealth')}>
        <Hint sx={{ mt: 1 }}>{t('painel.notAvailable')}</Hint>
      </Section>
    )
  }
  return <StatCard label={t('painel.batteryHealth')} value={fmtPct(Math.round(health))} note={t('painel.reportedByPsa')} />
}

export function HomeBanner({ positionAgeMin = null }: { positionAgeMin?: number | null }) {
  const qc = useQueryClient()
  const t = useT()
  const define = useMutation({
    mutationFn: () => apiSend<Place>('POST', '/api/places/from-car', { name: t('place.home'), kind: 'home' }),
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
              {t('painel.defineHome')}
            </Typography>
            <Hint>{t('painel.defineHomeHint')}</Hint>
            {age && <Hint>{t('painel.carPositionAge', { age })}</Hint>}
            {define.isError && (
              <Alert severity="error" role="alert" sx={{ mt: 1 }}>
                {define.error instanceof Error ? define.error.message : t('common.unexpectedError')}
              </Alert>
            )}
          </Box>
          <Button variant="contained" loading={define.isPending} onClick={() => define.mutate()} sx={{ whiteSpace: 'normal' }}>
            {t('painel.useCarPosition')}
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
  const t = useT()
  const { automation, override, next_event, last_command, where } = status
  const toggle = useMutation({
    mutationFn: () => apiSend('PUT', '/api/automation', { ...automation, enabled: !automation.enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['status'] }),
  })
  const awayDeferred = (where === 'work' || where === 'other') && last_command?.mode === 'defer'
  return (
    <Section
      title={t('nav.automacao')}
      action={
        <Switch
          checked={automation.enabled}
          disabled={toggle.isPending}
          onChange={() => toggle.mutate()}
          color="success"
          slotProps={{ input: { 'aria-label': t('nav.automacao') } }}
        />
      }
    >
      {override ? (
        <>
          <Typography variant="h3" component="div">
            {t('painel.manualActive')}
          </Typography>
          <Hint sx={{ mt: 0.5, fontSize: 12 }}>{t('painel.manualSince', { hour: fmtHour(override.started_at) })}</Hint>
          <Button
            size="small"
            variant="outlined"
            sx={{ mt: 1.5 }}
            disabled={pending !== null && pending !== 'cancel'}
            loading={pending === 'cancel'}
            onClick={() => void run('cancel', '/api/control/cancel-override')}
          >
            {t('common.cancel')}
          </Button>
        </>
      ) : (
        <>
          <Typography variant="h3" component="div" sx={{ color: automation.enabled ? 'success.main' : 'text.primary' }}>
            {automation.enabled ? t('painel.autoOn') : t('painel.autoOff')}
          </Typography>
          {tariff && <Hint sx={{ fontSize: 12 }}>{tariff.name}</Hint>}
          {automation.enabled && where !== 'home' && (
            <Typography variant="body2" sx={{ mt: 1.25, fontWeight: 600, color: 'warning.main' }}>
              {t('painel.paused', { reason: status.paused_reason ?? t('painel.awayFromHome') })}
            </Typography>
          )}
          {automation.enabled && where === 'home' && (
            <Typography variant="body2" sx={{ mt: 1.25 }}>
              {t('painel.next')}{' '}
              {next_event ? (
                <b>{nextEventText(t, next_event.at, next_event.action)}</b>
              ) : (
                <Box component="span" sx={{ color: 'text.secondary' }}>
                  {t('painel.noEvents')}
                </Box>
              )}
            </Typography>
          )}
          <Hint sx={{ mt: 1, fontSize: 12 }}>
            {t('painel.offset', { min: automation.offset_min })} ·{' '}
            {automation.battery_limit_enabled === false ? t('painel.awayNoCommands') : t('painel.awayLimitOnly', { pct: fmtPct(automation.battery_limit) })}
          </Hint>
          {awayDeferred && (
            <Typography variant="body2" sx={{ mt: 0.75, fontWeight: 600 }}>
              {t('painel.deferredOnCar')}
            </Typography>
          )}
        </>
      )}
      {toggle.isError && (
        <Alert severity="error" role="alert" sx={{ mt: 1.5 }}>
          {toggle.error instanceof Error ? toggle.error.message : t('common.unexpectedError')}
        </Alert>
      )}
    </Section>
  )
}
