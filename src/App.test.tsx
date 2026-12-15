import { describe, it, expect } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  detailResponse,
  jsonResponse,
  OPERATIONS,
  pageBody,
  pathsCalled,
  SESSION,
  sessionResponse,
  stubRoutes,
} from './test/fetchMock'
import { renderApp, renderGuestPage } from './test/renderApp'

const loggedIn = {
  [SESSION]: () => sessionResponse(),
  [OPERATIONS]: () => jsonResponse(pageBody([])),
}

describe('App routing and GuestOnly', () => {
  it('/ shows the login form after one session check, with no health or me/ call', async () => {
    const fetchFn = stubRoutes()
    renderApp('/')

    expect(screen.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeInTheDocument()
    // The form does not flash while the session is checked.
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Log in' })).not.toBeInTheDocument()

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    expect(pathsCalled(fetchFn)).toEqual([SESSION])
    expect(screen.queryByText(/backend status/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each(['/register', '/unknown/page'])('routes %s for a guest', async (path) => {
    stubRoutes()
    await renderGuestPage(path)
    const expected = path === '/register' ? 'Create an account' : 'Log in'
    expect(screen.getByRole('heading', { level: 2, name: expected })).toBeInTheDocument()
  })

  it.each(['/', '/login', '/register'])(
    '%s redirects a logged-in user to /calculator',
    async (path) => {
      stubRoutes(loggedIn)
      renderApp(path)
      expect(
        await screen.findByRole('heading', { level: 2, name: 'Calculator' }),
      ).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Log in' })).not.toBeInTheDocument()
    },
  )

  it('/home redirects to /calculator', async () => {
    stubRoutes(loggedIn)
    renderApp('/home')
    expect(await screen.findByRole('heading', { level: 2, name: 'Calculator' })).toBeInTheDocument()
  })

  it.each([
    ['unreachable', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 500', () => detailResponse(500, 'Boom.')],
    ['a malformed answer', () => jsonResponse({ authenticated: 'yes' })],
  ])('shows the login form when the session check fails (%s)', async (_label, handler) => {
    stubRoutes({ [SESSION]: handler })
    renderApp('/login')
    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled()
  })

  it('links between login and register without checking the session again', async () => {
    const fetchFn = stubRoutes()
    await renderGuestPage('/login')
    await userEvent.click(screen.getByRole('link', { name: 'Create one' }))
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Create an account' }),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Log in' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    await waitFor(() => expect(pathsCalled(fetchFn)).toEqual([SESSION]))
  })
})
