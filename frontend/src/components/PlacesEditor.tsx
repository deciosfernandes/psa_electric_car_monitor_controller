import Add from '@mui/icons-material/Add'
import EditOutlined from '@mui/icons-material/EditOutlined'
import MyLocation from '@mui/icons-material/MyLocation'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import Slider from '@mui/material/Slider'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState, type FormEvent } from 'react'
import { apiGet, apiSend, type Place } from '../api'
import { useStatus } from '../useStatus'
import { MiniMap } from './MiniMap'
import { ageText } from '../format'
import { ConfirmButton, Hint, Section } from './ui'

const KIND_TEXT = { home: 'Casa', work: 'Trabalho', other: 'Outro' } as const
const KIND_COLOR = { home: 'primary', work: 'secondary', other: 'default' } as const
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Erro inesperado')

// Map starts over Casa (else Trabalho, else Ponta Delgada) until a point is chosen.
const blank = (places: Place[] = []): Place => {
  const at = places.find((p) => p.kind === 'home') ?? places.find((p) => p.kind === 'work')
  return { id: null, name: '', kind: 'other', lat: at?.lat ?? 37.74, lon: at?.lon ?? -25.67, radius_m: 150, price_eur_kwh: null }
}

export function PlacesEditor() {
  const qc = useQueryClient()
  const places = useQuery({ queryKey: ['places'], queryFn: () => apiGet<Place[]>('/api/places') })
  const age = ageText(useStatus().data?.position_age_min ?? null)
  const [draft, setDraft] = useState<Place | null>(null)
  const done = () => {
    resetErrors()
    setDraft(null)
    void qc.invalidateQueries({ queryKey: ['places'] })
    void qc.invalidateQueries({ queryKey: ['status'] })
  }
  const save = useMutation({
    mutationFn: (p: Place) => (p.id === null ? apiSend('POST', '/api/places', p) : apiSend('PUT', `/api/places/${p.id}`, p)),
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: (id: number) => apiSend('DELETE', `/api/places/${id}`), onSuccess: done })
  const fromCar = useMutation({
    mutationFn: (p: Place) => apiSend<Place>('POST', '/api/places/from-car', { name: p.name, kind: p.kind }),
    onSuccess: done,
  })
  const resetErrors = () => [save, remove, fromCar].forEach((m) => m.reset())
  const open = (p: Place | null) => {
    resetErrors()
    setDraft(p)
  }
  const error = [save, remove, fromCar].find((m) => m.isError)?.error
  const set = (patch: Partial<Place>) => setDraft((d) => (d ? { ...d, ...patch } : d))
  const busy = save.isPending || fromCar.isPending
  const list = places.data ?? []

  return (
    <Section
      title="Locais"
      action={
        !draft && (
          <Button variant="outlined" size="small" startIcon={<Add />} onClick={() => open(blank(places.data))}>
            Adicionar local
          </Button>
        )
      }
    >
      <Hint sx={{ mb: 1.5 }}>A automação tarifária aplica-se em Casa; o preço por kWh só se define para locais do tipo Outro.</Hint>
      {places.isError && <Hint sx={{ color: 'error.main' }}>Não foi possível obter os locais.</Hint>}
      {list.length > 0 && (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'divider', borderRadius: 2.5 }}>
          {list.map((p, i) => (
            <Fragment key={p.id}>
              {i > 0 && <Divider component="li" aria-hidden="true" />}
              <Box
                component="li"
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 1,
                  px: 1.5,
                  py: 1,
                  bgcolor: draft?.id === p.id ? 'action.selected' : undefined,
                }}
              >
                <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</Typography>
                    <Chip size="small" variant="outlined" color={KIND_COLOR[p.kind]} label={KIND_TEXT[p.kind]} />
                  </Stack>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    Raio {p.radius_m} m{p.price_eur_kwh != null && ` · ${p.price_eur_kwh} €/kWh`}
                  </Typography>
                </Box>
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                  <Button size="small" startIcon={<EditOutlined />} onClick={() => open(p)}>
                    Editar
                  </Button>
                  <ConfirmButton
                    size="small"
                    color="error"
                    question={`Remover ${p.name}?`}
                    disabled={remove.isPending}
                    onConfirm={() => p.id !== null && remove.mutate(p.id)}
                  >
                    Remover
                  </ConfirmButton>
                </Stack>
              </Box>
            </Fragment>
          ))}
        </Box>
      )}
      {places.data?.length === 0 && !draft && <Hint>Sem locais definidos.</Hint>}

      {draft && (
        <Box
          component="form"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            if (draft.name.trim() !== '' && !busy) save.mutate(draft)
          }}
          sx={{ mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' }}
        >
          <Typography variant="h3" sx={{ mb: 2 }}>
            {draft.id === null ? 'Novo local' : `Editar ${draft.name || 'local'}`}
          </Typography>
          <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', md: 'minmax(260px, 1fr) 1.4fr' }, alignItems: 'start' }}>
            <Stack spacing={2} sx={{ minWidth: 0 }}>
              <TextField label="Nome" slotProps={{ htmlInput: { maxLength: 60 } }} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
              <TextField
                select
                label="Tipo"
                slotProps={{ select: { native: true } }}
                value={draft.kind}
                onChange={(e) => {
                  const kind = e.target.value as Place['kind']
                  set({ kind, price_eur_kwh: kind === 'other' ? draft.price_eur_kwh : null })
                }}
              >
                {Object.entries(KIND_TEXT).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t}
                  </option>
                ))}
              </TextField>
              <Box sx={{ px: 0.5 }}>
                <Typography id="place-radius-label" variant="body2" sx={{ fontWeight: 600 }}>
                  Raio: {draft.radius_m} m
                </Typography>
                <Slider
                  aria-labelledby="place-radius-label"
                  min={25}
                  max={2000}
                  step={25}
                  value={draft.radius_m}
                  valueLabelDisplay="auto"
                  valueLabelFormat={(v) => `${v} m`}
                  onChange={(_, v) => set({ radius_m: v as number })}
                />
              </Box>
              {draft.kind === 'other' && (
                <TextField
                  label="Preço (€/kWh)"
                  type="number"
                  slotProps={{ htmlInput: { min: 0, step: 0.01 } }}
                  value={draft.price_eur_kwh ?? ''}
                  onChange={(e) => set({ price_eur_kwh: e.target.value === '' ? null : Number(e.target.value) })}
                />
              )}
            </Stack>
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ width: '100%', borderRadius: 2.5, overflow: 'hidden' }}>
                <MiniMap markers={[{ lat: draft.lat, lon: draft.lon }]} radiusM={draft.radius_m} onPick={(lat, lon) => set({ lat, lon })} />
              </Box>
              <Hint sx={{ mt: 1, fontSize: 12 }}>
                Clique no mapa para definir o ponto ({draft.lat.toFixed(5)}, {draft.lon.toFixed(5)}).
              </Hint>
            </Box>
          </Box>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} useFlexGap sx={{ mt: 2.5, flexWrap: 'wrap' }}>
            <Button variant="contained" type="submit" disabled={draft.name.trim() === '' || fromCar.isPending} loading={save.isPending}>
              Guardar
            </Button>
            {draft.id === null && (
              <Button
                variant="outlined"
                startIcon={<MyLocation />}
                disabled={draft.name.trim() === '' || save.isPending}
                loading={fromCar.isPending}
                onClick={() => fromCar.mutate(draft)}
                sx={{ whiteSpace: 'normal' }}
              >
                Usar posição atual do carro{age && ` (${age})`}
              </Button>
            )}
            <Button onClick={() => open(null)}>Cancelar</Button>
          </Stack>
        </Box>
      )}
      {error != null && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {errorText(error)}
        </Alert>
      )}
    </Section>
  )
}
