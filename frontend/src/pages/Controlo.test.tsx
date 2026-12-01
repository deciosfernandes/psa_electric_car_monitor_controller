import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Controlo from './Controlo'

const status = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))
vi.mock('../useStatus', () => ({ useStatus: () => ({ data: status.current }) }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const car = { at: new Date().toISOString(), soc: 64, range_km: 210, plugged: true, charging: false, locked: true, precond_on: false, charge_rate_kmh: null }

function setup(over: Record<string, unknown> = {}) {
  status.current = { car: { ...car, ...over }, override: null, updated_at: car.at }
  const f = vi.fn(async (url: string) => new Response(JSON.stringify(url.startsWith('/api/activity') ? [] : { ok: true, message: 'feito' }), { status: 200 }))
  vi.stubGlobal('fetch', f)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Controlo />
    </QueryClientProvider>,
  )
  return f
}

describe('Controlo', () => {
  it('shows each state with only the action that changes it', () => {
    setup()
    expect(screen.getByText('Ligado, em espera')).toBeTruthy()
    expect(screen.getByText('Trancado')).toBeTruthy()
    expect(screen.queryByText('Trancar')).toBeNull()
    expect(screen.getByText('Desligada')).toBeTruthy()
    expect(screen.queryByText('Desligar')).toBeNull()
  })

  it('offers both actions when the state is unknown', () => {
    setup({ locked: null })
    expect(screen.getByText('Trancar')).toBeTruthy()
    expect(screen.getByText('Destrancar')).toBeTruthy()
  })

  it('asks before unlocking', async () => {
    const f = setup()
    fireEvent.click(screen.getByText('Destrancar'))
    const sent = () => f.mock.calls.filter((c) => (c as unknown[])[0] === '/api/control/lock').length
    expect(sent()).toBe(0)
    fireEvent.click(screen.getByText('Sim'))
    await waitFor(() => expect(sent()).toBe(1))
    const [url, init] = f.mock.calls.find((c) => (c as unknown[])[0] !== '/api/activity?limit=100') as unknown as [string, RequestInit]
    expect(url).toBe('/api/control/lock')
    expect(JSON.parse(init.body as string)).toEqual({ locked: false })
  })
})
