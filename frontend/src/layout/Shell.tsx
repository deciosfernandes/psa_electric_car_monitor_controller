import MenuIcon from '@mui/icons-material/Menu'
import Alert from '@mui/material/Alert'
import AppBar from '@mui/material/AppBar'
import Box from '@mui/material/Box'
import CircularProgress from '@mui/material/CircularProgress'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import Link from '@mui/material/Link'
import Toolbar from '@mui/material/Toolbar'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import { Suspense, useState } from 'react'
import { Navigate, Outlet, Link as RouterLink, useLocation } from 'react-router'
import { apiGet, type AuthState } from '../api'
import { fmtPct } from '../format'
import { useT } from '../i18n'
import { useStatus } from '../useStatus'
import { Sidebar } from './Sidebar'

const DRAWER = 256

function NoCarNotice() {
  const { data } = useStatus()
  const location = useLocation()
  const t = useT()
  if (!data || data.psa_connected || data.car || location.pathname === '/definicoes') return null
  return (
    <Alert severity="info" sx={{ mb: 2 }}>
      {t('shell.noAccount')}{' '}
      <Link component={RouterLink} to="/definicoes" sx={{ fontWeight: 600 }}>
        {t('shell.configureInSettings')}
      </Link>
    </Alert>
  )
}

function FakeBanner() {
  const { data } = useQuery({ queryKey: ['health'], queryFn: () => apiGet<{ fake: boolean }>('/api/health') })
  const t = useT()
  if (!data?.fake) return null
  return (
    <Alert severity="warning" sx={{ mb: 2, fontWeight: 600 }}>
      {t('shell.demoMode')}
    </Alert>
  )
}

/** Phones: the car card lives in the drawer, so the top bar shows name and battery at a glance. */
function TopBarCar() {
  const { data } = useStatus()
  useT() // re-render on locale change (fmtPct)
  const soc = data?.car?.soc
  return (
    <Typography variant="body2" noWrap sx={{ minWidth: 0, color: 'text.secondary' }}>
      {data?.car_name ?? ''}
      {soc != null && (
        <Box component="b" sx={{ color: 'text.primary', ml: 1 }}>
          {fmtPct(Math.round(soc))}
        </Box>
      )}
    </Typography>
  )
}

export function Shell() {
  const auth = useQuery({ queryKey: ['auth'], queryFn: () => apiGet<AuthState>('/api/auth/state') })
  const [open, setOpen] = useState(false)
  const t = useT()
  if (auth.isPending) return null
  if (auth.isError || !auth.data.logged_in) return <Navigate to="/login" replace />
  const paper = { width: DRAWER, boxSizing: 'border-box', bgcolor: 'background.default', borderRight: 1, borderColor: 'divider' } as const
  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      {/* Phones/tablets: top bar with a menu button that opens the navigation as a drawer. */}
      <AppBar position="fixed" color="inherit" elevation={0} sx={{ display: { md: 'none' }, bgcolor: 'background.default', borderBottom: 1, borderColor: 'divider' }}>
        <Toolbar sx={{ gap: 1 }}>
          <IconButton edge="start" aria-label={t('shell.openMenu')} onClick={() => setOpen(true)}>
            <MenuIcon />
          </IconButton>
          <TopBarCar />
        </Toolbar>
      </AppBar>
      <Box component="nav" sx={{ width: { md: DRAWER }, flexShrink: { md: 0 } }}>
        <Drawer variant="temporary" open={open} onClose={() => setOpen(false)} sx={{ display: { xs: 'block', md: 'none' } }} slotProps={{ paper: { sx: paper } }}>
          <Sidebar onNavigate={() => setOpen(false)} />
        </Drawer>
        <Drawer variant="permanent" open sx={{ display: { xs: 'none', md: 'block' } }} slotProps={{ paper: { sx: paper } }}>
          <Sidebar />
        </Drawer>
      </Box>
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, md: 3 } }}>
        <Toolbar sx={{ display: { md: 'none' } }} />
        <FakeBanner />
        <NoCarNotice />
        <Suspense fallback={<CircularProgress size={24} sx={{ m: 4 }} aria-label={t('common.loading')} />}>
          <Outlet />
        </Suspense>
      </Box>
    </Box>
  )
}
