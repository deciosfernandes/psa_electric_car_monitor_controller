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
import { fmtKm } from '../format'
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

const NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Painel', icon: <DashboardOutlined fontSize="small" /> },
  { to: '/automacao', label: 'Automação', icon: <ScheduleOutlined fontSize="small" /> },
  { to: '/cargas', label: 'Cargas', icon: <EvStationOutlined fontSize="small" /> },
  { to: '/viagens', label: 'Viagens', icon: <MapOutlined fontSize="small" /> },
  { to: '/consumo', label: 'Consumo', icon: <BarChartOutlined fontSize="small" /> },
  { to: '/controlo', label: 'Controlo', icon: <TuneOutlined fontSize="small" /> },
  { to: '/definicoes', label: 'Definições', icon: <SettingsOutlined fontSize="small" /> },
]

function minutesAgo(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000))
}

function LogoutButton() {
  const qc = useQueryClient()
  const navigate = useNavigate()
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
      Terminar sessão
    </Button>
  )
}

function ageLabel(min: number): string {
  if (min < 1) return 'agora mesmo'
  return min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
}

/** Auto (follow the OS) / light / dark; MUI remembers the choice in localStorage. */
function ThemeToggle() {
  const { mode, setMode } = useColorScheme()
  if (!mode) return null // first render before MUI resolves the stored mode
  const opts = [
    { value: 'system', label: 'automático', icon: <SettingsBrightness sx={{ fontSize: 16 }} /> },
    { value: 'light', label: 'claro', icon: <LightMode sx={{ fontSize: 16 }} /> },
    { value: 'dark', label: 'escuro', icon: <DarkMode sx={{ fontSize: 16 }} /> },
  ] as const
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={mode}
      aria-label="Tema"
      onChange={(_, v: 'system' | 'light' | 'dark' | null) => v && setMode(v)}
      sx={{ '& .MuiToggleButton-root': { p: 0.5, color: 'text.secondary' }, '& .MuiToggleButton-root.Mui-selected': { color: 'primary.main' } }}
    >
      {opts.map((o) => (
        <Tooltip key={o.value} title={`Tema ${o.label}`}>
          <ToggleButton value={o.value} aria-label={`Tema ${o.label}`}>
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
        aria-label={`Carro: ${name}. Mudar de carro`}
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
            <ListItemText primary={c.name ?? c.vin} secondary={c.soc != null ? `${Math.round(c.soc)} %${c.charging ? ' · a carregar' : ''}` : undefined} />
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
  const car = data?.car ?? null
  const soc = car?.soc ?? null
  const state = !car || car.plugged == null ? null : car.charging ? 'A carregar' : car.plugged ? 'Ligado' : 'Desligado'
  const mqtt = data?.mqtt_connected
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: '14px', p: 1.5, mb: 2, bgcolor: 'background.paper' }} aria-live="polite">
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
        <Box aria-hidden="true" sx={{ width: 36, height: 36, flexShrink: 0, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: 'action.selected', color: 'primary.main' }}>
          <DirectionsCarFilled fontSize="small" />
        </Box>
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <CarPicker name={data?.car_name ?? 'O meu carro'} vin={car?.vin} />
          <Typography variant="caption" component="div" sx={{ color: 'text.secondary', lineHeight: 1.3 }}>
            {car ? [state, ageLabel(minutesAgo(car.at))].filter(Boolean).join(' · ') : data ? 'Sem dados do carro' : 'A atualizar…'}
          </Typography>
        </Box>
        <Tooltip title="Atualizar dados (acorda o carro)">
          <span>
            <IconButton size="small" aria-label="Atualizar dados do carro" disabled={!car || pending !== null} onClick={() => void run('wakeup', '/api/control/wakeup')}>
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
                  {fmtKm(car.range_km)}
                </Typography>
              )}
            </Stack>
          </Stack>
          {soc != null && <LinearProgress variant="determinate" value={soc} color={car.charging ? 'success' : 'primary'} aria-label="Bateria" sx={{ mt: 1, height: 4, borderRadius: 2 }} />}
        </Box>
      )}

      <Stack direction="row" sx={{ mt: 1.5, pt: 1.25, borderTop: 1, borderColor: 'divider', alignItems: 'center', justifyContent: 'space-between' }}>
        <Tooltip title={mqtt ? 'Ligação MQTT ativa: comandos e atualizações em tempo real' : 'Sem ligação MQTT: comandos e atualizações em tempo real indisponíveis'}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box component="span" aria-hidden="true" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: mqtt ? 'success.main' : 'error.main' }} />
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              MQTT {mqtt ? 'ligado' : 'desligado'}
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
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', p: 1.5 }}>
      <CarCard />
      <List component="nav" aria-label="Principal" dense disablePadding>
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
            <ListItemText primary={label} slotProps={{ primary: { sx: { fontSize: 14, fontWeight: 'inherit' } } }} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ mt: 'auto', pt: 2 }}>
        <LogoutButton />
      </Box>
    </Box>
  )
}
