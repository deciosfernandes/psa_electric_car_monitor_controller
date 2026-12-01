// Shared building blocks so every page looks the same. Components only (fast refresh).
import Box from '@mui/material/Box'
import Button, { type ButtonProps } from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useState, type ReactNode } from 'react'
import { useT } from '../i18n'

/** Page title row: title (+ subtitle) left, actions right; wraps on phones. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2.5, alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between' }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h1">{title}</Typography>
        {subtitle && (
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.25 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>{actions}</Box>}
    </Stack>
  )
}

/** Small uppercase caption used as card label. */
export function Label({ children }: { children: ReactNode }) {
  return (
    <Typography variant="overline" component="div" sx={{ color: 'text.secondary', display: 'block' }}>
      {children}
    </Typography>
  )
}

/** Card with an optional label row (label left, action right). */
export function Section({ title, action, children, sx }: { title?: ReactNode; action?: ReactNode; children: ReactNode; sx?: object }) {
  return (
    <Card sx={{ height: '100%', ...sx }}>
      <CardContent>
        {(title || action) && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
            {title ? <Label>{title}</Label> : <span />}
            {action}
          </Stack>
        )}
        {children}
      </CardContent>
    </Card>
  )
}

/** Key figure: label, big value with unit, optional note below. */
export function StatCard({ label, value, unit, note, children }: { label: string; value: ReactNode; unit?: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <Section title={label}>
      <Typography component="div" sx={{ fontSize: { xs: 22, sm: 28, md: 34 }, fontWeight: 700, lineHeight: 1.1, letterSpacing: '-0.02em', overflowWrap: 'anywhere' }}>
        {value}
        {unit && (
          <Typography component="span" sx={{ fontSize: 16, fontWeight: 600, ml: 0.75, color: 'text.secondary' }}>
            {unit}
          </Typography>
        )}
      </Typography>
      {note && (
        <Typography variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.75 }}>
          {note}
        </Typography>
      )}
      {children}
    </Section>
  )
}

/** Responsive grid of cards: 2 columns on phones (1 when cols < 3), 2 on tablets, `cols` from lg up. */
export function CardGrid({ cols = 4, children }: { cols?: number; children: ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gap: { xs: 1.25, sm: 1.75 }, mb: 1.75, gridTemplateColumns: { xs: cols >= 3 ? 'repeat(2, minmax(0, 1fr))' : '1fr', sm: `repeat(${Math.min(cols, 2)}, minmax(0, 1fr))`, lg: `repeat(${cols}, minmax(0, 1fr))` } }}>
      {children}
    </Box>
  )
}

/** Segmented control (like 7D / 30D / 90D). `value` null = none selected. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={value}
      aria-label={label}
      onChange={(_, v: T | null) => v && onChange(v)}
      sx={{ flexWrap: 'wrap' }}
    >
      {options.map((o) => (
        <ToggleButton key={o.value} value={o.value}>
          {o.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

/** Button that asks inline before acting (for unlock, horn, destructive actions). */
export function ConfirmButton({ question, onConfirm, children, ...props }: ButtonProps & { question: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  const t = useT()
  if (!asking) {
    return (
      <Button {...props} onClick={() => setAsking(true)}>
        {children}
      </Button>
    )
  }
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', bgcolor: 'warning.main', color: 'common.black', borderRadius: 2.5, px: 1.5, py: 0.5 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {question}
      </Typography>
      <Button
        size="small"
        variant="contained"
        color="inherit"
        sx={{ bgcolor: 'common.black', color: 'common.white' }}
        disabled={props.disabled}
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        {t('common.yes')}
      </Button>
      <Button size="small" color="inherit" onClick={() => setAsking(false)}>
        {t('common.no')}
      </Button>
    </Stack>
  )
}

/** Muted one-line text for empty states and hints. */
export function Hint({ children, sx }: { children: ReactNode; sx?: object }) {
  return (
    <Typography variant="body2" sx={{ color: 'text.secondary', ...sx }}>
      {children}
    </Typography>
  )
}
