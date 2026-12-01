import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Automacao from './Automacao'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const BODIES: Record<string, unknown> = {
  '/api/automation': { enabled: true, battery_limit_enabled: true, offset_min: 10, battery_limit: 80 },
  '/api/tariff': {
    name: 'EDA',
    vat_pct: 16,
    prices: [{ period: 'vazio', eur_kwh: 0.1, valid_from: '2025-01-01' }],
    seasons: [{ name: 'Inverno', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], days: { weekday: [], saturday: [], sunday: [] } }],
  },
}

function renderAt(url: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(JSON.stringify(BODIES[url.split('?')[0]] ?? []), { status: 200 })),
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Automacao />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Automacao tabs', () => {
  it('opens on Regras and switching to Preços shows the price table', async () => {
    renderAt('/automacao')
    expect(await screen.findByText('Carregamento diferido automático')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Preços' }))
    expect(await screen.findByLabelText('IVA (%)')).toBeTruthy()
    expect(screen.getAllByLabelText('Em vigor desde (vazio)')).toHaveLength(1)
    expect(screen.queryByText('Carregamento diferido automático')).toBeNull()
  })

  it('keeps the tab from the URL and shows the save bar after an edit', async () => {
    renderAt('/automacao?tab=precos')
    const vat = await screen.findByLabelText('IVA (%)')
    expect(screen.queryByRole('button', { name: 'Guardar tarifário' })).toBeNull()
    fireEvent.change(vat, { target: { value: '18' } })
    expect(screen.getByRole('button', { name: 'Guardar tarifário' })).toBeTruthy()
    expect(screen.getByText('Alterações por guardar')).toBeTruthy()
  })
})
