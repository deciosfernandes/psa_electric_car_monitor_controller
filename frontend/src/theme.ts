import { createTheme } from '@mui/material/styles'

// Look inspired by the gluestack "analytics dashboard": near-black canvas, flat cards with a hairline border and large
// radius, bold figures, blue accent. Light scheme kept for users whose system is in light mode.
// The same colours are exposed as plain CSS variables in styles.css for recharts and leaflet.
// 'class' (not 'media') so the user can force light/dark from the sidebar; "system" still follows the OS.
export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#2563eb' },
        success: { main: '#16a34a' },
        warning: { main: '#d97706' },
        error: { main: '#dc2626' },
        background: { default: '#f4f6fa', paper: '#ffffff' },
        divider: '#e5e7eb',
        text: { primary: '#111827', secondary: '#6b7280' },
      },
    },
    dark: {
      palette: {
        primary: { main: '#3b82f6' },
        success: { main: '#22c55e' },
        warning: { main: '#fbbf24' },
        error: { main: '#f87171' },
        background: { default: '#000000', paper: '#0f1012' },
        divider: '#1f2126',
        text: { primary: '#f4f4f5', secondary: '#9ca3af' },
      },
    },
  },
  shape: { borderRadius: 6 }, // sx borderRadius N = N x 6 px
  typography: {
    fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
    fontSize: 14,
    h1: { fontSize: '1.5rem', fontWeight: 700, letterSpacing: '-0.01em' },
    h2: { fontSize: '1.125rem', fontWeight: 700 },
    h3: { fontSize: '1rem', fontWeight: 700 },
    overline: { fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.06em', lineHeight: 1.6 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: { backgroundImage: 'none' } },
    },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderRadius: 16 } },
    },
    MuiCardContent: {
      styleOverrides: { root: { padding: 18, '&:last-child': { paddingBottom: 18 } } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 10, whiteSpace: 'nowrap' } },
    },
    MuiToggleButton: {
      styleOverrides: { root: { textTransform: 'none', fontWeight: 600, paddingInline: 14 } },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 44 } },
    },
    MuiTableCell: {
      styleOverrides: { root: { borderColor: 'var(--mui-palette-divider)' }, head: { fontWeight: 600, color: 'var(--mui-palette-text-secondary)' } },
    },
    MuiChip: {
      styleOverrides: { root: { fontWeight: 600 } },
    },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiToggleButtonGroup: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiSelect: { defaultProps: { size: 'small' } },
    // neutral track: MUI tints it with the bar colour, so an empty green bar looked full
    MuiLinearProgress: { styleOverrides: { root: { backgroundColor: 'var(--mui-palette-divider)' } } },
  },
})
