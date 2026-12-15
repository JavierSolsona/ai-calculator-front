import { describe, it, expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  callsTo,
  detailResponse,
  jsonBody,
  jsonResponse,
  SESSION,
  sessionResponse,
  stubRoutes,
  USER_OK,
} from '../test/fetchMock'
import { renderGuestPage } from '../test/renderApp'

const LOGIN = '/api/auth/login/'
type Handler = () => Response | Promise<Response>

/**
 * Stubs login with `handler`; the session check answers "not logged in" until a login
 * succeeds, then "logged in" (so /calculator's layout lets the user in).
 */
function stubLogin(handler: Handler) {
  let loggedIn = false
  return stubRoutes({
    [LOGIN]: async () => {
      const res = await handler()
      if (res.ok) loggedIn = true
      return res
    },
    [SESSION]: () => sessionResponse(loggedIn ? USER_OK : null),
  })
}

/** The calculator page after a successful login. */
const findCalculator = () => screen.findByRole('heading', { level: 2, name: 'Calculator' })

async function fillAndSubmit(email = 'Ada@Example.com ', password = 'secret-password') {
  const user = userEvent.setup()
  if (email) await user.type(screen.getByLabelText(/email/i), email)
  if (password) await user.type(screen.getByLabelText(/password/i), password)
  await user.click(screen.getByRole('button', { name: 'Log in' }))
  return user
}

/** The snackbar is the MUI Alert (the only alert on the page). */
function snackbar() {
  return screen.getByRole('alert')
}

describe('LoginPage', () => {
  it('validates inline and sends nothing while invalid', async () => {
    const fetchFn = stubRoutes()
    await renderGuestPage('/login')
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Log in' }))

    const email = screen.getByLabelText(/email/i)
    expect(email).toHaveAccessibleDescription('Email is required.')
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveFocus()
    expect(screen.getByLabelText(/password/i)).toHaveAccessibleDescription('Password is required.')
    expect(callsTo(fetchFn, LOGIN)).toHaveLength(0)
    expect(callsTo(fetchFn, '/api/auth/csrf/')).toHaveLength(0)

    // Re-validates on change once a field shows an error.
    await user.type(email, 'ada@example.com')
    expect(email).not.toHaveAccessibleDescription()
  })

  it('logs in and goes to /calculator', async () => {
    const fetchFn = stubLogin(() => jsonResponse({ user: USER_OK }))
    await renderGuestPage('/login')

    await fillAndSubmit()

    expect(await findCalculator()).toBeInTheDocument()
    expect(screen.getByText(USER_OK.name)).toBeInTheDocument()
    expect(jsonBody(callsTo(fetchFn, LOGIN)[0][1])).toEqual({
      email: 'Ada@Example.com',
      password: 'secret-password',
    })
  })

  it('shows 401 inline and in the snackbar', async () => {
    stubRoutes({ [LOGIN]: () => detailResponse(401, 'Invalid email or password.') })
    await renderGuestPage('/login')

    await fillAndSubmit()

    await waitFor(() => expect(snackbar()).toHaveTextContent('Invalid email or password.'))
    // Once inline (above the button), once in the snackbar.
    expect(screen.getAllByText('Invalid email or password.')).toHaveLength(2)
    expect(
      screen.getByText('Invalid email or password.', { selector: '#login-error' }),
    ).toBeVisible()
    expect(within(snackbar()).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
  })

  it('shows the wait time on 429, without Retry', async () => {
    stubRoutes({
      [LOGIN]: () =>
        detailResponse(429, 'Request was throttled. Expected available in 30 seconds.', {
          'Retry-After': '30',
        }),
    })
    await renderGuestPage('/login')

    await fillAndSubmit()

    await waitFor(() =>
      expect(snackbar()).toHaveTextContent('Too many attempts. Please try again in 30 seconds.'),
    )
    expect(within(snackbar()).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled()
  })

  it('offers Retry when the backend does not answer, and Retry sends the same body', async () => {
    let up = false
    const fetchFn = stubLogin(() => {
      if (!up) throw new TypeError('Failed to fetch')
      return jsonResponse({ user: USER_OK })
    })
    await renderGuestPage('/login')

    const user = await fillAndSubmit()

    await waitFor(() => expect(snackbar()).toHaveTextContent(/could not reach the server/i))
    up = true
    await user.click(within(snackbar()).getByRole('button', { name: 'Retry' }))

    expect(await findCalculator()).toBeInTheDocument()
    const bodies = callsTo(fetchFn, LOGIN).map(([, init]) => init?.body)
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toBe(bodies[0])
  })

  it('closes a stale 401 snackbar when a later login succeeds', async () => {
    let attempts = 0
    stubLogin(() => {
      attempts += 1
      return attempts === 1
        ? detailResponse(401, 'Invalid email or password.')
        : jsonResponse({ user: USER_OK })
    })
    await renderGuestPage('/login')

    const user = await fillAndSubmit()
    await waitFor(() => expect(snackbar()).toHaveTextContent('Invalid email or password.'))

    await user.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await findCalculator()).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByText('Invalid email or password.')).not.toBeInTheDocument(),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('closes a stale network-error snackbar when the submit button is used instead of Retry', async () => {
    let up = false
    stubLogin(() => {
      if (!up) throw new TypeError('Failed to fetch')
      return jsonResponse({ user: USER_OK })
    })
    await renderGuestPage('/login')

    const user = await fillAndSubmit()
    await waitFor(() => expect(snackbar()).toHaveTextContent(/could not reach the server/i))
    up = true
    await user.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await findCalculator()).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByText(/could not reach the server/i)).not.toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('closes the error snackbar (and its Retry) when the user leaves the page', async () => {
    stubRoutes({
      [LOGIN]: () => {
        throw new TypeError('Failed to fetch')
      },
    })
    await renderGuestPage('/login')

    const user = await fillAndSubmit()
    await waitFor(() => expect(snackbar()).toHaveTextContent(/could not reach the server/i))

    await user.click(screen.getByRole('link', { name: 'Create one' }))

    expect(await screen.findByRole('heading', { level: 2, name: /create/i })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByText(/could not reach the server/i)).not.toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('shows no error snackbar for a request that fails after the user left the page', async () => {
    let fail: (reason: unknown) => void = () => undefined
    stubRoutes({ [LOGIN]: () => new Promise<Response>((_resolve, reject) => (fail = reject)) })
    await renderGuestPage('/login')

    const user = await fillAndSubmit()
    await screen.findByRole('button', { name: 'Logging in…' })
    await user.click(screen.getByRole('link', { name: 'Create one' }))
    expect(await screen.findByRole('heading', { level: 2, name: /create/i })).toBeInTheDocument()

    fail(new TypeError('Failed to fetch'))

    // Let the rejected request settle before checking nothing was shown.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('disables the button while sending', async () => {
    let answer: (res: Response) => void = () => undefined
    stubRoutes({ [LOGIN]: () => new Promise<Response>((resolve) => (answer = resolve)) })
    await renderGuestPage('/login')

    await fillAndSubmit()

    const button = await screen.findByRole('button', { name: 'Logging in…' })
    expect(button).toBeDisabled()
    answer(detailResponse(401, 'Invalid email or password.'))
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeEnabled()
  })
})
