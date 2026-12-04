import { test, expect, type Route } from '@playwright/test'

// Regression tests for reported bugs B2 (timeout), B3 (response shape), B6 (focus after Retry).
const HEALTH_URL = '**/api/health/'
const HEALTH_OK = { status: 'ok', service: 'ai-calculator-back', version: '1' }
const fulfillOk = (route: Route) => route.fulfill({ json: HEALTH_OK })

test.describe('B2: hung backend', () => {
  test('times out and offers Retry instead of loading forever', async ({ page }) => {
    await page.clock.install()
    await page.route(HEALTH_URL, () => {
      // Never answers: the request stays pending.
    })
    await page.goto('/')
    await expect(page.getByText(/checking backend/i)).toBeVisible()

    await page.clock.runFor(10_000)

    await expect(page.getByRole('alert')).toHaveText(/backend unavailable/i)
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  })
})

test.describe('B3: unexpected 200 responses', () => {
  test('JSON with the wrong shape is not shown as connected', async ({ page }) => {
    await page.route(HEALTH_URL, (route) => route.fulfill({ json: { status: 'degraded' } }))
    await page.goto('/')

    await expect(page.getByRole('alert')).toHaveText(/unexpected response/i)
    await expect(page.getByRole('status')).not.toContainText('Connected')
  })

  test('HTML body with status 200 is reported as an unexpected response', async ({ page }) => {
    await page.route(HEALTH_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><div id="root"></div>',
      }),
    )
    await page.goto('/')

    await expect(page.getByRole('alert')).toHaveText(/unexpected response/i)
  })
})

test.describe('B6: focus after keyboard Retry', () => {
  test('moves focus to the status card when the retry succeeds', async ({ page }) => {
    let backendUp = false
    await page.route(HEALTH_URL, (route) =>
      backendUp ? fulfillOk(route) : route.abort('connectionrefused'),
    )
    await page.goto('/')
    const retry = page.getByRole('button', { name: 'Retry' })
    await retry.focus()

    backendUp = true
    await page.keyboard.press('Enter')

    await expect(page.getByRole('status')).toContainText('Connected')
    await expect(page.getByRole('region', { name: 'Backend status' })).toBeFocused()
  })

  test('returns focus to Retry when the retry fails again', async ({ page }) => {
    await page.route(HEALTH_URL, (route) => route.abort('connectionrefused'))
    await page.goto('/')
    const retry = page.getByRole('button', { name: 'Retry' })
    await retry.focus()

    await page.keyboard.press('Enter')

    await expect(page.getByRole('alert')).toBeVisible()
    await expect(retry).toBeFocused()
  })
})
