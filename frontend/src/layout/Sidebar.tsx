import BarChartOutlined from '@mui/icons-material/BarChartOutlined'
import BoltOutlined from '@mui/icons-material/BoltOutlined'
import DirectionsCarFilled from '@mui/icons-material/DirectionsCarFilled'
import ExpandMore from '@mui/icons-material/ExpandMore'
import Refresh from '@mui/icons-material/Refresh'
import ButtonBase from '@mui/material/ButtonBase'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import CircularProgress from '@mui/material/CircularProgress'
import IconButton from '@mui/material/IconButton'
import DarkMode from '@mui/icons-material/DarkMode'
import LightMode from '@mui/icons-material/LightMode'
import SettingsBrightness from '@mui/icons-material/SettingsBrightness'
import LinearProgress from '@mui/material/LinearProgress'
import { useColorScheme } from '@mui/material/styles'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import { useControl } from '../components/useControl'
import { fmtDistance, fmtPct } from '../format'
import { useT, type MessageKey, type TFunction } from '../i18n'
import DashboardOutlined from '@mui/icons-material/DashboardOutlined'
import EvStationOutlined from '@mui/icons-material/EvStationOutlined'
import Logout from '@mui/icons-material/Logout'
import MapOutlined from '@mui/icons-material/MapOutlined'
import ScheduleOutlined from '@mui/icons-material/ScheduleOutlined'
import SettingsOutlined from '@mui/icons-material/SettingsOutlined'
import TuneOutlined from '@mui/icons-material/TuneOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router'
import { apiGet, apiSend, type CarSummary } from '../api'
import { selectVin } from '../lib/car'
import { useStatus } from '../useStatus'

const NAV: { to: string; label: MessageKey; icon: ReactNode }[] = [
  { to: '/', label: 'nav.painel', icon: <DashboardOutlined fontSize="small" /> },
  { to: '/automacao', label: 'nav.automacao', icon: <ScheduleOutlined fontSize="small" /> },
  { to: '/cargas', label: 'nav.cargas', icon: <EvStationOutlined fontSize="small" /> },
  { to: '/viagens', label: 'nav.viagens', icon: <MapOutlined fontSize="small" /> },
  { to: '/consumo', label: 'nav.consumo', icon: <BarChartOutlined fontSize="small" /> },
  { to: '/controlo', label: 'nav.controlo', icon: <TuneOutlined fontSize="small" /> },
  { to: '/definicoes', label: 'nav.definicoes', icon: <SettingsOutlined fontSize="small" /> },
]

function minutesAgo(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000))
}

function LogoutButton() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const t = useT()
  const [busy, setBusy] = useState(false)
  const logout = async () => {
    setBusy(true)
    try {
      await apiSend('POST', '/api/auth/logout')
    } catch {
      /* the session is dropped client-side anyway */
    }
    qc.clear() // no cached data of the old session survives
    navigate('/login', { replace: true })
  }
  return (
    <Button fullWidth variant="outlined" color="inherit" startIcon={<Logout fontSize="small" />} disabled={busy} onClick={() => void logout()} sx={{ mt: 1.5, borderColor: 'divider' }}>
      {t('nav.logout')}
    </Button>
  )
}

function ageLabel(t: TFunction, min: number): string {
  if (min < 1) return t('common.justNow')
  return min < 60 ? t('common.agoMin', { n: min }) : t('car.agoHoursMin', { h: Math.floor(min / 60), m: String(min % 60).padStart(2, '0') })
}

/** Auto (follow the OS) / light / dark; MUI remembers the choice in localStorage. */
function ThemeToggle() {
  const { mode, setMode } = useColorScheme()
  const t = useT()
  if (!mode) return null // first render before MUI resolves the stored mode
  const opts = [
    { value: 'system', label: t('car.themeSystem'), icon: <SettingsBrightness sx={{ fontSize: 16 }} /> },
    { value: 'light', label: t('car.themeLight'), icon: <LightMode sx={{ fontSize: 16 }} /> },
    { value: 'dark', label: t('car.themeDark'), icon: <DarkMode sx={{ fontSize: 16 }} /> },
  ] as const
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={mode}
      aria-label={t('car.theme')}
      onChange={(_, v: 'system' | 'light' | 'dark' | null) => v && setMode(v)}
      sx={{ '& .MuiToggleButton-root': { p: 0.5, color: 'text.secondary' }, '& .MuiToggleButton-root.Mui-selected': { color: 'primary.main' } }}
    >
      {opts.map((o) => (
        <Tooltip key={o.value} title={o.label}>
          <ToggleButton value={o.value} aria-label={o.label}>
            {o.icon}
          </ToggleButton>
        </Tooltip>
      ))}
    </ToggleButtonGroup>
  )
}

