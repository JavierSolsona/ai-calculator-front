import { test, expect, type Page } from '@playwright/test'
import {
  collectApiPaths,
  collectErrors,
  CSRF_TOKEN,
  type Handler,
  json,
  mockSession,
  snackbar,
  USER,
} from './mocks'

// Register, login, the logged-in landing page and logout with the backend mocked (contracts:
// tasks/register-login/api-contract.md, tasks/calculator/api-contract.md). See
// auth.live.spec.ts for the real backend.
const PASSWORD = 'Correct-Horse-Battery-42'
const DUPLICATE = 'An account with this email already exists.'

/**
 * Mocks CSRF and the session check, plus the given auth endpoints (e.g. `{ login: … }`).
 * The session starts as `loggedIn`; a login or logout answer updates it.
 */
async function mockBackend(
  page: Page,
  handlers: Partial<Record<string, Handler>> = {},
  loggedIn = false,
) {
  let user = loggedIn ? USER : null
  await mockSession(page, () => user)
  for (const name of ['register', 'login', 'logout']) {
    const handler = handlers[name]
    await page.route(`**/api/auth/${name}/`, async (route, request) => {
      if (!handler) return route.abort('failed')
      await handler(route, request)
      // The session is only checked again after a successful login (on /calculator), so any
      // login answer can switch it; a failed login stays on /login without a new check.
      if (name === 'login') user = USER
      if (name === 'logout') user = null
    })
  }
  // The calculator page makes no request until "=" is pressed.
  await page.route(/\/api\/operations\//, (route) => route.abort('failed'))
}

const calculatorHeading = (page: Page) =>
  page.getByRole('heading', { level: 2, name: 'Calculator' })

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

test.describe('login and logout (mocked backend)', () => {
  test('success goes to /calculator with the side panel', async ({ page }) => {
    await mockBackend(page, { login: (route) => json(route, 200, { user: USER }) })
    await page.goto('/login')

    await fillLogin(page)

    await expect(page).toHaveURL(/\/calculator$/)
    await expect(calculatorHeading(page)).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeVisible()
    const panel = page.getByRole('navigation', { name: 'Main' })
    await expect(panel.getByText(USER.name)).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Log out' })).toBeVisible()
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

  test('a 401 pop-up does not follow the user to /calculator after a later success', async ({
    page,
  }) => {
    let attempts = 0
    await mockBackend(page, {
      login: (route) => {
        attempts += 1
        return attempts === 1
          ? json(route, 401, { detail: 'Invalid email or password.' })
          : json(route, 200, { user: USER })
      },
    })
    await page.goto('/login')

    await fillLogin(page)
    await expect(snackbar(page)).toContainText('Invalid email or password.')
    await page.getByRole('button', { name: 'Log in' }).click()

    await expect(page).toHaveURL(/\/calculator$/)
    await expect(calculatorHeading(page)).toBeVisible()
    await expect(snackbar(page)).toHaveCount(0)
    await expect(page.getByText('Invalid email or password.')).toHaveCount(0)
  })

  test('unreachable backend: pop-up with Retry, which then logs in', async ({ page }) => {
    let backendUp = false
    await mockBackend(page, {
      login: (route) =>
        backendUp ? json(route, 200, { user: USER }) : route.abort('connectionrefused'),
    })
    await page.goto('/login')

    await fillLogin(page)
    await expect(snackbar(page)).toContainText('Could not reach the server.')

    backendUp = true
    await snackbar(page).getByRole('button', { name: 'Retry' }).click()

    await expect(page).toHaveURL(/\/calculator$/)
    await expect(calculatorHeading(page)).toBeVisible()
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

  test('log out from the panel returns to /login with a message', async ({ page }) => {
    let logoutToken: string | undefined
    await mockBackend(
      page,
      {
        logout: (route, request) => {
          logoutToken = request.headers()['x-csrftoken']
          return route.fulfill({ status: 204 })
        },
      },
      true,
    )
    await page.goto('/calculator')

    const panel = page.getByRole('navigation', { name: 'Main' })
    await panel.getByRole('button', { name: 'Log out' }).click()

    await expect(page).toHaveURL(/\/login$/)
    await expect(snackbar(page)).toContainText('You have been logged out.')
    await expect(page.getByRole('heading', { level: 2, name: 'Log in' })).toBeVisible()
    expect(logoutToken).toBe(CSRF_TOKEN)
  })

  test('/home redirects to /calculator, and to /login without a session', async ({ page }) => {
    await mockBackend(page, {}, true)
    await page.goto('/home')
    await expect(page).toHaveURL(/\/calculator$/)
    await expect(calculatorHeading(page)).toBeVisible()

    const guest = await page.context().newPage()
    await mockBackend(guest)
    await guest.goto('/home')
    await expect(guest).toHaveURL(/\/login$/)
    await expect(guest.getByRole('heading', { level: 2, name: 'Log in' })).toBeVisible()
  })

  test('/ redirects to /login with no console errors and only the session call', async ({
    page,
  }) => {
    const errors = collectErrors(page)
    const apiPaths = collectApiPaths(page)
    await mockBackend(page)
    await page.goto('/')

    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { level: 2, name: 'Log in' })).toBeVisible()
    expect(errors).toEqual([])
    // (Twice in development: StrictMode mounts the check twice and aborts the first.)
    expect(new Set(apiPaths)).toEqual(new Set(['/api/auth/session/']))
    await expect(page.getByText(/backend status/i)).toHaveCount(0)
  })
})
