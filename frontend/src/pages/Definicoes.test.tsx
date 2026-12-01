import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Definicoes from './Definicoes'

vi.mock('../components/PlacesEditor', () => ({ PlacesEditor: () => <div>editor de locais</div> }))
vi.mock('../components/SetupWizard', () => ({ SetupWizard: () => <div>assistente PSA</div> }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const notification_types = [
  { key: 'psa_auth', group: 'Falhas', label: 'Sessão PSA perdida', description: 'A sessão expirou.' },
  { key: 'charge_started', group: 'Carga', label: 'Carga iniciada', description: 'Início de uma carga.' },
  { key: 'cable_plugged', group: 'Cabo e limite', label: 'Cabo ligado', description: 'O cabo foi ligado.' },
]
const settings = {
  discord_webhook_set: true,
  notifications: { psa_auth: true, charge_started: true, cable_plugged: false },
  notification_types,
  refresh_min: 5,
  battery_capacity_kwh: 46,
}

function setup(url: string) {
  const f = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.method === 'PUT' ? { ...settings, battery_capacity_kwh: 48 } : path === '/api/settings' ? settings : {}
    return new Response(JSON.stringify(body), { status: 200 })
  })
  vi.stubGlobal('fetch', f)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <Definicoes />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return f
}

describe('Definicoes tabs', () => {
  it('opens on Conta PSA without ?tab', async () => {
    setup('/definicoes')
    expect(await screen.findByText('assistente PSA')).toBeTruthy()
    expect(screen.getByRole('tab', { name: /Conta PSA/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('switches tab on click', async () => {
    setup('/definicoes')
    fireEvent.click(screen.getByRole('tab', { name: /Locais/ }))
    expect(await screen.findByText('editor de locais')).toBeTruthy()
    expect(screen.queryByText('assistente PSA')).toBeNull()
  })

  it('honours ?tab=seguranca', async () => {
    setup('/definicoes?tab=seguranca')
    expect(await screen.findByRole('button', { name: 'Alterar palavra-passe' })).toBeTruthy()
  })
})

describe('Definicoes capacity', () => {
  it('sends battery_capacity_kwh with PUT /api/settings', async () => {
    const f = setup('/definicoes?tab=carro')
    const input = await screen.findByLabelText(/Capacidade útil da bateria/)
    fireEvent.change(input, { target: { value: '48' } })
    fireEvent.click(within(input.closest('form')!).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(f.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(true))
    const put = f.mock.calls.find(([, i]) => i?.method === 'PUT')!
    expect(JSON.parse(put[1]?.body as string).battery_capacity_kwh).toBe(48)
  })
})

describe('Definicoes language & region', () => {
  it('saves the locale with PUT /api/settings', async () => {
    const f = setup('/definicoes?tab=idioma')
    expect(screen.getByRole('tab', { name: /Idioma e região/ }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(await screen.findByRole('radio', { name: 'English' }))
    fireEvent.click(screen.getByRole('radio', { name: /^AAAA-MM-DD — \d{4}-\d{2}-\d{2}$/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Imperial/ }))
    fireEvent.click(screen.getByRole('radio', { name: '£ GBP' }))
    expect(screen.getByText(/os valores não são convertidos/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(f.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(true))
    const put = f.mock.calls.find(([, i]) => i?.method === 'PUT')!
    expect(put[0]).toBe('/api/settings')
    expect(JSON.parse(put[1]?.body as string)).toEqual({ locale: { language: 'en', date_format: 'ymd', units: 'imperial', currency: 'GBP' } })
    expect(await screen.findByText('Guardado')).toBeTruthy()
  })
})

describe('Definicoes notifications', () => {
  it('lists every type by group and drops the old info switch', async () => {
    setup('/definicoes?tab=notificacoes')
    expect(await screen.findByText('Tipos de notificação')).toBeTruthy()
    for (const g of ['Falhas', 'Carga', 'Cabo e limite']) expect(screen.getByText(g)).toBeTruthy()
    expect((screen.getByRole('switch', { name: /Sessão PSA perdida/ }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('switch', { name: /Cabo ligado/ }) as HTMLInputElement).checked).toBe(false)
    expect(screen.queryByText(/início e fim de carga/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Enviar teste' })).toBeTruthy()
  })

  it('saves a toggle at once with only that type', async () => {
    const f = setup('/definicoes?tab=notificacoes')
    fireEvent.click(await screen.findByRole('switch', { name: /Cabo ligado/ }))
    await waitFor(() => expect(f.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(true))
    const put = f.mock.calls.find(([, i]) => i?.method === 'PUT')!
    expect(put[0]).toBe('/api/settings')
    expect(JSON.parse(put[1]?.body as string)).toEqual({ notifications: { cable_plugged: true } })
  })

  it('rolls the switch back and shows the error when saving fails', async () => {
    const f = vi.fn(async (_path: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Response(JSON.stringify({ detail: 'Tipo de notificação desconhecido: x' }), { status: 422 })
        : new Response(JSON.stringify(settings), { status: 200 }),
    )
    vi.stubGlobal('fetch', f)
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/definicoes?tab=notificacoes']}>
          <Definicoes />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const sw = (await screen.findByRole('switch', { name: /Carga iniciada/ })) as HTMLInputElement
    fireEvent.click(sw)
    expect(await screen.findByText(/Não foi possível guardar/)).toBeTruthy()
    await waitFor(() => expect((screen.getByRole('switch', { name: /Carga iniciada/ }) as HTMLInputElement).checked).toBe(true))
  })
})
