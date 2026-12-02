import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyLocale, DEFAULT_LOCALE } from '../i18n/core'
import Viagens from './Viagens'

vi.mock('../components/MiniMap', () => ({
  MiniMap: ({ markers }: { markers: unknown[] }) => <div>marcadores {markers.length}</div>,
}))

afterEach(() => {
  cleanup()
  applyLocale(DEFAULT_LOCALE)
  vi.unstubAllGlobals()
})

const trip = {
  id: 1, departed_at: '2026-11-12T08:30:00+00:00', arrived_at: '2026-11-12T08:50:00+00:00',
  from_kind: 'home', from_name: 'Casa', to_kind: 'other', to_name: 'Lagoa',
  from_lat: 37.7, from_lon: -25.6, to_lat: 37.8, to_lon: -25.5,
  km: 14.2, soc_start: 80, soc_end: 76, kwh: 2, kwh_100km: 14.3,
}

const consumption = {
  start: '2026-12-01', end: '2026-12-01', bucket: 'day', trips: 3, unknown_trips: 0, km: 42.6, kwh: 6, kwh_100km: 14.1,
  charged_kwh: 0, charged_by_place: { home: 0, work: 0, other: 0 }, cost_eur: 0, unpriced: 0, eur_100km: null, series: [],
}

function setup(trips: unknown[] | ((url: string) => unknown[]), places: unknown[] = []) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.method === 'POST' || init?.method === 'DELETE'
      ? {}
      : url.startsWith('/api/consumption')
        ? consumption
        : url.startsWith('/api/places')
          ? places
          : typeof trips === 'function' ? trips(url) : trips
    return new Response(JSON.stringify(body), { status: 200 })
  })
  vi.stubGlobal('fetch', f)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Viagens />
    </QueryClientProvider>,
  )
  return f
}

/** Pretends to be a phone: MUI's useMediaQuery(down('sm')) then matches. */
function phone() {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
}

describe('Viagens', () => {
  it('shows miles and kWh/100 mi with imperial units (data stays in km)', async () => {
    applyLocale({ ...DEFAULT_LOCALE, units: 'imperial' })
    setup([trip])
    expect(await screen.findByText('≈ 8,8 mi')).toBeTruthy() // 14.2 km
    expect(screen.getByText('26 mi')).toBeTruthy() // month distance, 42.6 km
    expect(screen.getByText('22,7')).toBeTruthy() // 14.1 kWh/100 km
    expect(screen.getAllByText('kWh/100 mi').length).toBeGreaterThanOrEqual(1)
  })

  it('shows a dash for unknown energy', async () => {
    setup([{ ...trip, soc_start: null, soc_end: null, kwh: null, kwh_100km: null }])
    expect(await screen.findByText('≈ 14,2 km')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
  })

  it('shows the month stats', async () => {
    setup([trip])
    expect(await screen.findByText('14,1')).toBeTruthy() // average consumption, unit kWh/100 km beside it
    expect(screen.getByText('43 km')).toBeTruthy()
  })

  it('names an unnamed coordinate by creating a place there', async () => {
    const f = setup([{ ...trip, to_name: null }])
    fireEvent.click(await screen.findByTitle('Dar nome a este local'))
    expect(screen.getByText('marcadores 1')).toBeTruthy() // the map shows the point being named
    fireEvent.change(screen.getByLabelText('Nome do local'), { target: { value: 'Praia' } })
    fireEvent.click(screen.getByText('Guardar'))
    await waitFor(() => expect(f.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(true))
    const post = f.mock.calls.find((c) => c[1]?.method === 'POST')!
    expect(post[0]).toBe('/api/places')
    expect(JSON.parse(post[1]!.body as string)).toMatchObject({ name: 'Praia', kind: 'other', lat: 37.8, lon: -25.5 })
  })

  it('pages 25 trips at a time within the month', async () => {
    const many = Array.from({ length: 26 }, (_, i) => ({ ...trip, id: i + 1 }))
    const f = setup((url) => (url.includes('offset=0') ? many : []))
    expect((await screen.findAllByText('Lagoa')).length).toBe(25)
    expect((screen.getByText('Anterior') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Seguinte'))
    expect(await screen.findByText('Página 2')).toBeTruthy()
    expect(f.mock.calls.map((c) => c[0]).some((u) => /^\/api\/trips\?month=\d{4}-\d{2}&limit=26&offset=25$/.test(u))).toBe(true)
  })

  it('goes to the previous month', async () => {
    const f = setup([trip])
    await screen.findByText('Lagoa')
    fireEvent.click(screen.getByLabelText('Mês anterior'))
    await waitFor(() => expect(f.mock.calls.filter((c) => c[0].startsWith('/api/trips?month=')).map((c) => c[0].slice(17, 24)).length).toBeGreaterThan(1))
    expect(screen.getByText('Mês atual')).toBeTruthy()
  })

  it('expands a trip to show its map and details', async () => {
    setup([trip])
    expect(await screen.findByText('Lagoa')).toBeTruthy()
    expect(screen.getByText('14,3')).toBeTruthy()
    expect(screen.getByText(/aproximadas/)).toBeTruthy()
    expect(screen.queryByText(/marcadores/)).toBeNull()
    fireEvent.click(screen.getByText('Lagoa').closest('tr')!)
    expect(screen.getByText('marcadores 2')).toBeTruthy()
    expect(screen.getByText('Duração')).toBeTruthy()
    fireEvent.click(screen.getByText('Lagoa').closest('tr')!)
    expect(screen.queryByText(/marcadores/)).toBeNull() // second click collapses
  })

  it('deletes a trip after confirming', async () => {
    const f = setup([trip])
    fireEvent.click((await screen.findByText('Lagoa')).closest('tr')!)
    fireEvent.click(screen.getByText('Apagar viagem'))
    fireEvent.click(screen.getByText('Sim'))
    await waitFor(() => expect(f.mock.calls.some((c) => c[1]?.method === 'DELETE')).toBe(true))
    expect(f.mock.calls.find((c) => c[1]?.method === 'DELETE')![0]).toBe('/api/trips/1')
  })

  it('shows one card per trip on a phone, tap to see the map', async () => {
    phone()
    setup([trip])
    const card = (await screen.findByText('Lagoa')).closest('[aria-expanded]')!
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('14,3 kWh/100 km')).toBeTruthy()
    fireEvent.click(card)
    expect(screen.getByText('marcadores 2')).toBeTruthy()
  })
})