/** Car name; with more than one car on the PSA account it opens a menu to switch the car every page shows. */
function CarPicker({ name, vin }: { name: string; vin?: string }) {
  const qc = useQueryClient()
  const t = useT()
  const cars = useQuery({ queryKey: ['cars'], queryFn: () => apiGet<CarSummary[]>('/api/cars'), staleTime: 60_000 })
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const list = cars.data ?? []
  const label = (
    <Typography title={vin} sx={{ fontWeight: 700, fontSize: 14, lineHeight: 1.3, textAlign: 'left' }}>
      {name.replace(/-/g, '‑') /* non-breaking hyphen: wrap 'Peugeot e-2008' at the space only */}
    </Typography>
  )
  if (list.length < 2) return label
  const pick = (v: string) => {
    setAnchor(null)
    if (v === vin) return
    selectVin(v)
    void qc.resetQueries({ predicate: (q) => q.queryKey[0] !== 'auth' && q.queryKey[0] !== 'cars' }) // refetch for the new car
  }
  return (
    <>
      <ButtonBase
        aria-label={t('car.switchAria', { name })}
        aria-haspopup="menu"
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ maxWidth: '100%', borderRadius: 1, justifyContent: 'flex-start', gap: 0.25 }}
      >
        {label}
        <ExpandMore sx={{ fontSize: 18, color: 'text.secondary', flexShrink: 0 }} />
      </ButtonBase>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {list.map((c) => (
          <MenuItem key={c.vin} selected={c.vin === vin} onClick={() => pick(c.vin)}>
            <ListItemText primary={c.name ?? c.vin} secondary={c.soc != null ? `${fmtPct(Math.round(c.soc))}${c.charging ? ` · ${t('car.chargingLower')}` : ''}` : undefined} />
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

/** The car at a glance, in one place: name, battery, range, charging state, data age, MQTT link, refresh. */
function CarCard() {
  const { data } = useStatus()
  const { run, pending, toast } = useControl()
  const t = useT()
  const car = data?.car ?? null
  const soc = car?.soc ?? null
  const state = !car || car.plugged == null ? null : car.charging ? t('car.charging') : car.plugged ? t('car.plugged') : t('car.unplugged')
  const mqtt = data?.mqtt_connected
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: '14px', p: 1.5, mb: 2, bgcolor: 'background.paper' }} aria-live="polite">
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
        <Box aria-hidden="true" sx={{ width: 36, height: 36, flexShrink: 0, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: 'action.selected', color: 'primary.main' }}>
          <DirectionsCarFilled fontSize="small" />
        </Box>
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <CarPicker name={data?.car_name ?? t('car.myCar')} vin={car?.vin} />
          <Typography variant="caption" component="div" sx={{ color: 'text.secondary', lineHeight: 1.3 }}>
            {car ? [state, ageLabel(t, minutesAgo(car.at))].filter(Boolean).join(' · ') : data ? t('car.noData') : t('car.updating')}
          </Typography>
        </Box>
        <Tooltip title={t('car.refreshTip')}>
          <span>
            <IconButton size="small" aria-label={t('car.refreshAria')} disabled={!car || pending !== null} onClick={() => void run('wakeup', '/api/control/wakeup')}>
              {pending === 'wakeup' ? <CircularProgress size={16} /> : <Refresh fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
      </Stack>

      {car && (
        <Box sx={{ mt: 1.5 }}>
          <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
            <Typography component="div" sx={{ fontSize: 26, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.02em' }}>
              {soc != null ? Math.round(soc) : '—'}
              <Typography component="span" sx={{ fontSize: 14, fontWeight: 600, color: 'text.secondary', ml: 0.25 }}>
                %
              </Typography>
            </Typography>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
              {car.charging && <BoltOutlined sx={{ fontSize: 16, color: 'success.main' }} aria-hidden="true" />}
              {car.range_km != null && (
                <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 600 }}>
                  {fmtDistance(car.range_km)}
                </Typography>
              )}
            </Stack>
          </Stack>
          {soc != null && <LinearProgress variant="determinate" value={soc} color={car.charging ? 'success' : 'primary'} aria-label={t('car.battery')} sx={{ mt: 1, height: 4, borderRadius: 2 }} />}
        </Box>
      )}

      <Stack direction="row" sx={{ mt: 1.5, pt: 1.25, borderTop: 1, borderColor: 'divider', alignItems: 'center', justifyContent: 'space-between' }}>
        <Tooltip title={mqtt ? t('car.mqttOnTip') : t('car.mqttOffTip')}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box component="span" aria-hidden="true" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: mqtt ? 'success.main' : 'error.main' }} />
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {mqtt ? t('car.mqttOn') : t('car.mqttOff')}
            </Typography>
          </Stack>
        </Tooltip>
        <ThemeToggle />
      </Stack>
      {toast}
    </Box>
  )
}

/** Navigation column; `onNavigate` closes the phone drawer after a choice. */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT()
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', p: 1.5 }}>
      <CarCard />
      <List component="nav" aria-label={t('nav.main')} dense disablePadding>
        {NAV.map(({ to, label, icon }) => (
          <ListItemButton
            key={to}
            component={NavLink}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            sx={{
              borderRadius: 2,
              mb: 0.25,
              color: 'text.secondary',
              '&.active': { bgcolor: 'action.selected', color: 'text.primary', fontWeight: 600 },
              '&.active .MuiListItemIcon-root': { color: 'primary.main' },
            }}
          >
            <ListItemIcon sx={{ minWidth: 34, color: 'inherit' }}>{icon}</ListItemIcon>
            <ListItemText primary={t(label)} slotProps={{ primary: { sx: { fontSize: 14, fontWeight: 'inherit' } } }} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ mt: 'auto', pt: 2 }}>
        <LogoutButton />
      </Box>
    </Box>
  )
}
