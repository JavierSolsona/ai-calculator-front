import { test, expect } from '@playwright/test'
import { collectApiPaths, collectErrors, mockSession, USER } from './mocks'

// The session check (GET /api/auth/session/) answers 200 whether or not the user is logged in,
// so a logged-out visit logs nothing in the console: no 401, and no exception for one here.

test.describe('session check (mocked backend)', () => {
  for (const path of ['/', '/login', '/register', '/calculator', '/history']) {
    test(`logged out: ${path} logs no console errors`, async ({ page }) => {
      const errors = collectErrors(page)
      const apiPaths = collectApiPaths(page)
      await mockSession(page, null)

      await page.goto(path)

      const expected = path === '/register' ? /\/register$/ : /\/login$/
      await expect(page).toHaveURL(expected)
      await expect(page.getByRole('heading', { level: 2 })).toBeVisible()
      expect(errors).toEqual([])
      expect(new Set(apiPaths)).toEqual(new Set(['/api/auth/session/']))
    })
  }

  for (const path of ['/login', '/register', '/']) {
    test(`logged in: ${path} redirects to /calculator`, async ({ page }) => {
      await mockSession(page, USER)
      await page.goto(path)
      await expect(page).toHaveURL(/\/calculator$/)
      await expect(page.getByRole('heading', { level: 2, name: 'Calculator' })).toBeVisible()
    })
  }

  test('unreachable session check: /login still shows a usable form', async ({ page }) => {
    await page.route('**/api/auth/session/', (route) => route.abort('connectionrefused'))
    await page.goto('/login')

    await expect(page.getByRole('heading', { level: 2, name: 'Log in' })).toBeVisible()
    await expect(page.getByLabel('Email')).toBeEditable()
    await expect(page.getByRole('button', { name: 'Log in' })).toBeEnabled()
  })

  test('unreachable session check on a protected page: error with Retry', async ({ page }) => {
    let up = false
    await mockSession(page, USER)
    await page.route('**/api/auth/session/', (route) =>
      up ? route.fallback() : route.abort('connectionrefused'),
    )
    await page.goto('/calculator')

    await expect(page.getByRole('alert')).toContainText('Could not reach the server.')
    up = true
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Calculator' })).toBeVisible()
  })

  test('no frontend call to the health or me/ endpoints', async ({ page }) => {
    const apiPaths = collectApiPaths(page)
    await mockSession(page, USER)
    await page.goto('/calculator')
    await expect(page.getByRole('heading', { level: 2, name: 'Calculator' })).toBeVisible()
    expect(apiPaths).not.toContain('/api/health/')
    expect(apiPaths).not.toContain('/api/auth/me/')
    await expect(page.getByText(/backend status/i)).toHaveCount(0)
  })
})
