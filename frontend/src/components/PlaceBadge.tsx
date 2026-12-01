import Chip from '@mui/material/Chip'
import type { Where } from '../api'

const KIND_TEXT: Record<Where, string> = { home: 'Casa', work: 'Trabalho', other: 'Outro', unknown: 'Desconhecido', unset: 'Sem local' }
const KIND_COLOR: Record<Where, 'primary' | 'success' | 'default'> = { home: 'primary', work: 'success', other: 'default', unknown: 'default', unset: 'default' }

/** Place chip; an "other" place shows its own name, else rounded coordinates when given.
 *  `onName` makes an unnamed "other" coordinate clickable, to turn it into a place. */
export function PlaceBadge({ kind, name, lat, lon, onName }: { kind: Where; name: string | null; lat?: number | null; lon?: number | null; onName?: () => void }) {
  const coords = (kind === 'other' || kind === 'unknown') && !name && lat != null && lon != null
  const text = kind === 'other' && name ? name : coords ? `${lat.toFixed(3)}, ${lon.toFixed(3)}` : KIND_TEXT[kind]
  if (onName && coords && kind === 'other') {
    return (
      <Chip
        size="small"
        variant="outlined"
        label={text}
        title="Dar nome a este local"
        onClick={(e) => {
          e.stopPropagation()
          onName()
        }}
        sx={{ borderStyle: 'dashed', textDecoration: 'underline dotted' }}
      />
    )
  }
  return <Chip size="small" variant={kind === 'home' || kind === 'work' ? 'filled' : 'outlined'} color={KIND_COLOR[kind]} label={text} />
}
