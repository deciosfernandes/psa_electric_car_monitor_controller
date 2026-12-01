import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../i18n'
import { applyLocale, DEFAULT_LOCALE } from '../i18n/core'
import Login from './Login'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function setup() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) =>
      path === '/api/auth/state'
        ? new Response(JSON.stringify({ configured: true, logged_in: false }), { status: 200 })
        : new Response(JSON.stringify({ detail: 'Palavra-passe incorreta' }), { status: 401 }),
    ),
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Login', () => {
  it('toggles password visibility', async () => {
    setup()
    const input = (await screen.findByLabelText('Palavra-passe')) as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar palavra-passe' }))
    expect(input.type).toBe('text')
  })

  it('shows the error from the server', async () => {
    setup()
    fireEvent.change(await screen.findByLabelText('Palavra-passe'), { target: { value: 'errada123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Palavra-passe incorreta')
  })
})

describe('Login first run', () => {
  afterEach(() => applyLocale(DEFAULT_LOCALE))

  function setupFirstRun() {
    vi.stubGlobal('navigator', { language: 'pt-PT' })
    const fetchMock = vi.fn(async (path: string) =>
      path === '/api/auth/state'
        ? new Response(JSON.stringify({ configured: false, logged_in: false, language: 'pt' }), { status: 200 })
        : new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LocaleProvider>
          <MemoryRouter>
            <Login />
          </MemoryRouter>
        </LocaleProvider>
      </QueryClientProvider>,
    )
    return fetchMock
  }

  it('switches the screen to English and sends the language with the setup', async () => {
    const fetchMock = setupFirstRun()
    expect(await screen.findByRole('heading', { name: 'Defina uma palavra-passe' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByRole('heading', { name: 'Set a password' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('en-GB')
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'segredo123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }))
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([p]) => p === '/api/auth/setup') as unknown as [string, RequestInit] | undefined
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ password: 'segredo123', language: 'en' })
    })
  })

  it('sends pt by default', async () => {
    const fetchMock = setupFirstRun()
    fireEvent.change(await screen.findByLabelText('Palavra-passe'), { target: { value: 'segredo123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Definir palavra-passe' }))
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([p]) => p === '/api/auth/setup') as unknown as [string, RequestInit] | undefined
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ password: 'segredo123', language: 'pt' })
    })
  })
})
