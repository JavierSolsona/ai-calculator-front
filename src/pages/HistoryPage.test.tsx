import { describe, it, expect } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { dayRange, toLocalIsoString } from '../api/operations'
import {
  callsTo,
  CSRF_TOKEN,
  detailResponse,
  jsonResponse,
  operation,
  OPERATIONS,
  pageBody,
  queriesTo,
  SESSION,
  sessionResponse,
  stubRoutes,
} from '../test/fetchMock'
import { renderApp } from '../test/renderApp'

type ListHandler = (init: RequestInit | undefined, url: URL) => Response | Promise<Response>

const ROWS = [
  operation({ id: 3, expression: '10 / 3', result: '3.3333333333' }),
  operation({ id: 2, expression: '2 * 4', result: '8' }),
]

async function renderHistory(path = '/history', list: ListHandler, extra = {}) {
  const fetchFn = stubRoutes({ [SESSION]: () => sessionResponse(), [OPERATIONS]: list, ...extra })
  renderApp(path)
  await screen.findByRole('heading', { level: 2, name: 'History' })
  return { fetchFn, user: userEvent.setup() }
}

type FetchMock = Parameters<typeof queriesTo>[0]

const lastQuery = (fetchFn: FetchMock) => queriesTo(fetchFn, OPERATIONS).at(-1)

/** Presses Delete in the open confirmation dialog. */
async function confirmInDialog(user: UserEvent) {
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
}

/** The API bounds the frontend must send for these local days. */
function expectedBounds(fromDate: string, toDate: string) {
  const { from, to } = dayRange(fromDate, toDate)
  return { from: from && toLocalIsoString(from), to: to && toLocalIsoString(to) }
}

