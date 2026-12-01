import Chip from '@mui/material/Chip'
import type { Where } from '../api'
import { useT, type MessageKey } from '../i18n'

const KIND_TEXT: Record<Where, MessageKey> = { home: 'place.home', work: 'place.work', other: 'place.other', unknown: 'place.unknown', unset: 'badge.unset' }
const KIND_COLOR: Record<Where, 'primary' | 'success' | 'default'> = { home: 'primary', work: 'success', other: 'default', unknown: 'default', unset: 'default' }

/** Place chip; an "other" place shows its own name, else rounded coordinates when given.
 *  `onName` makes an unnamed "other" coordinate clickable, to turn it into a place. */
export function PlaceBadge({ kind, name, lat, lon, onName }: { kind: Where; name: string | null; lat?: number | null; lon?: number | null; onName?: () => void }) {
  const t = useT()
  const coords = (kind === 'other' || kind === 'unknown') && !name && lat != null && lon != null
  const text = kind === 'other' && name ? name : coords ? `${lat.toFixed(3)}, ${lon.toFixed(3)}` : t(KIND_TEXT[kind])
  if (onName && coords && kind === 'other') {
    return (
      <Chip
        size="small"
        variant="outlined"
        label={text}
        title={t('badge.nameThis')}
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
