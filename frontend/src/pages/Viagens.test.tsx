import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Viagens from './Viagens'

vi.mock('../components/MiniMap', () => ({
  MiniMap: ({ markers }: { markers: unknown[] }) => <div>marcadores {markers.length}</div>,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const trip = {
  id: 1, departed_at: '2026-11-12T08:30:00+00:00', arrived_at: '2026-11-12T08:50:00+00:00',
  from_kind: 'home', from_name: 'Casa', to_kind: 'other', to_name: 'Lagoa',
  from_lat: 37.7, from_lon: -25.6, to_lat: 37.8, to_lon: -25.5,
  km: 14.2, soc_start: 80, soc_end: 76, kwh: 2, kwh_100km: 14.3,
}

describe('Viagens', () => {
  it('shows a dash for unknown energy', async () => {
    const unknown = { ...trip, soc_start: null, soc_end: null, kwh: null, kwh_100km: null }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([unknown]), { status: 200 })))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Viagens />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('≈ 14,2 km')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3)
  })


  it('names an unnamed coordinate by creating a place there', async () => {
    const unnamed = { ...trip, to_name: null }
    const f = vi.fn(async (url: string, init?: RequestInit) =>
      new Response(JSON.stringify(init?.method === 'POST' ? {} : url.startsWith('/api/trips') ? [unnamed] : []), { status: 200 }))
    vi.stubGlobal('fetch', f)
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Viagens />
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByTitle('Dar nome a este local'))
    fireEvent.change(screen.getByLabelText('Nome do local'), { target: { value: 'Praia' } })
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(f.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(true))
    const post = f.mock.calls.find((c) => c[1]?.method === 'POST')!
    expect(post[0]).toBe('/api/places')
    expect(JSON.parse(post[1]!.body as string)).toMatchObject({ name: 'Praia', kind: 'other', lat: 37.8, lon: -25.5 })
  })

  it('pages 25 trips at a time', async () => {
    const many = Array.from({ length: 26 }, (_, i) => ({ ...trip, id: i + 1 }))
    const f = vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.startsWith('/api/trips') && url.includes('offset=0') ? many : []), { status: 200 }))
    vi.stubGlobal('fetch', f)
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Viagens />
      </QueryClientProvider>,
    )
    expect((await screen.findAllByText('Lagoa')).length).toBe(25)
    expect((screen.getByText('Anterior') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Seguinte'))
    expect(await screen.findByText('Página 2')).toBeTruthy()
    expect(f.mock.calls.map((c) => c[0])).toContain('/api/trips?limit=26&offset=25')
  })

  it('renders trips as approximate and shows both markers on selection', async () => {
    const places = [
      { id: 1, name: 'Casa', kind: 'home', lat: 38.6, lon: -28.0, radius_m: 150, price_eur_kwh: null },
      { id: 2, name: 'Ginásio', kind: 'other', lat: 38.7, lon: -28.1, radius_m: 150, price_eur_kwh: 0.2 },
    ]
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.startsWith('/api/places') ? places : [trip]), { status: 200 })))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Viagens />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Lagoa')).toBeTruthy()
    expect(screen.getByText('≈ 14,2 km')).toBeTruthy()
    expect(screen.getByText('4 %')).toBeTruthy()
    expect(screen.getByText('14,3')).toBeTruthy()
    expect(screen.getByText(/aproximadas/)).toBeTruthy()
    expect(await screen.findByText('marcadores 1')).toBeTruthy() // Casa only, not the "other" place
    fireEvent.click(screen.getByText('Lagoa').closest('tr')!)
    expect(screen.getByText('marcadores 2')).toBeTruthy()
  })
})
