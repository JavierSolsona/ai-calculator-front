import { describe, it, expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DUPLICATE_EMAIL_MESSAGE } from '../api/auth'
import { RETRY_DUPLICATE_HINT } from './RegisterPage'
import {
  callsTo,
  CSRF_TOKEN,
  detailResponse,
  jsonBody,
  jsonResponse,
  stubRoutes,
  USER_OK,
} from '../test/fetchMock'
import { renderGuestPage } from '../test/renderApp'

const REGISTER = '/api/auth/register/'
const PASSWORD = 'Correct-Horse-Battery-42'

async function fillAndSubmit(
  { name, email, password }: { name: string; email: string; password: string } = {
    name: '  Ada Lovelace ',
    email: ' Ada@Example.com',
    password: PASSWORD,
  },
) {
  const user = userEvent.setup()
  if (name) await user.type(screen.getByLabelText(/name/i), name)
  if (email) await user.type(screen.getByLabelText(/email/i), email)
  if (password) await user.type(screen.getByLabelText(/password/i), password)
  await user.click(screen.getByRole('button', { name: 'Create account' }))
  return user
}

function snackbar() {
  return screen.getByRole('alert')
}

describe('RegisterPage', () => {
  it('shows each error under its field and sends nothing', async () => {
    const fetchFn = stubRoutes()
    await renderGuestPage('/register')

    await fillAndSubmit({ name: 'ab', email: 'not-an-email', password: 'short' })

    expect(screen.getByLabelText(/name/i)).toHaveAccessibleDescription(
      'Name must be at least 3 characters.',
    )
    expect(screen.getByLabelText(/email/i)).toHaveAccessibleDescription(
      'Enter a valid email address.',
    )
    expect(screen.getByLabelText(/password/i)).toHaveAccessibleDescription(
      'Password must be at least 16 characters.',
    )
    expect(screen.getByLabelText(/name/i)).toHaveFocus()
    expect(callsTo(fetchFn, REGISTER)).toHaveLength(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the password rule as helper text', async () => {
    stubRoutes()
    await renderGuestPage('/register')
    expect(screen.getByLabelText(/password/i)).toHaveAccessibleDescription('At least 16 characters')
  })

  it('creates the account, then shows Login with a success message', async () => {
    const fetchFn = stubRoutes({
      [REGISTER]: () => jsonResponse({ user: USER_OK }, 201),
    })
    await renderGuestPage('/register')

    await fillAndSubmit()

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    expect(snackbar()).toHaveTextContent('Account created. Please log in.')
    const [, init] = callsTo(fetchFn, REGISTER)[0]
    expect(jsonBody(init)).toEqual({
      name: 'Ada Lovelace',
      email: 'Ada@Example.com',
      password: PASSWORD,
    })
    expect(init?.headers).toMatchObject({ 'X-CSRFToken': CSRF_TOKEN })
  })

  it('shows backend field errors inline and in the snackbar', async () => {
    stubRoutes({
      [REGISTER]: () =>
        jsonResponse(
          {
            email: [DUPLICATE_EMAIL_MESSAGE],
            password: ['This password is too similar to the first name.'],
          },
          400,
        ),
    })
    await renderGuestPage('/register')

    await fillAndSubmit()

    await waitFor(() => expect(snackbar()).toHaveTextContent(DUPLICATE_EMAIL_MESSAGE))
    expect(snackbar()).toHaveTextContent('This password is too similar to the first name.')
    expect(screen.getByLabelText(/email/i)).toHaveAccessibleDescription(DUPLICATE_EMAIL_MESSAGE)
    expect(screen.getByLabelText(/password/i)).toHaveAccessibleDescription(
      'This password is too similar to the first name.',
    )
    expect(snackbar()).not.toHaveTextContent(RETRY_DUPLICATE_HINT)
    expect(screen.getByLabelText(/email/i)).toHaveFocus()
  })

  it('shows the wait time on 429, without Retry', async () => {
    stubRoutes({
      [REGISTER]: () =>
        detailResponse(429, 'Request was throttled. Expected available in 1800 seconds.', {
          'Retry-After': '1800',
        }),
    })
    await renderGuestPage('/register')

    await fillAndSubmit()

    await waitFor(() => expect(snackbar()).toHaveTextContent('try again in 1800 seconds'))
    expect(within(snackbar()).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('after an unanswered attempt, Retry hints that the account may already exist', async () => {
    let attempt = 0
    const fetchFn = stubRoutes({
      [REGISTER]: () => {
        attempt += 1
        if (attempt === 1) throw new TypeError('Failed to fetch')
        return jsonResponse({ email: [DUPLICATE_EMAIL_MESSAGE] }, 400)
      },
    })
    await renderGuestPage('/register')

    const user = await fillAndSubmit()
    await waitFor(() => expect(snackbar()).toHaveTextContent(/could not reach the server/i))
    await user.click(within(snackbar()).getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(snackbar()).toHaveTextContent(RETRY_DUPLICATE_HINT))
    expect(snackbar()).toHaveTextContent(DUPLICATE_EMAIL_MESSAGE)
    const bodies = callsTo(fetchFn, REGISTER).map(([, init]) => init?.body)
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toBe(bodies[0])
  })

  it('Retry re-runs client validation', async () => {
    const fetchFn = stubRoutes({
      [REGISTER]: () => Promise.reject(new TypeError('Failed to fetch')),
    })
    await renderGuestPage('/register')

    const user = await fillAndSubmit()
    await waitFor(() => expect(snackbar()).toHaveTextContent(/could not reach the server/i))
    await user.clear(screen.getByLabelText(/name/i))
    await user.click(within(snackbar()).getByRole('button', { name: 'Retry' }))

    expect(screen.getByLabelText(/name/i)).toHaveAccessibleDescription('Name is required.')
    expect(callsTo(fetchFn, REGISTER)).toHaveLength(1)
  })
})
