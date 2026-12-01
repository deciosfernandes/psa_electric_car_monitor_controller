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

const settings = { discord_webhook_set: false, discord_info: false, refresh_min: 5, battery_capacity_kwh: 46 }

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
