import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
