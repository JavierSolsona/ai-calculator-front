import { describe, it, expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  callsTo,
  detailResponse,
  jsonResponse,
  OPERATIONS,
  pageBody,
  SESSION,
  sessionResponse,
  stubRoutes,
  USER_OK,
} from '../test/fetchMock'
import { renderApp } from '../test/renderApp'

const LOGOUT = '/api/auth/logout/'
const loggedIn = {
  [SESSION]: () => sessionResponse(),
  [OPERATIONS]: () => jsonResponse(pageBody([])),
}
const notLoggedIn = () => detailResponse(401, 'Authentication credentials were not provided.')

const findPanel = () => screen.findByRole('navigation', { name: 'Main' })

describe('AppLayout', () => {
  it('shows the side panel with the links, the user name and Log out', async () => {
    stubRoutes(loggedIn)
    renderApp('/calculator')

    expect(screen.getByText(/loading your account/i)).toBeInTheDocument()
    const panel = await findPanel()
    const calculator = within(panel).getByRole('link', { name: 'Calculator' })
    expect(calculator).toHaveAttribute('aria-current', 'page')
    const history = within(panel).getByRole('link', { name: 'History' })
    expect(history).not.toHaveAttribute('aria-current')
    expect(within(panel).getByText(USER_OK.name)).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Log out' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeInTheDocument()
    // jsdom's window is 1024px wide (MUI `md` and up): the menu button is for narrow screens.
    expect(screen.queryByRole('button', { name: 'Open navigation' })).not.toBeInTheDocument()
  })

  it.each(['/calculator', '/history'])(
    '%s redirects to /login without a session (no 401 involved)',
    async (path) => {
      const fetchFn = stubRoutes()
      renderApp(path)
      expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
      expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(0)
    },
  )

  it('moving between Calculator and History does not check the session again', async () => {
    const fetchFn = stubRoutes(loggedIn)
    renderApp('/calculator')
    const panel = await findPanel()

    await userEvent.click(within(panel).getByRole('link', { name: 'History' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'History' })).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: 'History' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await userEvent.click(within(panel).getByRole('link', { name: 'Calculator' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Calculator' })).toBeInTheDocument()

    expect(callsTo(fetchFn, SESSION)).toHaveLength(1)
  })

  // The narrow-screen controls are CSS-hidden at jsdom's 1024px (no accessible name), so they
  // are found by label and text. e2e/mobile.spec.ts checks them at 375px in a real browser.
  it('the menu button opens the drawer, which closes on navigation', async () => {
    stubRoutes(loggedIn)
    renderApp('/calculator')
    await findPanel()
    const menu = screen.getByLabelText('Open navigation')
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getAllByRole('navigation', { hidden: true })).toHaveLength(1)

    await userEvent.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(screen.getAllByRole('navigation', { hidden: true })).toHaveLength(2))
    const drawerPanel = screen.getAllByRole('navigation', { hidden: true })[1]

    await userEvent.click(within(drawerPanel).getByText('History'))
    expect(await screen.findByRole('heading', { level: 2, name: 'History' })).toBeInTheDocument()
    await waitFor(() => expect(menu).toHaveAttribute('aria-expanded', 'false'))
  })

  it('logs out and returns to /login with a message', async () => {
    let loggedOut = false
    const fetchFn = stubRoutes({
      ...loggedIn,
      [SESSION]: () => sessionResponse(loggedOut ? null : USER_OK),
      [LOGOUT]: () => {
        loggedOut = true
        return new Response(null, { status: 204 })
      },
    })
    renderApp('/calculator')

    await userEvent.click(within(await findPanel()).getByRole('button', { name: 'Log out' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('You have been logged out.')
    expect(callsTo(fetchFn, LOGOUT)).toHaveLength(1)
  })

  it('treats 401 on logout as already logged out', async () => {
    let loggedOut = false
    stubRoutes({
      ...loggedIn,
      [SESSION]: () => sessionResponse(loggedOut ? null : USER_OK),
      [LOGOUT]: () => {
        loggedOut = true
        return notLoggedIn()
      },
    })
    renderApp('/calculator')

    await userEvent.click(within(await findPanel()).getByRole('button', { name: 'Log out' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
  })

  it('stays with an error snackbar when logout fails', async () => {
    stubRoutes({ ...loggedIn, [LOGOUT]: () => jsonResponse({ detail: 'Server exploded.' }, 500) })
    renderApp('/calculator')
    const panel = await findPanel()

    await userEvent.click(within(panel).getByRole('button', { name: 'Log out' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Server exploded.'))
    expect(screen.getByRole('heading', { level: 2, name: 'Calculator' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Log out' })).toBeEnabled()
  })

  it('shows an inline error with Retry when session/ gets no answer, then recovers', async () => {
    let up = false
    stubRoutes({
      ...loggedIn,
      [SESSION]: () => {
        if (!up) throw new TypeError('Failed to fetch')
        return sessionResponse()
      },
    })
    renderApp('/history')

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i)
    up = true
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'History' })).toBeInTheDocument()
  })

  it('keyboard Retry puts focus back on Retry when it fails again', async () => {
    const user = userEvent.setup()
    stubRoutes({ [SESSION]: () => Promise.reject(new TypeError('Failed to fetch')) })
    renderApp('/calculator')

    const retry = await screen.findByRole('button', { name: 'Retry' })
    retry.focus()
    await user.keyboard('{Enter}')

    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus())
  })

  it('a 401 from GET /api/operations/ (session ended) goes to /login', async () => {
    let expired = false
    stubRoutes({
      [SESSION]: () => sessionResponse(expired ? null : USER_OK),
      [OPERATIONS]: () => {
        expired = true
        return notLoggedIn()
      },
    })
    renderApp('/history')

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/session has ended/i)
  })
})
