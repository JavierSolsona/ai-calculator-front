import { test, expect, type Page } from '@playwright/test'

// Real backend (no mocks): the full register → login → calculator → logout flow, with the real
// session cookie, CSRF and CORS. Requires the Django backend on http://127.0.0.1:8000
// (Playwright points the dev server at it; see playwright.config.ts).
// Creates one user per run in the dev database and never deletes it. Each run makes 2 register
// calls and 1 login call, which count against the backend's per-IP throttle.
const PASSWORD = 'Live-E2E-Password-Strong-91'

const snackbar = (page: Page) => page.locator('.notification')

async function register(page: Page, email: string) {
  await page.goto('/register')
  await page.getByLabel('Name').fill('E2E User')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
}

/**
 * Fails fast, with a clear message, when the session cookie cannot work: the page and the API
 * must share a host name (SameSite=Lax), e.g. a reused dev server started with another
 * VITE_API_BASE_URL. Otherwise the test would only time out later on a URL assertion.
 */
async function expectCookiesReachApi(page: Page) {
  await page.goto('/login')
  // Read the base URL the running app really uses (Vite dev serves the module source).
  const clientModule = '/src/api/client.ts'
  const apiBase = await page.evaluate(async (path) => {
    const mod = (await import(/* @vite-ignore */ path)) as { API_BASE_URL: string }
    return mod.API_BASE_URL
  }, clientModule)
  const pageHost = new URL(page.url()).hostname
  const apiHost = new URL(apiBase).hostname
  expect(
    apiHost,
    `The page runs on ${pageHost} but the app calls the API at ${apiBase}. The SameSite=Lax ` +
      'cookies will not be sent. Stop the running dev server (or restart it with a matching ' +
      'VITE_API_BASE_URL) and run the live tests again.',
  ).toBe(pageHost)

  const result = await page.evaluate(async (base) => {
    try {
      await fetch(`${base}/api/auth/csrf/`, { credentials: 'include' })
    } catch (err) {
      return `request failed (${String(err)})`
    }
    return document.cookie.split('; ').some((c) => c.startsWith('csrftoken='))
      ? 'ok'
      : 'no csrftoken cookie visible to the page'
  }, apiBase)
  expect(
    result,
    `GET ${apiBase}/api/auth/csrf/: ${result}. Check that the backend runs on that address ` +
      'and allows this origin (CORS).',
  ).toBe('ok')
}

test('a logged-out visit to /login logs no console errors', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/login')
  await expect(page.getByRole('heading', { level: 2, name: 'Log in' })).toBeVisible({
    timeout: 10_000,
  })
  // GET /api/auth/session/ answers 200 when logged out, so there is no 401 to log.
  expect(errors).toEqual([])
})

test('register, log in, reload, log out, and reject a duplicate email', async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`

  await expectCookiesReachApi(page)

  await register(page, email)
  await expect(page).toHaveURL(/\/login$/, { timeout: 10_000 })
  await expect(snackbar(page)).toContainText('Account created. Please log in.')

  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/calculator$/, { timeout: 10_000 })
  const panel = page.getByRole('navigation', { name: 'Main' })
  const name = panel.getByText('E2E User')
  await expect(name).toBeVisible()

  // The session cookie survives a reload.
  await page.reload()
  await expect(name).toBeVisible({ timeout: 10_000 })

  // Logged in, the guest pages send the user to the calculator.
  for (const path of ['/login', '/register']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/calculator$/, { timeout: 10_000 })
  }

  await panel.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(snackbar(page)).toContainText('You have been logged out.')

  await page.goto('/calculator')
  await expect(page).toHaveURL(/\/login$/, { timeout: 10_000 })

  await register(page, email)
  await expect(page.getByLabel('Email')).toHaveAccessibleDescription(
    'An account with this email already exists.',
  )
  await expect(snackbar(page)).toContainText('An account with this email already exists.')
})
