import { test, expect, type Page, type Request } from '@playwright/test'
import {
  collectErrors,
  CSRF_TOKEN,
  type Handler,
  json,
  mockLoggedIn,
  operation,
  type Operation,
  pageBody,
  snackbar,
} from './mocks'

const ROWS = [
  operation({ id: 3, expression: '10 / 3', result: '3.3333333333' }),
  operation({ id: 2, expression: '2 * 4', result: '8' }),
]

/** Mocks a list endpoint serving `rows()` and records each request's query. */
async function mockList(page: Page, rows: () => Operation[], remove?: Handler) {
  const queries: URLSearchParams[] = []
  await mockLoggedIn(page, {
    remove,
    list: (route, request) => {
      const query = new URL(request.url()).searchParams
      queries.push(query)
      const current = rows()
      const pageSize = Number(query.get('page_size') ?? 10)
      return json(
        route,
        200,
        pageBody(current, { count: current.length, page: Number(query.get('page')), pageSize }),
      )
    },
  })
  return queries
}

/** Local-day bounds the page must send, computed in the browser's time zone. */
function bounds(page: Page, fromDate: string, toDate: string) {
  return page.evaluate(
    ([from, to]) => {
      const pad = (n: number) => String(n).padStart(2, '0')
      const iso = (d: Date) => {
        const off = -d.getTimezoneOffset()
        const abs = Math.abs(off)
        return (
          `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T00:00:00` +
          `${off >= 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
        )
      }
      const [fy, fm, fd] = from.split('-').map(Number)
      const [ty, tm, td] = to.split('-').map(Number)
      return { from: iso(new Date(fy, fm - 1, fd)), to: iso(new Date(ty, tm - 1, td + 1)) }
    },
    [fromDate, toDate],
  )
}

const table = (page: Page) => page.getByRole('table', { name: 'Operations' })
// Exact labels: "To" alone would also match "Go to next page".
const fromField = (page: Page) => page.getByLabel('From', { exact: true })
const toField = (page: Page) => page.getByLabel('To', { exact: true })

test.describe('history (mocked backend)', () => {
  test('renders the table of operations', async ({ page }) => {
    const errors = collectErrors(page)
    await mockList(page, () => ROWS)
    await page.goto('/history')

    const rows = table(page).getByRole('row')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toHaveText(/Date\s*Operation\s*Result\s*Actions/)
    await expect(rows.nth(1)).toContainText('10 ÷ 3')
    await expect(rows.nth(1)).toContainText('3.3333333333')
    await expect(rows.nth(2)).toContainText('2 × 4')
    expect(errors).toEqual([])
  })

  test('shows multi-operation expressions in the table, Delete label and dialog', async ({
    page,
  }) => {
    await mockList(page, () => [
      operation({ id: 5, expression: '(7 + 5) * 2 - 4 / 2', result: '22' }),
      operation({ id: 4, expression: '-3 + 2', result: '-1' }),
    ])
    await page.goto('/history')

    const rows = table(page).getByRole('row')
    await expect(rows.nth(1)).toContainText('(7 + 5) × 2 − 4 ÷ 2')
    await expect(rows.nth(2)).toContainText('-3 + 2')
    await page.getByRole('button', { name: 'Delete (7 + 5) × 2 − 4 ÷ 2 = 22' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete operation?' })
    await expect(dialog).toContainText('(7 + 5) × 2 − 4 ÷ 2 = 22')
  })

  test('next page and rows per page send page and page_size', async ({ page }) => {
    const many = Array.from({ length: 37 }, (_, i) => operation({ id: 100 - i }))
    const queries = await mockList(page, () => many)
    await page.goto('/history')
    await expect(page.getByText('1–10 of 37')).toBeVisible()

    await page.getByRole('button', { name: /next page/i }).click()
    await expect(page).toHaveURL(/page=2/)
    await expect.poll(() => queries.at(-1)?.get('page')).toBe('2')

    await page.getByRole('combobox', { name: /rows per page/i }).click()
    await page.getByRole('option', { name: '25' }).click()
    await expect.poll(() => queries.at(-1)?.get('page_size')).toBe('25')
    expect(queries.at(-1)?.get('page')).toBe('1')
  })

  test('single date filter (checkbox off) sends one local day', async ({ page }) => {
    const queries = await mockList(page, () => ROWS)
    await page.goto('/history')
    await expect(page.getByRole('checkbox', { name: 'Date range' })).not.toBeChecked()
    const date = page.getByLabel('Date', { exact: true })
    await expect(date).toHaveAttribute('type', 'date')

    await date.fill('2026-12-14')
    await page.getByRole('button', { name: 'Apply' }).click()

    await expect(page).toHaveURL(/date=2026-12-14/)
    const expected = await bounds(page, '2026-12-14', '2026-12-14')
    await expect.poll(() => queries.at(-1)?.get('from')).toBe(expected.from)
    expect(queries.at(-1)?.get('to')).toBe(expected.to)
  })

  test('a second date applied while the first is loading is not lost', async ({ page }) => {
    const queries: URLSearchParams[] = []
    await mockLoggedIn(page, {
      list: async (route, request) => {
        const query = new URL(request.url()).searchParams
        queries.push(query)
        await new Promise((resolve) => setTimeout(resolve, 300))
        const rows = query.get('from')?.startsWith('2020-') ? [] : ROWS
        await json(route, 200, pageBody(rows, { count: rows.length }))
      },
    })
    await page.goto('/history')
    await expect(table(page).getByRole('row')).toHaveCount(3)

    const date = page.getByLabel('Date', { exact: true })
    await date.fill('2026-12-14')
    await page.getByRole('button', { name: 'Apply' }).click()
    await date.fill('2020-01-01')
    await page.getByRole('button', { name: 'Apply' }).click()

    await expect(page).toHaveURL(/date=2020-01-01/)
    await expect(date).toHaveValue('2020-01-01')
    await expect(page.getByText('No operations in this date range.')).toBeVisible()
    const expected = await bounds(page, '2020-01-01', '2020-01-01')
    expect(queries.at(-1)?.get('from')).toBe(expected.from)
  })

  test('"Date range" shows From and To and sends the range', async ({ page }) => {
    const queries = await mockList(page, () => ROWS)
    await page.goto('/history')

    await page.getByRole('checkbox', { name: 'Date range' }).check()
    const from = fromField(page)
    const to = toField(page)
    await expect(from).toHaveAttribute('type', 'date')
    await expect(to).toHaveAttribute('type', 'date')
    await expect(page.getByLabel('Date', { exact: true })).toHaveCount(0)

    await from.fill('2026-12-01')
    await to.fill('2026-12-14')
    await page.getByRole('button', { name: 'Apply' }).click()

    await expect(page).toHaveURL(/from=2026-12-01&to=2026-12-14/)
    const expected = await bounds(page, '2026-12-01', '2026-12-14')
    await expect.poll(() => queries.at(-1)?.get('from')).toBe(expected.from)
    expect(queries.at(-1)?.get('to')).toBe(expected.to)

    // Reload keeps the mode and the values.
    await page.reload()
    await expect(page.getByRole('checkbox', { name: 'Date range' })).toBeChecked()
    await expect(fromField(page)).toHaveValue('2026-12-01')
  })

  test('From after To shows an inline error and sends no request', async ({ page }) => {
    const queries = await mockList(page, () => ROWS)
    await page.goto('/history')
    await expect(table(page)).toBeVisible()
    const requestsBefore = queries.length

    await page.getByRole('checkbox', { name: 'Date range' }).check()
    await fromField(page).fill('2026-12-14')
    await toField(page).fill('2026-12-01')
    await page.getByRole('button', { name: 'Apply' }).click()

    await expect(toField(page)).toHaveAccessibleDescription('From must be on or before To.')
    expect(queries).toHaveLength(requestsBefore)
  })

  test('empty states', async ({ page }) => {
    await mockList(page, () => [])
    await page.goto('/history')
    await expect(page.getByText('No operations yet.')).toBeVisible()

    await page.goto('/history?date=2026-12-01')
    await expect(page.getByText('No operations in this date range.')).toBeVisible()
  })

  test('delete: Cancel sends nothing; Confirm DELETEs, then the row is gone', async ({ page }) => {
    let rows = ROWS
    const deletes: Request[] = []
    const queries = await mockList(
      page,
      () => rows,
      (route, request) => {
        deletes.push(request)
        rows = ROWS.slice(1)
        return route.fulfill({ status: 204 })
      },
    )
    await page.goto('/history')

    const deleteButton = page.getByRole('button', { name: 'Delete 10 ÷ 3 = 3.3333333333' })
    await deleteButton.click()
    const dialog = page.getByRole('dialog', { name: 'Delete operation?' })
    await expect(dialog).toContainText('10 ÷ 3 = 3.3333333333')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(deleteButton).toBeFocused()
    expect(deletes).toHaveLength(0)

    await deleteButton.click()
    await dialog.getByRole('button', { name: 'Delete' }).click()

    await expect(dialog).toBeHidden()
    await expect(snackbar(page)).toContainText('Operation deleted.')
    await expect(table(page).getByText('10 ÷ 3')).toHaveCount(0)
    await expect(table(page).getByText('2 × 4')).toBeVisible()
    expect(deletes).toHaveLength(1)
    expect(new URL(deletes[0].url()).pathname).toBe('/api/operations/3/')
    expect(deletes[0].method()).toBe('DELETE')
    expect(deletes[0].headers()['x-csrftoken']).toBe(CSRF_TOKEN)
    expect(queries.length).toBeGreaterThanOrEqual(2)
  })

  test('a failed delete keeps the row and shows an error', async ({ page }) => {
    await mockList(
      page,
      () => ROWS,
      (route) => json(route, 500, { detail: 'Server exploded.' }),
    )
    await page.goto('/history')

    await page.getByRole('button', { name: 'Delete 10 ÷ 3 = 3.3333333333' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete operation?' })
    await dialog.getByRole('button', { name: 'Delete' }).click()

    await expect(dialog.getByRole('alert')).toContainText('was not deleted')
    await expect(snackbar(page)).toContainText('was not deleted')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(table(page).getByText('10 ÷ 3')).toBeVisible()
  })
})
