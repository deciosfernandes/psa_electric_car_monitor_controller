import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../layout/Shell'
import Controlo from '../pages/Controlo'
import { applyLocale, DEFAULT_LOCALE } from './core'
import { LocaleProvider } from './LocaleProvider'

const car = { at: new Date().toISOString(), soc: 64, range_km: 210, plugged: true, charging: false, locked: true, precond_on: false, charge_rate_kmh: null }
vi.mock('../useStatus', () => ({
  useStatus: () => ({ data: { car, car_name: 'e-208', psa_connected: true, override: null, updated_at: car.at } }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  applyLocale(DEFAULT_LOCALE)
})

function setup(language: 'pt' | 'en') {
  const body = (path: string): unknown => {
    if (path === '/api/auth/state') return { configured: true, logged_in: true, language }
    if (path === '/api/settings') return { locale: { ...DEFAULT_LOCALE, language } }
    if (path.startsWith('/api/activity') || path === '/api/cars') return []
    return {}
  }
  vi.stubGlobal('fetch', vi.fn(async (path: string) => new Response(JSON.stringify(body(path)), { status: 200 })))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <LocaleProvider>
        <MemoryRouter initialEntries={['/controlo']}>
          <Routes>
            <Route element={<Shell />}>
              <Route path="controlo" element={<Controlo />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </LocaleProvider>
    </QueryClientProvider>,
  )
  return qc
}

describe('LocaleProvider', () => {
  it('renders in the stored language and switches the whole UI live when the settings change', async () => {
    const qc = setup('pt')
    expect(await screen.findByRole('heading', { name: 'Controlo' })).toBeTruthy()
    expect(screen.getAllByText('Viagens').length).toBeGreaterThan(0)
    expect(document.documentElement.lang).toBe('pt-PT')

    act(() => qc.setQueryData(['settings'], { locale: { ...DEFAULT_LOCALE, language: 'en' } }))

    expect(await screen.findByRole('heading', { name: 'Control' })).toBeTruthy()
    expect(screen.getAllByText('Trips').length).toBeGreaterThan(0)
    expect(screen.queryByText('Viagens')).toBeNull()
    expect(document.documentElement.lang).toBe('en-GB')
  })

  it('uses English from the server settings on load', async () => {
    setup('en')
    expect(await screen.findByRole('heading', { name: 'Control' })).toBeTruthy()
    expect(screen.getAllByText('Settings').length).toBeGreaterThan(0)
  })
})