const table = () => screen.findByRole('table', { name: 'Operations' })
const setDate = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('HistoryPage: table and pagination', () => {
  it('shows a loading state, then the rows newest first with formatted values', async () => {
    const { fetchFn } = await renderHistory('/history', () => jsonResponse(pageBody(ROWS)))
    expect(screen.getByText('Loading operations…')).toBeInTheDocument()

    const rows = within(await table()).getAllByRole('row')
    const headers = screen.getAllByRole('columnheader')
    expect(headers.map((h) => h.textContent)).toEqual(['Date', 'Operation', 'Result', 'Actions'])
    expect(rows[1]).toHaveTextContent('10 ÷ 3')
    expect(rows[1]).toHaveTextContent('3.3333333333')
    expect(rows[2]).toHaveTextContent('2 × 4')
    for (const header of screen.getAllByRole('columnheader')) {
      expect(header).toHaveAttribute('scope', 'col')
    }
    const time = rows[1].querySelector('time')
    expect(time).toHaveAttribute('dateTime', ROWS[0].created_at)
    expect(screen.getByRole('button', { name: 'Delete 10 ÷ 3 = 3.3333333333' })).toBeInTheDocument()

    const query = lastQuery(fetchFn)
    expect(query?.get('page')).toBe('1')
    expect(query?.get('page_size')).toBe('10')
    expect(query?.has('from')).toBe(false)
  })

  it('shows multi-operation expressions with display symbols in the row, label and dialog', async () => {
    const rows = [
      operation({ id: 5, expression: '(7 + 5) * 2 - 4 / 2', result: '22' }),
      operation({ id: 4, expression: '5 - -2', result: '7' }),
    ]
    const { user } = await renderHistory('/history', () => jsonResponse(pageBody(rows)))

    const cells = within(await table()).getAllByRole('row')
    expect(cells[1]).toHaveTextContent('(7 + 5) × 2 − 4 ÷ 2')
    // A unary minus stays a hyphen.
    expect(cells[2]).toHaveTextContent('5 − -2')
    await user.click(screen.getByRole('button', { name: 'Delete (7 + 5) × 2 − 4 ÷ 2 = 22' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete operation?' })
    expect(dialog).toHaveTextContent('(7 + 5) × 2 − 4 ÷ 2 = 22')
  })

  it('shows the empty states', async () => {
    await renderHistory('/history', () => jsonResponse(pageBody([])))
    expect(await screen.findByText('No operations yet.')).toBeInTheDocument()
  })

  it('shows the filtered empty state', async () => {
    await renderHistory('/history?date=2026-12-01', () => jsonResponse(pageBody([])))
    expect(await screen.findByText('No operations in this date range.')).toBeInTheDocument()
  })

  it('next page and rows per page send new requests', async () => {
    const { fetchFn, user } = await renderHistory('/history', (_init, url) => {
      const page = Number(url.searchParams.get('page'))
      const pageSize = Number(url.searchParams.get('page_size'))
      return jsonResponse(pageBody(ROWS, { count: 37, page, pageSize }))
    })
    await table()

    await user.click(screen.getByRole('button', { name: /next page/i }))
    await waitFor(() => expect(lastQuery(fetchFn)?.get('page')).toBe('2'))
    expect(await screen.findByText(/11–20 of 37/)).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: /rows per page/i }))
    await user.click(await screen.findByRole('option', { name: '25' }))
    await waitFor(() => expect(lastQuery(fetchFn)?.get('page_size')).toBe('25'))
    expect(lastQuery(fetchFn)?.get('page')).toBe('1')
  })

  it('reads page and page size from the URL, and a 404 "Invalid page." resets to page 1', async () => {
    const { fetchFn } = await renderHistory('/history?page=5&page_size=50', (_init, url) =>
      url.searchParams.get('page') === '5'
        ? detailResponse(404, 'Invalid page.')
        : jsonResponse(pageBody(ROWS, { pageSize: 50 })),
    )
    await table()
    const pages = queriesTo(fetchFn, OPERATIONS).map((q) => [q.get('page'), q.get('page_size')])
    expect(pages).toEqual([
      ['5', '50'],
      ['1', '50'],
    ])
  })

  it('a load error shows Retry, which loads again', async () => {
    let up = false
    await renderHistory('/history', () => {
      if (!up) throw new TypeError('Failed to fetch')
      return jsonResponse(pageBody(ROWS))
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i)
    up = true
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await table()).toBeInTheDocument()
  })

  it('shows a backend filter error inline', async () => {
    await renderHistory('/history?date=2026-12-01', () =>
      jsonResponse({ to: ['Include a timezone offset.'] }, 400),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Include a timezone offset.')
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })
})

describe('HistoryPage: date filter', () => {
  const list: ListHandler = () => jsonResponse(pageBody(ROWS))

  it('defaults to one date-only "Date" field; the checkbox switches to From/To and back', async () => {
    const { user } = await renderHistory('/history', list)
    const checkbox = screen.getByRole('checkbox', { name: 'Date range' })
    expect(checkbox).not.toBeChecked()
    expect(screen.getByLabelText('Date')).toHaveAttribute('type', 'date')
    expect(screen.getByLabelText('Date')).toHaveAttribute('max')
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument()

    setDate('Date', '2026-12-10')
    await user.click(checkbox)
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-10')
    expect(screen.getByLabelText('To')).toHaveAttribute('type', 'date')
    expect(screen.queryByLabelText('Date')).not.toBeInTheDocument()

    setDate('From', '2026-12-08')
    await user.click(checkbox)
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-08')
  })

  it('a single date sends that local day as from/to', async () => {
    const { fetchFn, user } = await renderHistory('/history?page=3', list)
    await table()
    setDate('Date', '2026-12-14')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    await waitFor(() => expect(lastQuery(fetchFn)?.has('from')).toBe(true))
    const query = lastQuery(fetchFn)
    const bounds = expectedBounds('2026-12-14', '2026-12-14')
    expect(query?.get('from')).toBe(bounds.from)
    expect(query?.get('to')).toBe(bounds.to)
    expect(query?.get('page')).toBe('1')
  })

  it('a range sends the day after "To" as the exclusive end', async () => {
    const { fetchFn, user } = await renderHistory('/history', list)
    await user.click(screen.getByRole('checkbox', { name: 'Date range' }))
    setDate('From', '2026-12-01')
    setDate('To', '2026-12-14')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    await waitFor(() => expect(lastQuery(fetchFn)?.has('from')).toBe(true))
    const bounds = expectedBounds('2026-12-01', '2026-12-14')
    expect(lastQuery(fetchFn)?.get('from')).toBe(bounds.from)
    expect(lastQuery(fetchFn)?.get('to')).toBe(bounds.to)
  })

  it('reports invalid input inline and sends no request', async () => {
    const { fetchFn, user } = await renderHistory('/history', list)
    await table()
    const apply = screen.getByRole('button', { name: 'Apply' })

    await user.click(apply)
    expect(screen.getByLabelText('Date')).toHaveAccessibleDescription('Choose a date.')
    expect(screen.getByLabelText('Date')).toHaveFocus()

    await user.click(screen.getByRole('checkbox', { name: 'Date range' }))
    setDate('From', '2026-12-01')
    await user.click(apply)
    expect(screen.getByLabelText('To')).toHaveAccessibleDescription('Choose both dates.')

    setDate('To', '2026-11-30')
    await user.click(apply)
    expect(screen.getByLabelText('To')).toHaveAccessibleDescription('From must be on or before To.')
    expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(1)
  })

  it('restores the mode from the URL; Clear removes the filter and unchecks the box', async () => {
    const { fetchFn, user } = await renderHistory('/history?from=2026-12-01&to=2026-12-14', list)
    await table()
    expect(screen.getByRole('checkbox', { name: 'Date range' })).toBeChecked()
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-01')
    expect(screen.getByLabelText('To')).toHaveValue('2026-12-14')
    expect(lastQuery(fetchFn)?.get('to')).toBe(expectedBounds('2026-12-01', '2026-12-14').to)

    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(lastQuery(fetchFn)?.has('from')).toBe(false))
    expect(screen.getByRole('checkbox', { name: 'Date range' })).not.toBeChecked()
    expect(screen.getByLabelText('Date')).toHaveValue('')
  })

  it('restores a single date from the URL and ignores an invalid one', async () => {
    const { fetchFn } = await renderHistory('/history?date=2026-12-14', list)
    await table()
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-14')
    expect(lastQuery(fetchFn)?.get('from')).toBe(expectedBounds('2026-12-14', '2026-12-14').from)
  })

  it('ignores an invalid date in the URL', async () => {
    const { fetchFn } = await renderHistory('/history?date=2026-02-30', list)
    await table()
    expect(screen.getByLabelText('Date')).toHaveValue('')
    expect(lastQuery(fetchFn)?.has('from')).toBe(false)
  })

  it('applies two dates back to back while the first request is still loading', async () => {
    const slow: ListHandler = () =>
      new Promise((resolve) => setTimeout(() => resolve(jsonResponse(pageBody([]))), 150))
    const { fetchFn, user } = await renderHistory('/history', slow)
    setDate('Date', '2026-12-14')
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    setDate('Date', '2020-01-01')
    expect(screen.getByLabelText('Date')).toHaveValue('2020-01-01')
    await user.click(screen.getByRole('button', { name: 'Apply' }))

    const bounds = expectedBounds('2020-01-01', '2020-01-01')
    await waitFor(() => expect(lastQuery(fetchFn)?.get('from')).toBe(bounds.from))
    expect(await screen.findByText('No operations in this date range.')).toBeInTheDocument()
    expect(screen.getByLabelText('Date')).toHaveValue('2020-01-01')
  })

  it('follows the URL when it changes from outside the form', async () => {
    const { fetchFn, user } = await renderHistory('/history?date=2026-12-14', list)
    await table()
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-14')
    const panel = screen.getByRole('navigation', { name: 'Main' })
    await user.click(within(panel).getByRole('link', { name: 'History' }))
    await waitFor(() => expect(lastQuery(fetchFn)?.has('from')).toBe(false))
    expect(screen.getByLabelText('Date')).toHaveValue('')
  })

  it('Apply with an unchanged filter loads again', async () => {
    const { fetchFn, user } = await renderHistory('/history?date=2026-12-14', list)
    await table()
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(2))
  })
})

