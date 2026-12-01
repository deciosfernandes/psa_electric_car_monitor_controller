import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Link from '@mui/material/Link'
import Stack from '@mui/material/Stack'
import Step from '@mui/material/Step'
import StepLabel from '@mui/material/StepLabel'
import Stepper from '@mui/material/Stepper'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { apiGet, apiSend } from '../api'
import { useT, type MessageKey, type TFunction } from '../i18n'

interface SetupState {
  psa_connected: boolean
  otp_ready: boolean
  vin: string | null
}
interface LoginResult {
  ok: boolean
  manual_url: string | null
  error: string | null
}

// value = Android package name (backend BRAND key), label = app name
const APPS = [
  { value: 'com.psa.mym.mypeugeot', label: 'MyPeugeot' },
  { value: 'com.psa.mym.mycitroen', label: 'MyCitroen' },
  { value: 'com.psa.mym.myds', label: 'MyDS' },
  { value: 'com.psa.mym.myopel', label: 'MyOpel' },
  { value: 'com.psa.mym.myvauxhall', label: 'MyVauxhall' },
]
const errorText = (e: unknown, t: TFunction) => (e instanceof Error ? e.message : t('common.unexpectedError'))

function Err({ message }: { message: string | null }) {
  return message ? (
    <Alert severity="error" sx={{ mt: 1.5 }}>
      {message}
    </Alert>
  ) : null
}

/** One wizard step: fields in one column on phones, two from md up; actions below. */
function StepForm({ onSubmit, cols = 2, actions, children }: { onSubmit: () => void; cols?: 1 | 2; actions: ReactNode; children: ReactNode }) {
  return (
    <Box
      component="form"
      autoComplete="off"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: cols === 2 ? '1fr 1fr' : '1fr' }, maxWidth: cols === 2 ? 720 : 480 }}>{children}</Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 2.5 }}>
        {actions}
      </Stack>
    </Box>
  )
}

const STEPS: MessageKey[] = ['setup.step.credentials', 'setup.step.manual', 'setup.step.sms']

