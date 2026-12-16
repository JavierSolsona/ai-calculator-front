import { test, expect, type Page, type Request, type Route } from '@playwright/test'
import {
  collectErrors,
  CSRF_TOKEN,
  json,
  mockLoggedIn,
  mockSession,
  operation,
  pageBody,
  snackbar,
  USER,
} from './mocks'

/** Presses calculator keys by accessible name. */
async function press(page: Page, ...names: string[]) {
  for (const name of names) await page.getByRole('button', { name, exact: true }).click()
}

/** The display `<output>` (the hint line under it is a second `status` region). */
const display = (page: Page) => page.locator('output.calc__display')
const hint = (page: Page) => page.locator('#calc-hint')

/** POSTs to /api/operations/ the page makes, as parsed bodies. */
function collectPosts(page: Page): unknown[] {
  const bodies: unknown[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/operations/') {
      bodies.push(req.postDataJSON())
    }
  })
  return bodies
}

/** Answers the POST echoing the sent expression with `result`. */
const echo = (result: string) => (route: Route, request: Request) => {
  const { expression } = request.postDataJSON() as { expression: string }
  return json(route, 201, { operation: operation({ expression, result }) })
}

test.describe('calculator (mocked backend)', () => {
  test('after login the user lands on /calculator with the side panel', async ({ page }) => {
    let loggedIn = false
    await mockSession(page, () => (loggedIn ? USER : null))
    await page.route('**/api/auth/login/', (route) => {
      loggedIn = true
      return json(route, 200, { user: USER })
    })
    await page.goto('/login')

    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password').fill('Correct-Horse-Battery-42')
    await page.getByRole('button', { name: 'Log in' }).click()

    await expect(page).toHaveURL(/\/calculator$/)
    const panel = page.getByRole('navigation', { name: 'Main' })
    await expect(panel.getByRole('link', { name: 'Calculator' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(panel.getByRole('link', { name: 'History' })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Log out' })).toBeVisible()
    await expect(panel.getByText(USER.name)).toBeVisible()
  })

  test('12 × 3 POSTs the operation with a CSRF token and shows the result', async ({ page }) => {
    const errors = collectErrors(page)
    await mockLoggedIn(page, {
      create: (route) =>
        json(route, 201, { operation: operation({ expression: '12 * 3', result: '36' }) }),
    })
    await page.goto('/calculator')

    await press(page, '1', '2', 'Multiply', '3')
    await expect(display(page)).toContainText('12 ×')
    const requestPromise = page.waitForRequest(
      (req) => req.method() === 'POST' && req.url().includes('/api/operations/'),
    )
    await press(page, 'Equals')
    const request = await requestPromise

    expect(request.postDataJSON()).toEqual({ expression: '12 * 3' })
    expect(request.headers()['x-csrftoken']).toBe(CSRF_TOKEN)
    await expect(display(page)).toContainText('12 × 3 =')
    await expect(display(page)).toContainText('36')
    expect(errors).toEqual([])
  })

  test('( 7 + 5 ) × 2 − 4 ÷ 2 POSTs the 5-number expression and shows the result', async ({
    page,
  }) => {
    const errors = collectErrors(page)
    await mockLoggedIn(page, { create: echo('22') })
    await page.goto('/calculator')

    await press(page, 'Open parenthesis', '7', 'Add', '5', 'Close parenthesis', 'Multiply', '2')
    await press(page, 'Subtract', '4', 'Divide', '2')
    await expect(display(page)).toContainText('(7 + 5) × 2 − 4 ÷')
    const requestPromise = page.waitForRequest(
      (req) => req.method() === 'POST' && req.url().includes('/api/operations/'),
    )
    await press(page, 'Equals')
    const request = await requestPromise

    expect(request.postDataJSON()).toEqual({ expression: '(7 + 5) * 2 - 4 / 2' })
    expect(request.headers()['x-csrftoken']).toBe(CSRF_TOKEN)
    await expect(display(page).locator('.calc__expression')).toHaveText('(7 + 5) × 2 − 4 ÷ 2 =')
    await expect(display(page).locator('.calc__value')).toHaveText('22')
    expect(errors).toEqual([])
  })

  test('after 5 numbers the next operator is blocked with a hint', async ({ page }) => {
    await mockLoggedIn(page, { create: echo('15') })
    const posts = collectPosts(page)
    await page.goto('/calculator')

    await press(page, '1', 'Add', '2', 'Add', '3', 'Add', '4', 'Add', '5', 'Add')
    await expect(hint(page)).toHaveText('Up to 5 numbers.')
    await expect(display(page).locator('.calc__expression')).toHaveText('1 + 2 + 3 + 4 +')
    await expect(display(page).locator('.calc__value')).toHaveText('5')
    // A hint, not an error.
    await expect(page.locator('#calc-error')).toHaveCount(0)
    await expect(snackbar(page)).toHaveCount(0)

    await press(page, 'Equals')
    await expect(display(page)).toContainText('1 + 2 + 3 + 4 + 5 =')
    await expect(hint(page)).toBeEmpty()
    expect(posts).toEqual([{ expression: '1 + 2 + 3 + 4 + 5' }])
  })

  test('= with unclosed parentheses shows a hint and sends nothing', async ({ page }) => {
    await mockLoggedIn(page, { create: echo('20') })
    const posts = collectPosts(page)
    await page.goto('/calculator')

    await press(page, 'Open parenthesis', '2', 'Add', '3', 'Equals')
    await expect(hint(page)).toHaveText('Close all parentheses.')
    await expect(page.locator('#calc-error')).toHaveCount(0)
    expect(posts).toEqual([])

    await press(page, 'Close parenthesis')
    await expect(hint(page)).toBeEmpty()
    await press(page, 'Multiply', '4', 'Equals')
    await expect(display(page)).toContainText('(2 + 3) × 4 =')
    await expect(display(page)).toContainText('20')
    expect(posts).toEqual([{ expression: '(2 + 3) * 4' }])
  })

  test('a 400 expression error is shown inline and in the pop-up', async ({ page }) => {
    await mockLoggedIn(page, {
      create: (route) => json(route, 400, { expression: ['Use at most 5 numbers.'] }),
    })
    await page.goto('/calculator')

    await press(page, '1', 'Add', '2', 'Equals')

    await expect(page.locator('#calc-error')).toHaveText('Use at most 5 numbers.')
    await expect(snackbar(page)).toContainText('Use at most 5 numbers.')
  })

  test('division by zero shows the backend message inline and in the pop-up', async ({ page }) => {
    await mockLoggedIn(page, {
      create: (route) => json(route, 400, { expression: ['Cannot divide by zero.'] }),
    })
    const posts = collectPosts(page)
    await page.goto('/calculator')

    await press(page, '8', 'Divide', 'Open parenthesis', '2', 'Subtract', '2', 'Close parenthesis')
    await press(page, 'Equals')

    await expect(page.locator('#calc-error')).toHaveText('Cannot divide by zero.')
    await expect(snackbar(page)).toContainText('Cannot divide by zero.')
    // The expression stays so the user can correct it.
    await expect(display(page)).toContainText('8 ÷ (2 − 2)')
    expect(posts).toEqual([{ expression: '8 / (2 - 2)' }])
  })

  test('unreachable backend: "not saved" and Retry, which then succeeds', async ({ page }) => {
    let up = false
    await mockLoggedIn(page, {
      create: (route, request) =>
        up ? echo('12')(route, request) : route.abort('connectionrefused'),
    })
    await page.goto('/calculator')

    await press(page, '7', 'Add', '5', 'Equals')
    await expect(page.locator('#calc-error')).toContainText('The operation was not saved.')
    await expect(snackbar(page)).toContainText('Could not reach the server.')

    up = true
    await snackbar(page).getByRole('button', { name: 'Retry' }).click()

    await expect(display(page)).toContainText('7 + 5 =')
    await expect(display(page)).toContainText('12')
    await expect(page.locator('#calc-error')).toHaveCount(0)
  })

  test('the panel links move between Calculator and History', async ({ page }) => {
    await mockLoggedIn(page, { list: (route) => json(route, 200, pageBody([operation()])) })
    await page.goto('/calculator')
    const panel = page.getByRole('navigation', { name: 'Main' })

    await panel.getByRole('link', { name: 'History' }).click()
    await expect(page).toHaveURL(/\/history$/)
    await expect(page.getByRole('heading', { level: 2, name: 'History' })).toBeVisible()
    await expect(panel.getByRole('link', { name: 'History' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await panel.getByRole('link', { name: 'Calculator' }).click()
    await expect(page).toHaveURL(/\/calculator$/)
    await expect(page.getByRole('heading', { level: 2, name: 'Calculator' })).toBeVisible()
  })

  for (const path of ['/login', '/register']) {
    test(`a logged-in user visiting ${path} goes to /calculator`, async ({ page }) => {
      await mockLoggedIn(page)
      await page.goto(path)
      await expect(page).toHaveURL(/\/calculator$/)
      await expect(page.getByRole('heading', { level: 2, name: 'Calculator' })).toBeVisible()
    })
  }
})
