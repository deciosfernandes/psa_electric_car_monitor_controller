import Visibility from '@mui/icons-material/Visibility'
import VisibilityOff from '@mui/icons-material/VisibilityOff'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { apiGet, apiSend, type AuthState } from '../api'
import { Brand } from '../layout/Sidebar'

export default function Login() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const auth = useQuery({ queryKey: ['auth'], queryFn: () => apiGet<AuthState>('/api/auth/state') })
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (auth.isPending) return null
  if (auth.data?.logged_in) return <Navigate to="/" replace />
  const first = auth.data ? !auth.data.configured : false
  const tooShort = first && password !== '' && password.length < 8

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!password || tooShort) return
    setBusy(true)
    setError(null)
    try {
      await apiSend('POST', first ? '/api/auth/setup' : '/api/auth/login', { password })
      if (first) await apiSend('POST', '/api/auth/login', { password })
      await queryClient.invalidateQueries({ queryKey: ['auth'] })
      void queryClient.invalidateQueries({ queryKey: ['status'] })
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível iniciar sessão')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', px: 2, py: 4, bgcolor: 'background.default' }}>
      <Card sx={{ width: '100%', maxWidth: 400 }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 }, '&:last-child': { pb: { xs: 3, sm: 4 } } }}>
          <Box component="form" noValidate onSubmit={submit} aria-labelledby="login-title">
            <Box sx={{ mb: 3 }}>
              <Brand />
            </Box>
            <Typography id="login-title" variant="h1" component="h1">
              {first ? 'Defina uma palavra-passe' : 'Entrar'}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5, mb: 3 }}>
              {first ? 'Será pedida sempre que abrir a aplicação. Mínimo de 8 caracteres.' : 'Introduza a palavra-passe da aplicação.'}
            </Typography>
            <TextField
              id="password"
              label="Palavra-passe"
              type={show ? 'text' : 'password'}
              fullWidth
              size="medium"
              autoComplete={first ? 'new-password' : 'current-password'}
              autoFocus
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setError(null)
              }}
              error={error != null || tooShort}
              helperText={tooShort ? `${password.length} de 8 caracteres` : undefined}
              slotProps={{
                htmlInput: {
                  maxLength: 1024,
                  'aria-describedby': error ? 'login-error' : undefined,
                },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        edge="end"
                        aria-label={show ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                        aria-pressed={show}
                        onClick={() => setShow((s) => !s)}
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        {show ? <VisibilityOff /> : <Visibility />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />
            {error && (
              <Alert id="login-error" severity="error" sx={{ mt: 2 }}>
                {error}
              </Alert>
            )}
            <Button type="submit" variant="contained" size="large" fullWidth loading={busy} disabled={!password || tooShort} sx={{ mt: 3 }}>
              {first ? 'Definir palavra-passe' : 'Entrar'}
            </Button>
          </Box>
        </CardContent>
      </Card>
    </Box>
  )
}
