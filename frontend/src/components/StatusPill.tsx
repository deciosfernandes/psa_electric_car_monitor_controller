import Chip from '@mui/material/Chip'
import type { PillState, Tone } from '../lib/pill'

const COLOR: Record<Tone, 'success' | 'primary' | 'default' | 'error'> = { ok: 'success', info: 'primary', neutral: 'default', error: 'error' }

export function StatusPill({ state }: { state: PillState }) {
  return <Chip role="status" size="small" variant="outlined" color={COLOR[state.tone]} label={`● ${state.label}`} />
}
