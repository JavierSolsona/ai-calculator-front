import { test, expect } from '@playwright/test'
import { json, mockLoggedIn, mockSession, operation, pageBody, USER } from './mocks'

// Regression tests for reported bugs B2 (timeout), B3 (response shape), B6 (focus after Retry),
// now on the History load (GET /api/operations/) and the session check (GET session/).

test.describe('B2: hung backend', () => {
  test('History times out and offers Retry instead of loading forever', async ({ page }) => {
    await page.clock.install()
    await mockLoggedIn(page, {
      list: async () => {
        // Never answers: the request stays pending.
      },
    })
    await page.goto('/history')
    await expect(page.getByText('Loading operations…')).toBeVisible()

    await page.clock.runFor(10_000)

    await expect(page.getByRole('alert')).toHaveText(/could not reach the server/i)
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  })

  test('a hung session check on a protected page times out with Retry', async ({ page }) => {
    await page.clock.install()
    await page.route('**/api/auth/session/', () => {
      // Never answers.
    })
    await page.goto('/calculator')
    await expect(page.getByText(/loading your account/i)).toBeVisible()

    await page.clock.runFor(10_000)

    await expect(page.getByRole('alert')).toHaveText(/could not reach the server/i)
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  })
})

test.describe('B3: unexpected 200 responses', () => {
  test('History JSON with the wrong shape is reported, not shown as rows', async ({ page }) => {
    await mockLoggedIn(page, { list: (route) => json(route, 200, { results: [] }) })
    await page.goto('/history')

    await expect(page.getByRole('alert')).toHaveText(/unexpected response/i)
    await expect(page.getByRole('table')).toHaveCount(0)
  })

  test('History HTML body with status 200 is an unexpected response', async ({ page }) => {
    await mockLoggedIn(page, {
      list: (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><div id="root"></div>',
        }),
    })
    await page.goto('/history')

    await expect(page.getByRole('alert')).toHaveText(/unexpected response/i)
  })

  test('a malformed session answer on a protected page is an error, not a login', async ({
    page,
  }) => {
    await page.route('**/api/auth/session/', (route) =>
      json(route, 200, { authenticated: true, user: null }),
    )
    await page.goto('/calculator')

    await expect(page.getByRole('alert')).toHaveText(/unexpected response/i)
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
  })
})

test.describe('B6: focus after keyboard Retry', () => {
  test('History: focus moves to the page heading when the retry succeeds', async ({ page }) => {
    let backendUp = false
    await mockLoggedIn(page, {
      list: (route) =>
        backendUp ? json(route, 200, pageBody([operation()])) : route.abort('connectionrefused'),
    })
    await page.goto('/history')
    const retry = page.getByRole('button', { name: 'Retry' })
    await retry.focus()

    backendUp = true
    await page.keyboard.press('Enter')

    await expect(page.getByRole('table', { name: 'Operations' })).toBeVisible()
    // The focused Retry button went away; focus is not lost to <body>.
    await expect(page.getByRole('heading', { level: 2, name: 'History' })).toBeFocused()
  })

  test('History: focus returns to Retry when the retry fails again', async ({ page }) => {
    await mockLoggedIn(page, { list: (route) => route.abort('connectionrefused') })
    await page.goto('/history')
    const retry = page.getByRole('button', { name: 'Retry' })
    await retry.focus()

    await page.keyboard.press('Enter')

    await expect(page.getByRole('alert')).toBeVisible()
    await expect(retry).toBeFocused()
  })

  test('session check: focus returns to Retry when it fails again', async ({ page }) => {
    await mockSession(page, USER)
    await page.route('**/api/auth/session/', (route) => route.abort('connectionrefused'))
    await page.goto('/calculator')
    const retry = page.getByRole('button', { name: 'Retry' })
    await retry.focus()

    await page.keyboard.press('Enter')

    await expect(page.getByRole('alert')).toBeVisible()
    await expect(retry).toBeFocused()
  })
})
