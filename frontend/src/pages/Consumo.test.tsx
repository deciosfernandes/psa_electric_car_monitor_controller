import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Consumo from './Consumo'

vi.mock('recharts', async (orig) => ({
  ...(await orig<typeof import('recharts')>()),
  ResponsiveContainer: () => <div>barras</div>, // jsdom has no layout
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const data = {
  start: '2026-11-02', end: '2026-12-01', bucket: 'day', trips: 20, unknown_trips: 1,
  km: 612, kwh: 92.4, kwh_100km: 15.1, charged_kwh: 100, charged_by_place: { home: 60, work: 40, other: 0 },
  cost_eur: 9.2, unpriced: 0, eur_100km: 1.5,
  series: [{ key: '2026-11-30', km: 30, kwh: 4.5, kwh_100km: 15, charged_home: 20, charged_work: 0, charged_other: 0, cost_eur: 2.1 }],
}

function setup() {
  const f = vi.fn(async () => new Response(JSON.stringify(data), { status: 200 }))
  vi.stubGlobal('fetch', f)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Consumo />
    </QueryClientProvider>,
  )
  return f
}

describe('Consumo', () => {
  it('shows the range stats and the chart', async () => {
    setup()
    expect(await screen.findByText('15,1')).toBeTruthy()
    expect(screen.getByText('612 km')).toBeTruthy()
    expect(screen.getByText('Casa 60 % · Trabalho 40 % · Outros 0 %')).toBeTruthy()
    expect(screen.getAllByText('barras')).toHaveLength(2) // distance/consumption and energy charged
    expect(screen.getByText('Energia carregada por período')).toBeTruthy()
  })

  it('uses singular and plural wording for counts', async () => {
    setup()
    expect(await screen.findByText('1 viagem sem energia conhecida excluída')).toBeTruthy()
    expect(screen.getByText('20 viagens · média 31 km')).toBeTruthy()
  })

  it('asks the API for the chosen range', async () => {
    const f = setup()
    await screen.findByText('15,1')
    fireEvent.change(screen.getByLabelText('Data inicial'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('Data final'), { target: { value: '2026-03-31' } })
    await waitFor(() => expect(f.mock.calls.map((c) => (c as unknown[])[0])).toContain('/api/consumption?start=2026-01-01&end=2026-03-31'))
  })

  it('rejects an inverted range', async () => {
    setup()
    await screen.findByText('15,1')
    fireEvent.change(screen.getByLabelText('Data inicial'), { target: { value: '2099-01-01' } })
    expect(screen.getByRole('alert').textContent).toContain('anterior à final')
  })
})