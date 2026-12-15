import { test, expect, type Page } from '@playwright/test'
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

const display = (page: Page) => page.getByRole('status')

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
        json(route, 201, {
          operation: operation({ operand_a: '12', operator: '*', operand_b: '3', result: '36' }),
        }),
    })
    await page.goto('/calculator')

    await press(page, '1', '2', 'Multiply', '3')
    await expect(display(page)).toContainText('12 ×')
    const requestPromise = page.waitForRequest(
      (req) => req.method() === 'POST' && req.url().includes('/api/operations/'),
    )
    await press(page, 'Equals')
    const request = await requestPromise

    expect(request.postDataJSON()).toEqual({ operand_a: '12', operator: '*', operand_b: '3' })
    expect(request.headers()['x-csrftoken']).toBe(CSRF_TOKEN)
    await expect(display(page)).toContainText('12 × 3 =')
    await expect(display(page)).toContainText('36')
    expect(errors).toEqual([])
  })

  test('division by zero shows the backend message inline and in the pop-up', async ({ page }) => {
    await mockLoggedIn(page, {
      create: (route) => json(route, 400, { operand_b: ['Cannot divide by zero.'] }),
    })
    await page.goto('/calculator')

    await press(page, '8', 'Divide', '0', 'Equals')

    await expect(page.locator('#calc-error')).toHaveText('Cannot divide by zero.')
    await expect(snackbar(page)).toContainText('Cannot divide by zero.')
    // The operands stay so the user can correct them.
    await expect(display(page)).toContainText('8 ÷')
  })

  test('unreachable backend: "not saved" and Retry, which then succeeds', async ({ page }) => {
    let up = false
    await mockLoggedIn(page, {
      create: (route) =>
        up
          ? json(route, 201, {
              operation: operation({ operand_a: '7', operator: '+', operand_b: '5', result: '12' }),
            })
          : route.abort('connectionrefused'),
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