/** PSA account setup: credentials -> (manual code) -> SMS + PIN -> done. Secrets live only in local state. */
export function SetupWizard() {
  const t = useT()
  const qc = useQueryClient()
  const state = useQuery({ queryKey: ['setup-state'], queryFn: () => apiGet<SetupState>('/api/setup/state') })
  const [chosen, setStep] = useState<1 | 2 | 3 | null>(null)
  const [reconfigure, setReconfigure] = useState(false)
  const [manualUrl, setManualUrl] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [form, setForm] = useState({ app_name: APPS[0].value, email: '', password: '', country: 'PT' })
  const [code, setCode] = useState('')
  const [sms, setSms] = useState('')
  const [pin, setPin] = useState('')
  const [smsSent, setSmsSent] = useState(false)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['setup-state'] })
    void qc.invalidateQueries({ queryKey: ['status'] })
  }

  const login = useMutation({
    mutationFn: () => apiSend<LoginResult>('POST', '/api/setup/login', form),
    onSuccess: (r) => {
      if (!r.ok && !r.manual_url) return // plain failure: stay on step 1 and show the error
      setForm((f) => ({ ...f, password: '' })) // never keep the PSA password around
      setManualUrl(r.manual_url)
      setNote(r.ok ? null : r.error)
      setStep(r.ok ? 3 : 2)
      refresh()
    },
  })
  const sendCode = useMutation({
    mutationFn: () => apiSend('POST', '/api/setup/code', { code: code.trim() }),
    onSuccess: () => {
      setCode('')
      setStep(3)
      refresh()
    },
  })
  const sendSms = useMutation({ mutationFn: () => apiSend('POST', '/api/setup/sms'), onSuccess: () => setSmsSent(true) })
  const otp = useMutation({
    mutationFn: () => apiSend('POST', '/api/setup/otp', { sms_code: sms.trim(), pin }),
    onSuccess: () => {
      setSms('')
      setPin('')
      setSmsSent(false)
      setReconfigure(false)
      setStep(1)
      refresh()
    },
  })

  const done = state.data?.psa_connected && state.data.otp_ready && !reconfigure
  // Already logged in but OTP missing (e.g. after a reload): resume at the SMS/PIN step
  const step = chosen ?? (state.data?.psa_connected && !state.data.otp_ready ? 3 : 1)
  const loginFailed = login.data && !login.data.ok && !login.data.manual_url ? (login.data.error ?? t('setup.loginFailed')) : null
  const safeUrl = manualUrl?.startsWith('https://') ? manualUrl : null
  const formOk = form.email.trim() !== '' && form.password !== ''

  if (state.isError) return <Alert severity="error">{t('setup.stateError')}</Alert>
  if (!state.data) return null

  if (done) {
    return (
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { xs: 'flex-start', sm: 'center' } }}>
        <Chip color="success" icon={<CheckCircleOutlined />} label={t('setup.connected')} />
        <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          VIN:{' '}
          <Box component="span" sx={{ fontWeight: 600, fontFamily: 'monospace' }}>
            {state.data.vin ?? '—'}
          </Box>
        </Typography>
        <Button
          variant="outlined"
          onClick={() => {
            setReconfigure(true)
            setStep(1)
          }}
        >
          {t('setup.reconnect')}
        </Button>
      </Stack>
    )
  }

  return (
    <Box>
      <Stepper activeStep={step - 1} alternativeLabel sx={{ mb: 3, maxWidth: 560 }}>
        {STEPS.map((key, i) => (
          <Step key={key} completed={step > i + 1 && !(i === 1 && !safeUrl)}>
            <StepLabel optional={i === 1 ? <Typography variant="caption">{t('setup.ifNeeded')}</Typography> : undefined}>{t(key)}</StepLabel>
          </Step>
        ))}
      </Stepper>

      {step === 1 && (
        <StepForm
          onSubmit={() => formOk && !login.isPending && login.mutate()}
          actions={
            <>
              <Button variant="contained" type="submit" disabled={!formOk} loading={login.isPending}>
                {t('setup.signIn')}
              </Button>
              {reconfigure && <Button onClick={() => setReconfigure(false)}>{t('common.cancel')}</Button>}
            </>
          }
        >
          <TextField select label={t('setup.app')} slotProps={{ select: { native: true } }} value={form.app_name} onChange={(e) => setForm({ ...form, app_name: e.target.value })}>
            {APPS.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </TextField>
          <TextField
            label={t('setup.country')}
            autoComplete="off"
            slotProps={{ htmlInput: { maxLength: 2 } }}
            helperText={t('setup.countryHelp')}
            value={form.country}
            onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })}
          />
          <TextField label={t('setup.email')} type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <TextField label={t('setup.password')} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </StepForm>
      )}
      {step === 1 && <Err message={login.isError ? errorText(login.error, t) : loginFailed} />}

      {step === 2 && (
        <StepForm
          cols={1}
          onSubmit={() => code.trim() !== '' && !sendCode.isPending && sendCode.mutate()}
          actions={
            <>
              <Button variant="contained" type="submit" disabled={code.trim() === ''} loading={sendCode.isPending}>
                {t('setup.confirmCode')}
              </Button>
              <Button onClick={() => setStep(1)}>{t('setup.back')}</Button>
            </>
          }
        >
          <Typography variant="body2">
            {t('setup.manual.before', { note: note ? ` (${note})` : '' })}{' '}
            {safeUrl && (
              <Link href={safeUrl} target="_blank" rel="noopener noreferrer" sx={{ fontWeight: 600 }}>
                {t('setup.manual.link')}
              </Link>
            )}{' '}
            {t('setup.manual.after')}
          </Typography>
          <TextField label={t('setup.code')} autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
        </StepForm>
      )}
      {step === 2 && <Err message={sendCode.isError ? errorText(sendCode.error, t) : null} />}

      {step === 3 && (
        <>
          <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 2.5 }}>
            <Button variant="outlined" loading={sendSms.isPending} onClick={() => sendSms.mutate()}>
              {smsSent ? t('setup.resendSms') : t('setup.sendSms')}
            </Button>
            {smsSent && <Chip size="small" color="success" variant="outlined" label={t('setup.smsRequested')} />}
          </Stack>
          <Err message={sendSms.isError ? errorText(sendSms.error, t) : null} />
          <StepForm
            onSubmit={() => sms.trim() !== '' && pin !== '' && !otp.isPending && otp.mutate()}
            actions={
              <>
                <Button variant="contained" type="submit" disabled={sms.trim() === '' || pin === ''} loading={otp.isPending}>
                  {t('setup.activate')}
                </Button>
                <Button onClick={() => setStep(safeUrl ? 2 : 1)}>{t('setup.back')}</Button>
              </>
            }
          >
            <TextField label={t('setup.smsCode')} autoComplete="off" slotProps={{ htmlInput: { inputMode: 'numeric' } }} value={sms} onChange={(e) => setSms(e.target.value)} />
            <TextField label={t('setup.pin')} type="password" autoComplete="off" slotProps={{ htmlInput: { inputMode: 'numeric' } }} value={pin} onChange={(e) => setPin(e.target.value)} />
          </StepForm>
          <Err message={otp.isError ? errorText(otp.error, t) : null} />
        </>
      )}
    </Box>
  )
}
