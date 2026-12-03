import { test, expect, type Route } from '@playwright/test'

// Backend is mocked here so the suite runs without Django. See live.spec.ts for the real thing.
const HEALTH_URL = '**/api/health/'
const HEALTH_OK = { status: 'ok', service: 'ai-calculator-back', version: '1' }

const fulfillOk = (route: Route) => route.fulfill({ json: HEALTH_OK })

test.describe('backend status (mocked backend)', () => {
  test('shows the app and a connected backend', async ({ page }) => {
    await page.route(HEALTH_URL, fulfillOk)
    await page.goto('/')

    await expect(page).toHaveTitle('AI Calculator')
    await expect(page.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeVisible()
    await expect(page.getByRole('status')).toHaveText('Connected to ai-calculator-back (API v1)')
  })

  test('calls GET /api/health/ with the trailing slash', async ({ page }) => {
    await page.route(HEALTH_URL, fulfillOk)
    const requestPromise = page.waitForRequest(HEALTH_URL)
    await page.goto('/')

    const request = await requestPromise
    expect(request.method()).toBe('GET')
    expect(new URL(request.url()).pathname).toBe('/api/health/')
  })

  test('shows "backend unavailable" and recovers on retry', async ({ page }) => {
    // Fail until Retry is clicked (dev StrictMode fires the initial request twice).
    let backendUp = false
    await page.route(HEALTH_URL, (route) =>
      backendUp ? fulfillOk(route) : route.abort('connectionrefused'),
    )
    await page.goto('/')

    await expect(page.getByRole('alert')).toHaveText(/backend unavailable/i)
    backendUp = true
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('status')).toContainText('ai-calculator-back')
  })

  test('shows the HTTP status on an HTML error page', async ({ page }) => {
    await page.route(HEALTH_URL, (route) =>
      route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not Found</h1>' }),
    )
    await page.goto('/')

    await expect(page.getByRole('alert')).toHaveText('Backend responded with status 404.')
  })

  test('has no console errors on a healthy load', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
    page.on('pageerror', (err) => errors.push(err.message))
    await page.route(HEALTH_URL, fulfillOk)
    await page.goto('/')

    await expect(page.getByRole('status')).toContainText('Connected')
    expect(errors).toEqual([])
  })
})
