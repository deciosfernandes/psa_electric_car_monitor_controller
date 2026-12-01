import { useQuery } from '@tanstack/react-query'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Chip from '@mui/material/Chip'
import Stack from '@mui/material/Stack'
import Link from '@mui/material/Link'
import Typography from '@mui/material/Typography'
import { Link as RouterLink } from 'react-router'
import BatteryStdIcon from '@mui/icons-material/BatteryStd'
import BoltIcon from '@mui/icons-material/Bolt'
import { lazy, Suspense, type ReactNode } from 'react'
import { apiGet, type Activity, type BatterySample, type Consumption, type Tariff } from '../api'
import { ActivityList } from '../components/ActivityList'
import { AutomationCard, BatteryBar, CableCard, HealthCard, HomeBanner, MileageCard } from '../components/PainelCards'
import { QuickActions } from '../components/QuickActions'
import { StatusPill } from '../components/StatusPill'
import { TariffStrip } from '../components/TariffStrip'
import { CardGrid, Hint, PageHeader, Section, StatCard } from '../components/ui'
import { useControl } from '../components/useControl'
import { distanceUnit, distanceValue, fmtCostPer100, fmtDistance, fmtMoney, fmtPct, fmtSpeed } from '../format'
import { useT } from '../i18n'
import { pillState } from '../lib/pill'
import { useStatus } from '../useStatus'

const BatteryChart = lazy(() => import('../components/BatteryChart').then((m) => ({ default: m.BatteryChart })))

const REFRESH = 30_000

/** Charging cost of the last 30 days (default range of /api/consumption), with €/100 km; links to Consumo. */
function CostCard() {
  const q = useQuery({ queryKey: ['consumption', 'last30'], queryFn: () => apiGet<Consumption>('/api/consumption') })
  const t = useT()
  const d = q.data
  const approx = d && d.unpriced > 0 ? '≈ ' : ''
  return (
    <StatCard
      label={t('painel.cost30')}
      value={d ? `${approx}${fmtMoney(d.cost_eur)}` : '—'}
      note={
        d && (
          <>
            {d.eur_100km != null ? `${approx}${fmtCostPer100(d.eur_100km)}` : t('painel.noTrips')} · {fmtDistance(d.km)} ·{' '}
            <Link component={RouterLink} to="/consumo" underline="hover">
              {t('painel.seeConsumption')}
            </Link>
          </>
        )
      }
    />
  )
}

export default function Painel() {
  const { data: status, isError } = useStatus()
  const tariff = useQuery({ queryKey: ['tariff'], queryFn: () => apiGet<Tariff>('/api/tariff') })
  const battery = useQuery({
    queryKey: ['battery', 24],
    queryFn: () => apiGet<BatterySample[]>('/api/battery?hours=24'),
    refetchInterval: REFRESH,
  })
  const activity = useQuery({
    queryKey: ['activity', 8],
    queryFn: () => apiGet<Activity[]>('/api/activity?limit=8'),
    refetchInterval: REFRESH,
  })
  const { run, pending, toast } = useControl()
  const t = useT()

  if (isError) return <Alert severity="error">{t('painel.statusError')}</Alert>
  if (!status) return null

  const car = status.car
  const pill = pillState(status, activity.data, t)
  const charging = car?.charging === true
  const limitOn = status.automation.battery_limit_enabled !== false
  const subtitle = car ? (car.locked === null ? undefined : car.locked ? t('painel.locked') : t('painel.unlocked')) : t('painel.noCar')

  return (
    <Box component="section">
      <PageHeader title={t('nav.painel')} subtitle={subtitle} actions={pill && <StatusPill state={pill} />} />

      {status.where === 'unset' && <HomeBanner positionAgeMin={status.position_age_min} />}

      <Box sx={{ display: 'grid', gap: 1.75, mb: 1.75, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
        <Box sx={{ gridColumn: { md: 'span 2' }, minWidth: 0 }}>
          <Section title={t('painel.batteryRange')}>
            <Stack direction="row" sx={{ flexWrap: 'wrap', alignItems: 'flex-end', columnGap: { xs: 3, sm: 5 }, rowGap: 1 }}>
              <Figure value={car?.soc != null ? Math.round(car.soc) : '—'} unit="%" caption={t('car.battery')} />
              <Figure value={car?.range_km != null ? Math.round(distanceValue(car.range_km)) : '—'} unit={distanceUnit()} caption={t('painel.range')} />
            </Stack>
            <Box sx={{ mt: 2 }}>
              <BatteryBar soc={car?.soc} limit={limitOn ? status.automation.battery_limit : null} height={12} />
            </Box>
            <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: 1 }}>
              {charging ? (
                <Chip
                  color="success"
                  icon={<BoltIcon />}
                  label={car.charge_rate_kmh ? `${t('car.charging')} · +${fmtSpeed(car.charge_rate_kmh)}` : t('car.charging')}
                />
              ) : (
                <Chip variant="outlined" icon={<BatteryStdIcon />} label={t('painel.notCharging')} />
              )}
              <Hint sx={{ fontSize: 12 }}>{limitOn ? t('painel.limit', { pct: fmtPct(status.automation.battery_limit) }) : t('painel.noLimit')}</Hint>
            </Stack>
          </Section>
        </Box>
        <AutomationCard status={status} tariff={tariff.data} run={run} pending={pending} />
      </Box>

      <CardGrid cols={4}>
        <CostCard />
        <CableCard status={status} />
        <MileageCard status={status} />
        <HealthCard status={status} />
      </CardGrid>

      <Box sx={{ mb: 1.75 }}>
        <Section title={t('painel.quickActions')}>
          <QuickActions car={car} run={run} pending={pending} />
        </Section>
      </Box>

      {tariff.data && (
        <Box sx={{ mb: 1.75 }}>
          <TariffStrip tariff={tariff.data} />
        </Box>
      )}

      <Box sx={{ display: 'grid', gap: 1.75, gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr' } }}>
        <Box sx={{ minWidth: 0 }}>
          <Section title={t('painel.battery24h')}>
            <Suspense fallback={null}>
              <BatteryChart samples={battery.data ?? []} />
            </Suspense>
          </Section>
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Section title={t('painel.activity')}>
            <ActivityList items={activity.data ?? []} />
          </Section>
        </Box>
      </Box>
      {toast}
    </Box>
  )
}

/** Hero figure: big number with unit and a small caption below. */
function Figure({ value, unit, caption }: { value: ReactNode; unit: string; caption: string }) {
  return (
    <Box>
      <Typography component="div" sx={{ fontSize: { xs: 44, md: 56 }, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.03em' }}>
        {value}
        <Typography component="span" sx={{ fontSize: { xs: 18, md: 22 }, fontWeight: 600, ml: 0.75, color: 'text.secondary' }}>
          {unit}
        </Typography>
      </Typography>
      <Hint sx={{ mt: 0.5, fontSize: 12 }}>{caption}</Hint>
    </Box>
  )
}
