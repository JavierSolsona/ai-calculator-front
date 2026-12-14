import { describe, it, expect } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { callsTo, detailResponse, jsonResponse, stubRoutes, USER_OK } from '../test/fetchMock'
import { renderApp } from '../test/renderApp'

const ME = '/api/auth/me/'
const LOGOUT = '/api/auth/logout/'
const meOk = () => jsonResponse({ user: USER_OK })
const notLoggedIn = () => detailResponse(401, 'Authentication credentials were not provided.')

describe('HomePage', () => {
  it('shows only the user name and a Log out button inside the shell', async () => {
    stubRoutes({ [ME]: meOk })
    renderApp('/home')

    expect(screen.getByText(/loading your account/i)).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: USER_OK.name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
    expect(screen.queryByText(USER_OK.email)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeInTheDocument()
  })

  it('redirects to /login without a session', async () => {
    stubRoutes({ [ME]: notLoggedIn })
    renderApp('/home')
    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
  })

  it('logs out and returns to /login with a message', async () => {
    const fetchFn = stubRoutes({
      [ME]: meOk,
      [LOGOUT]: () => new Response(null, { status: 204 }),
    })
    renderApp('/home')

    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('You have been logged out.')
    expect(callsTo(fetchFn, LOGOUT)).toHaveLength(1)
  })

  it('treats 401 on logout as already logged out', async () => {
    stubRoutes({ [ME]: meOk, [LOGOUT]: notLoggedIn })
    renderApp('/home')

    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
  })

  it('stays on Home with an error snackbar when logout fails', async () => {
    stubRoutes({
      [ME]: meOk,
      [LOGOUT]: () => jsonResponse({ detail: 'Server exploded.' }, 500),
    })
    renderApp('/home')

    await userEvent.click(await screen.findByRole('button', { name: 'Log out' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Server exploded.'))
    expect(screen.getByRole('heading', { level: 2, name: USER_OK.name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeEnabled()
  })

  it('shows an inline error with Retry when me/ gets no answer, then recovers', async () => {
    let up = false
    stubRoutes({
      [ME]: () => {
        if (!up) throw new TypeError('Failed to fetch')
        return meOk()
      },
    })
    renderApp('/home')

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i)
    up = true
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('heading', { level: 2, name: USER_OK.name })).toBeInTheDocument()
  })

  it('keyboard Retry puts focus back on Retry when it fails again', async () => {
    const user = userEvent.setup()
    stubRoutes({ [ME]: () => Promise.reject(new TypeError('Failed to fetch')) })
    renderApp('/home')

    const retry = await screen.findByRole('button', { name: 'Retry' })
    retry.focus()
    await user.keyboard('{Enter}')

    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus())
  })
})