describe('HistoryPage: delete', () => {
  const DELETE_PATH = '/api/operations/3/'

  it('Cancel closes the dialog without a request and returns focus', async () => {
    const { fetchFn, user } = await renderHistory('/history', () => jsonResponse(pageBody(ROWS)), {
      [DELETE_PATH]: () => new Response(null, { status: 204 }),
    })
    await table()
    const button = screen.getByRole('button', { name: 'Delete 10 ÷ 3 = 3.3333333333' })
    await user.click(button)

    const dialog = await screen.findByRole('dialog', { name: 'Delete operation?' })
    expect(dialog).toHaveTextContent('10 ÷ 3 = 3.3333333333')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(button).toHaveFocus())
    expect(callsTo(fetchFn, DELETE_PATH)).toHaveLength(0)
  })

  it('Escape also cancels', async () => {
    const { fetchFn, user } = await renderHistory('/history', () => jsonResponse(pageBody(ROWS)))
    await table()
    await user.click(screen.getByRole('button', { name: 'Delete 10 ÷ 3 = 3.3333333333' }))
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(callsTo(fetchFn, DELETE_PATH)).toHaveLength(0)
  })

  it('Confirm DELETEs with a CSRF token, shows a snackbar and refetches the page', async () => {
    let deleted = false
    const { fetchFn, user } = await renderHistory(
      '/history',
      () => jsonResponse(pageBody(deleted ? ROWS.slice(1) : ROWS)),
      {
        [DELETE_PATH]: () => {
          deleted = true
          return new Response(null, { status: 204 })
        },
      },
    )
    await table()
    await user.click(screen.getByRole('button', { name: 'Delete 10 ÷ 3 = 3.3333333333' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('Operation deleted.')
    await waitFor(() => expect(screen.queryByText('10 ÷ 3')).not.toBeInTheDocument())
    expect(screen.getByText('2 × 4')).toBeInTheDocument()
    const [, init] = callsTo(fetchFn, DELETE_PATH)[0]
    expect(init?.method).toBe('DELETE')
    expect(init?.headers).toMatchObject({ 'X-CSRFToken': CSRF_TOKEN })
    expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(2)
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 2, name: 'History' })).toHaveFocus(),
    )
  })

  it('disables both buttons and shows Deleting… while the request runs', async () => {
    let answer: (res: Response) => void = () => undefined
    const { user } = await renderHistory('/history', () => jsonResponse(pageBody(ROWS)), {
      [DELETE_PATH]: () => new Promise<Response>((resolve) => (answer = resolve)),
    })
    await table()
    await user.click(screen.getByRole('button', { name: 'Delete 10 ÷ 3 = 3.3333333333' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(await within(dialog).findByRole('button', { name: 'Deleting…' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    answer(new Response(null, { status: 204 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('deleting the last row of a page goes to the previous page', async () => {
    const only = operation({ id: 3 })
    const { fetchFn, user } = await renderHistory(
      '/history?page=2',
      (_init, url) =>
        jsonResponse(
          pageBody(url.searchParams.get('page') === '2' ? [only] : ROWS, {
            count: 11,
            page: Number(url.searchParams.get('page')),
          }),
        ),
      { [DELETE_PATH]: () => new Response(null, { status: 204 }) },
    )
    await table()
    await user.click(screen.getByRole('button', { name: /^Delete 10 ÷ 3/ }))
    await confirmInDialog(user)

    await waitFor(() => expect(lastQuery(fetchFn)?.get('page')).toBe('1'))
  })

  it('treats a 404 as already deleted', async () => {
    const { fetchFn, user } = await renderHistory('/history', () => jsonResponse(pageBody(ROWS)), {
      [DELETE_PATH]: () => detailResponse(404, 'Not found.'),
    })
    await table()
    await user.click(screen.getByRole('button', { name: /^Delete 10 ÷ 3/ }))
    await confirmInDialog(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('Operation deleted.')
    await waitFor(() => expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(2))
  })

  it('a 500 keeps the dialog open with an error and keeps the row', async () => {
    const { fetchFn, user } = await renderHistory('/history', () => jsonResponse(pageBody(ROWS)), {
      [DELETE_PATH]: () => detailResponse(500, 'Server exploded.'),
    })
    await table()
    await user.click(screen.getByRole('button', { name: /^Delete 10 ÷ 3/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/was not deleted/)
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled()
    expect(document.querySelector('.notification')).toHaveTextContent(/was not deleted/)
    expect(screen.getByText('10 ÷ 3')).toBeInTheDocument()
    expect(callsTo(fetchFn, OPERATIONS)).toHaveLength(1)
  })
})
