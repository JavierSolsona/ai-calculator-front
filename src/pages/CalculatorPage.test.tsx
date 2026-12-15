import { describe, it, expect, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { DEFAULT_TIMEOUT_MS } from '../api/client'
import {
  callsTo,
  CSRF_TOKEN,
  detailResponse,
  jsonBody,
  jsonResponse,
  operation,
  OPERATIONS,
  SESSION,
  sessionResponse,
  stubRoutes,
  USER_OK,
} from '../test/fetchMock'
import { renderApp } from '../test/renderApp'

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>

/** Answers the POST with the operation the request describes and `result`. */
const stored =
  (result: string): Handler =>
  (init) => {
    const body = jsonBody(init) as Record<string, string>
    return jsonResponse({ operation: operation({ ...body, result }) }, 201)
  }

async function renderCalculator(post: Handler) {
  const fetchFn = stubRoutes({ [SESSION]: () => sessionResponse(), [OPERATIONS]: post })
  renderApp('/calculator')
  await screen.findByRole('heading', { level: 2, name: 'Calculator' })
  return { fetchFn, user: userEvent.setup() }
}

/** Presses keys by accessible name, e.g. `press(user, '1', '2', 'Multiply', '3', 'Equals')`. */
async function press(user: UserEvent, ...names: string[]) {
  for (const name of names) await user.click(screen.getByRole('button', { name }))
}

const display = () => screen.getByRole('status')
const snackbar = () => document.querySelector('.notification')

describe('CalculatorPage', () => {
  it('builds the expression, POSTs it on = and shows the backend result', async () => {
    const { fetchFn, user } = await renderCalculator(stored('36'))

    expect(display()).toHaveTextContent('0')
    await press(user, '1', '2', 'Multiply')
    expect(display()).toHaveTextContent('12 ×')
    await press(user, '3')
    expect(display()).toHaveTextContent(/12 ×\s*3/)
    await press(user, 'Equals')

    await waitFor(() => expect(display()).toHaveTextContent(/12 × 3 =\s*36/))
    const [, init] = callsTo(fetchFn, OPERATIONS)[0]
    expect(init?.method).toBe('POST')
    expect(init?.headers).toMatchObject({ 'X-CSRFToken': CSRF_TOKEN })
    expect(jsonBody(init)).toEqual({ operand_a: '12', operator: '*', operand_b: '3' })
  })

  it('sends decimals and display operators as API operators', async () => {
    const { fetchFn, user } = await renderCalculator(stored('0.3'))
    await press(user, 'Decimal point', '1', 'Subtract', '0', 'Decimal point', '2', 'Equals')
    await waitFor(() => expect(display()).toHaveTextContent('0.3'))
    expect(jsonBody(callsTo(fetchFn, OPERATIONS)[0][1])).toEqual({
      operand_a: '0.1',
      operator: '-',
      operand_b: '0.2',
    })
  })

  it('chains the result into the next operation, and Clear resets', async () => {
    let n = 0
    const answer: Handler = (init) => stored(++n === 1 ? '5' : '2.5')(init)
    const { fetchFn, user } = await renderCalculator(answer)
    await press(user, '2', 'Add', '3', 'Equals')
    await waitFor(() => expect(display()).toHaveTextContent(/=\s*5$/))

    await press(user, 'Divide', '2', 'Equals')
    await waitFor(() => expect(display()).toHaveTextContent(/5 ÷ 2 =\s*2.5/))
    expect(jsonBody(callsTo(fetchFn, OPERATIONS)[1][1])).toEqual({
      operand_a: '5',
      operator: '/',
      operand_b: '2',
    })

    // A digit after a result starts a new operation.
    await press(user, '7')
    expect(display()).toHaveTextContent(/^7$/)
    await press(user, 'Clear')
    expect(display()).toHaveTextContent(/^0$/)
  })

  it('does not chain a result beyond the operand limits, and sends nothing', async () => {
    const big = '999999999999998000000000000001'
    const { fetchFn, user } = await renderCalculator(stored(big))
    await press(user, '9', 'Multiply', '9', 'Equals')
    await waitFor(() => expect(display()).toHaveTextContent(big))

    await press(user, 'Add')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The result is too large to use in a new operation.',
    )
    expect(display()).toHaveTextContent(big)
    await press(user, '1', 'Equals')
    expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(1)
    // The digit started a new entry and cleared the message.
    expect(display()).toHaveTextContent(/^1$/)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends nothing for incomplete input', async () => {
    const { fetchFn, user } = await renderCalculator(stored('1'))
    await press(user, 'Equals', 'Add', '4', 'Equals', 'Multiply', 'Equals')
    expect(display()).toHaveTextContent('4 ×')
    expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(0)
  })

  it('blocks input beyond 15 integer digits and 10 decimals; one decimal point only', async () => {
    const { user } = await renderCalculator(stored('1'))
    await press(user, ...Array<string>(17).fill('9'))
    expect(display()).toHaveTextContent(/^9{15}$/)
    await press(user, 'Clear', '0', '0', 'Decimal point', 'Decimal point')
    await press(user, ...Array<string>(12).fill('1'))
    expect(display()).toHaveTextContent(/^0\.1{10}$/)
  })

  it('disables the keys and shows Calculating… while the request runs', async () => {
    let answer: (res: Response) => void = () => undefined
    const { fetchFn, user } = await renderCalculator(
      () => new Promise<Response>((resolve) => (answer = resolve)),
    )
    await press(user, '1', 'Add', '1', 'Equals')

    await waitFor(() => expect(display()).toHaveTextContent('Calculating…'))
    expect(screen.getByRole('button', { name: 'Equals' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Equals' })).catch(() => undefined)
    answer(jsonResponse({ operation: operation({ result: '2' }) }, 201))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Equals' })).toBeEnabled())
    expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(1)
  })

  it('division by zero: inline alert and snackbar, operands kept; editing clears it', async () => {
    const { user } = await renderCalculator(() =>
      jsonResponse({ operand_b: ['Cannot divide by zero.'] }, 400),
    )
    await press(user, '8', 'Divide', '0', 'Equals')

    const inline = await screen.findByText('Cannot divide by zero.', { selector: '#calc-error' })
    expect(inline).toHaveAttribute('role', 'alert')
    expect(display()).toHaveAccessibleDescription('Cannot divide by zero.')
    await waitFor(() => expect(snackbar()).toHaveTextContent('Cannot divide by zero.'))
    expect(display()).toHaveTextContent(/8 ÷\s*0/)

    await press(user, 'Clear')
    expect(screen.queryByText('Cannot divide by zero.', { selector: '#calc-error' })).toBeNull()
  })

  it('shows the digit-limit message from the backend', async () => {
    const message = 'Ensure that there are no more than 15 digits before the decimal point.'
    const { user } = await renderCalculator(() => jsonResponse({ operand_a: [message] }, 400))
    await press(user, '1', 'Add', '1', 'Equals')
    expect(await screen.findByText(message, { selector: '#calc-error' })).toBeInTheDocument()
  })

  it('network error: "not saved" message and a snackbar Retry that re-sends', async () => {
    let up = false
    const { fetchFn, user } = await renderCalculator((init) => {
      if (!up) throw new TypeError('Failed to fetch')
      return stored('3')(init)
    })
    await press(user, '1', 'Add', '2', 'Equals')

    expect(
      await screen.findByText(/could not reach the server\. the operation was not saved\./i, {
        selector: '#calc-error',
      }),
    ).toBeInTheDocument()
    await waitFor(() => expect(snackbar()).not.toBeNull())
    up = true
    const notification = snackbar() as HTMLElement
    await user.click(within(notification).getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(display()).toHaveTextContent(/1 \+ 2 =\s*3/))
    const bodies = callsTo(fetchFn, OPERATIONS).map(([, init]) => init?.body)
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toBe(bodies[0])
  })

  it('timeout: says it may have been saved and offers no Retry', async () => {
    // Hangs until the client gives up (it aborts the request at its timeout).
    const hang: Handler = (init) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    const { fetchFn } = await renderCalculator(hang)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) })
      await press(user, '1', 'Add', '2', 'Equals')
      await waitFor(() => expect(display()).toHaveTextContent('Calculating…'))
      await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS)

      expect(
        await screen.findByText(/did not answer in time.*check history before trying again/i, {
          selector: '#calc-error',
        }),
      ).toBeInTheDocument()
      await waitFor(() => expect(snackbar()).toHaveTextContent(/may have been saved/i))
      expect(
        within(snackbar() as HTMLElement).queryByRole('button', { name: 'Retry' }),
      ).not.toBeInTheDocument()
      expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a 500 says the operation was not saved', async () => {
    const { user } = await renderCalculator(() => detailResponse(500, 'Server error.'))
    await press(user, '1', 'Add', '2', 'Equals')
    expect(
      await screen.findByText(/the operation was not saved/i, { selector: '#calc-error' }),
    ).toBeInTheDocument()
  })

  it('a 401 (session ended) goes to /login', async () => {
    let expired = false
    stubRoutes({
      [SESSION]: () => sessionResponse(expired ? null : USER_OK),
      [OPERATIONS]: () => {
        expired = true
        return detailResponse(401, 'Authentication credentials were not provided.')
      },
    })
    renderApp('/calculator')
    await screen.findByRole('heading', { level: 2, name: 'Calculator' })
    const user = userEvent.setup()
    await press(user, '1', 'Add', '2', 'Equals')

    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
  })

  it('closes its error snackbar when the user leaves the page', async () => {
    const { user } = await renderCalculator(() => Promise.reject(new TypeError('offline')))
    await press(user, '1', 'Add', '2', 'Equals')
    await waitFor(() => expect(snackbar()).not.toBeNull())

    await user.click(screen.getByRole('link', { name: 'History' }))
    await screen.findByRole('heading', { level: 2, name: 'History' })
    await waitFor(() => expect(snackbar()).toBeNull())
  })
})
