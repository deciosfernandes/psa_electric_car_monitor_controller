import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import AcUnitIcon from '@mui/icons-material/AcUnit'
import BoltIcon from '@mui/icons-material/Bolt'
import CampaignIcon from '@mui/icons-material/Campaign'
import HighlightIcon from '@mui/icons-material/Highlight'
import LockIcon from '@mui/icons-material/Lock'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import type { ReactNode } from 'react'
import type { CarSnapshot } from '../api'
import { useT } from '../i18n'
import { ConfirmButton } from './ui'

interface Props {
  car: CarSnapshot | null
  run: (key: string, path: string, body?: unknown) => Promise<void>
  pending: string | null
}

// Buttons share the row on phones (two per line) and keep their natural width from sm up.
const ITEM = { flex: { xs: '1 1 140px', sm: '0 0 auto' } }

/** Quick actions row; Trancar/Destrancar and Buzina ask for an inline confirmation first. */
export function QuickActions({ car, run, pending }: Props) {
  const t = useT()
  const off = !car || pending !== null

  function action(key: string, label: string, icon: ReactNode, path: string, body?: unknown, opts?: { primary?: boolean; confirm?: string }): ReactNode {
    const common = {
      variant: opts?.primary ? ('contained' as const) : ('outlined' as const),
      disabled: off,
      loading: pending === key,
      loadingPosition: 'start' as const,
      startIcon: icon,
      sx: ITEM,
    }
    if (opts?.confirm) {
      return (
        <ConfirmButton key={key} {...common} question={opts.confirm} onConfirm={() => void run(key, path, body)}>
          {label}
        </ConfirmButton>
      )
    }
    return (
      <Button key={key} {...common} onClick={() => void run(key, path, body)}>
        {label}
      </Button>
    )
  }

  const locked = car?.locked ?? false
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
      {action('charge', t('quick.chargeNow'), <BoltIcon />, '/api/control/charge-now', undefined, { primary: true })}
      {action('precond', car?.precond_on ? t('quick.precondStop') : t('quick.precond'), <AcUnitIcon />, '/api/control/precondition', { on: !car?.precond_on })}
      {action('lock', locked ? t('quick.unlock') : t('quick.lock'), locked ? <LockOpenIcon /> : <LockIcon />, '/api/control/lock', { locked: !locked }, {
        confirm: locked ? t('quick.unlockConfirm') : t('quick.lockConfirm'),
      })}
      {action('lights', t('quick.lights'), <HighlightIcon />, '/api/control/lights')}
      {action('horn', t('quick.horn'), <CampaignIcon />, '/api/control/horn', undefined, { confirm: t('quick.hornConfirm') })}
    </Box>
  )
}
