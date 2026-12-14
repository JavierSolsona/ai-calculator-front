import { test, expect, type Page, type Request, type Route } from '@playwright/test'

// Register, login, home and logout with the backend mocked (contract:
// tasks/register-login/api-contract.md). See auth.live.spec.ts for the real backend.
const HEALTH_OK = { status: 'ok', service: 'ai-calculator-back', version: '1' }
const USER = { id: 1, name: 'Ada Lovelace', email: 'ada@example.com' }
const CSRF_TOKEN = 'e2e-csrf-token'
const PASSWORD = 'Correct-Horse-Battery-42'
const DUPLICATE = 'An account with this email already exists.'

type Handler = (route: Route, request: Request) => Promise<void>

const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
  route.fulfill({ status, json: body, headers })

/** Mocks health and CSRF, plus the given auth endpoints (e.g. `{ login: … }`). */
async function mockBackend(page: Page, handlers: Partial<Record<string, Handler>> = {}) {
  await page.route('**/api/health/', (route) => json(route, 200, HEALTH_OK))
  await page.route('**/api/auth/csrf/', (route) => json(route, 200, { csrfToken: CSRF_TOKEN }))
  for (const name of ['register', 'login', 'logout', 'me']) {
    const handler = handlers[name]
    await page.route(`**/api/auth/${name}/`, (route, request) =>
      handler ? handler(route, request) : route.abort('failed'),
    )
  }
}

const snackbar = (page: Page) => page.locator('.notification')

async function fillRegister(page: Page, name = 'Ada Lovelace', email = 'ada@example.com') {
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
}

async function fillLogin(page: Page) {
  await page.getByLabel('Email').fill(USER.email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
}

test.describe('register (mocked backend)', () => {
  test('invalid input shows inline errors and sends no request', async ({ page }) => {
    let registerCalls = 0
    await mockBackend(page, {
      register: (route) => {
        registerCalls += 1
        return json(route, 201, { user: USER })
      },
    })
    await page.goto('/register')

    await page.getByLabel('Name').fill('ab')
    await page.getByLabel('Email').fill('not-an-email')
    await page.getByLabel('Password').fill('short')
    await page.getByRole('button', { name: 'Create account' }).click()

    await expect(page.getByLabel('Name')).toHaveAccessibleDescription(
      'Name must be at least 3 characters.',
    )
    await expect(page.getByLabel('Email')).toHaveAccessibleDescription(
      'Enter a valid email address.',
    )
    await expect(page.getByLabel('Password')).toHaveAccessibleDescription(
      'Password must be at least 16 characters.',
    )
    expect(registerCalls).toBe(0)
  })

  test('success goes to /login with a message', async ({ page }) => {
    await mockBackend(page, { register: (route) => json(route, 201, { user: USER }) })
    await page.goto('/register')

    const requestPromise = page.waitForRequest('**/api/auth/register/')
    await fillRegister(page)
    const request = await requestPromise

    expect(request.method()).toBe('POST')
    expect(request.postDataJSON()).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: PASSWORD,
    })
    expect(request.headers()['x-csrftoken']).toBe(CSRF_TOKEN)
    await expect(page).toHaveURL(/\/login$/)
    await expect(snackbar(page)).toHaveText(/Account created\. Please log in\./)
  })

  test('duplicate email shows under Email and in the pop-up', async ({ page }) => {
    await mockBackend(page, { register: (route) => json(route, 400, { email: [DUPLICATE] }) })
    await page.goto('/register')

    await fillRegister(page)

    await expect(page.getByLabel('Email')).toHaveAccessibleDescription(DUPLICATE)
    await expect(snackbar(page)).toContainText(DUPLICATE)
    await expect(page).toHaveURL(/\/register$/)
  })
})

