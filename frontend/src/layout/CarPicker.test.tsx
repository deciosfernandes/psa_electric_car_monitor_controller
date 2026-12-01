import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiGet } from '../api'
import { selectVin } from '../lib/car'
import { Sidebar } from './Sidebar'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const cars = [
  { vin: 'VIN1', name: 'Peugeot e-208', soc: 62, plugged: true, charging: false, default: true },
  { vin: 'VIN2', name: 'Peugeot e-2008', soc: 40, plugged: false, charging: false, default: false },
]
const status = (vin: string, name: string) => ({
  car: { vin, at: new Date().toISOString(), soc: 62, range_km: 100, plugged: true, charging: false },
  car_name: name, mqtt_connected: true, updated_at: new Date().toISOString(),
})

function setup() {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const vin = (init?.headers as Record<string, string> | undefined)?.['X-PSACC-VIN']
    const body = url === '/api/cars' ? cars : url === '/api/status' ? (vin === 'VIN2' ? status('VIN2', 'Peugeot e-2008') : status('VIN1', 'Peugeot e-208')) : {}
    return new Response(JSON.stringify(body), { status: 200 })
  })
  vi.stubGlobal('fetch', f)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return f
}

describe('car selection', () => {
  it('sends the selected car on every API call', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', f)
    selectVin('VIN9')
    await apiGet('/api/status')
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ 'X-PSACC-VIN': 'VIN9' })
  })

  it('switches car from the sidebar card', async () => {
    selectVin('VIN1')
    const f = setup()
    fireEvent.click(await screen.findByRole('button', { name: /Mudar de carro/ }))
    fireEvent.click(await screen.findByText('Peugeot e-2008'))
    await waitFor(() => expect(f.mock.calls.some((c) => (c[1]?.headers as Record<string, string> | undefined)?.['X-PSACC-VIN'] === 'VIN2')).toBe(true))
    expect(await screen.findByRole('button', { name: /Carro: Peugeot e-2008/ })).toBeTruthy()
  })
})