test.describe('login and home (mocked backend)', () => {
  test('success shows the name on /home inside the shell', async ({ page }) => {
    await mockBackend(page, {
      login: (route) => json(route, 200, { user: USER }),
      me: (route) => json(route, 200, { user: USER }),
    })
    await page.goto('/login')

    await fillLogin(page)

    await expect(page).toHaveURL(/\/home$/)
    await expect(page.getByRole('heading', { level: 2, name: USER.name })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeVisible()
    await expect(page.getByRole('status')).toHaveText('Connected to ai-calculator-back (API v1)')
  })

  test('401 shows an inline message and a pop-up, and stays on /login', async ({ page }) => {
    await mockBackend(page, {
      login: (route) => json(route, 401, { detail: 'Invalid email or password.' }),
    })
    await page.goto('/login')

    await fillLogin(page)

    await expect(snackbar(page)).toContainText('Invalid email or password.')
    await expect(page.locator('#login-error')).toHaveText('Invalid email or password.')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('a 401 pop-up does not follow the user to /home after a later success', async ({ page }) => {
    let attempts = 0
    await mockBackend(page, {
      login: (route) => {
        attempts += 1
        return attempts === 1
          ? json(route, 401, { detail: 'Invalid email or password.' })
          : json(route, 200, { user: USER })
      },
      me: (route) => json(route, 200, { user: USER }),
    })
    await page.goto('/login')

    await fillLogin(page)
    await expect(snackbar(page)).toContainText('Invalid email or password.')
    await page.getByRole('button', { name: 'Log in' }).click()

    await expect(page).toHaveURL(/\/home$/)
    await expect(page.getByRole('heading', { level: 2, name: USER.name })).toBeVisible()
    await expect(snackbar(page)).toHaveCount(0)
    await expect(page.getByText('Invalid email or password.')).toHaveCount(0)
  })

  test('unreachable backend: pop-up with Retry, which then logs in', async ({ page }) => {
    let backendUp = false
    await mockBackend(page, {
      login: (route) =>
        backendUp ? json(route, 200, { user: USER }) : route.abort('connectionrefused'),
      me: (route) => json(route, 200, { user: USER }),
    })
    await page.goto('/login')

    await fillLogin(page)
    await expect(snackbar(page)).toContainText('Could not reach the server.')

    backendUp = true
    await snackbar(page).getByRole('button', { name: 'Retry' }).click()

    await expect(page).toHaveURL(/\/home$/)
    await expect(page.getByRole('heading', { level: 2, name: USER.name })).toBeVisible()
  })

  // The page is cross-origin to the API, so JS cannot read `Retry-After` unless the backend
  // exposes it (Access-Control-Expose-Headers). The wait then comes from DRF's detail text.
  test('429 shows the wait time and no Retry', async ({ page }) => {
    await mockBackend(page, {
      login: (route) =>
        json(
          route,
          429,
          { detail: 'Request was throttled. Expected available in 30 seconds.' },
          { 'Retry-After': '30' },
        ),
    })
    await page.goto('/login')

    await fillLogin(page)

    await expect(snackbar(page)).toContainText('30 seconds')
    await expect(snackbar(page).getByRole('button', { name: 'Retry' })).toHaveCount(0)
  })

  test('log out returns to /login with a message', async ({ page }) => {
    let logoutToken: string | undefined
    await mockBackend(page, {
      me: (route) => json(route, 200, { user: USER }),
      logout: (route, request) => {
        logoutToken = request.headers()['x-csrftoken']
        return route.fulfill({ status: 204 })
      },
    })
    await page.goto('/home')

    await page.getByRole('button', { name: 'Log out' }).click()

    await expect(page).toHaveURL(/\/login$/)
    await expect(snackbar(page)).toContainText('You have been logged out.')
    expect(logoutToken).toBe(CSRF_TOKEN)
  })

  test('/home without a session redirects to /login', async ({ page }) => {
    await mockBackend(page, {
      me: (route) => json(route, 401, { detail: 'Authentication credentials were not provided.' }),
    })
    await page.goto('/home')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { level: 2, name: 'Log in' })).toBeVisible()
  })

  test('/ redirects to /login with no console errors and only the health call', async ({
    page,
  }) => {
    const errors: string[] = []
    const apiPaths: string[] = []
    page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('request', (req) => {
      const { pathname } = new URL(req.url())
      if (pathname.startsWith('/api/')) apiPaths.push(pathname)
    })
    await mockBackend(page)
    await page.goto('/')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('status')).toContainText('Connected')
    expect(errors).toEqual([])
    expect(new Set(apiPaths)).toEqual(new Set(['/api/health/']))
  })
})
