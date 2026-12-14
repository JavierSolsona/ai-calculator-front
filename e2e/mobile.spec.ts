import { test, expect, devices, type Page, type Route } from '@playwright/test'

// Mobile layout checks on a narrow phone (375px, the common small-phone width),
// with mobile emulation (touch, device scale). Backend is mocked.
test.use({ ...devices['Pixel 7'], viewport: { width: 375, height: 667 } })

const HEALTH_URL = '**/api/health/'
const HEALTH_OK = { status: 'ok', service: 'ai-calculator-back', version: '1' }
const fulfillOk = (route: Route) => route.fulfill({ json: HEALTH_OK })

/** Fails the test with a clear message when Playwright returns no value (e.g. element hidden). */
function present<T>(value: T | null, what: string): T {
  if (value === null) throw new Error(`${what} is not available`)
  return value
}

/** The page must not scroll sideways. */
async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
}

test.describe('mobile layout', () => {
  test('status card fits the viewport with side gutters', async ({ page }) => {
    await page.route(HEALTH_URL, fulfillOk)
    await page.goto('/')
    const card = page.locator('section.health')
    await expect(page.getByRole('status')).toContainText('Connected')

    const viewport = present(page.viewportSize(), 'viewport size')
    const box = present(await card.boundingBox(), 'status card box')
    expect(box.x).toBeGreaterThanOrEqual(8)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 8)
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
    await expectNoHorizontalOverflow(page)
  })

  test('status message flows as one line of text, not separate columns', async ({ page }) => {
    await page.route(HEALTH_URL, fulfillOk)
    await page.goto('/')
    const status = page.getByRole('status')
    await expect(status).toHaveText('Connected to ai-calculator-back (API v1)')

    // Regression: a flex container turned each text fragment into its own column,
    // which split "Connected to" and the service name across lines.
    const layout = await status.evaluate((el) => {
      const strong = el.querySelector('strong')
      const leading = strong?.previousSibling
      if (!strong || !leading) throw new Error('status text is missing its <strong> service name')
      const range = document.createRange()
      range.selectNodeContents(leading)
      const lines = (rects: DOMRectList) => new Set([...rects].map((r) => Math.round(r.top))).size
      return {
        leadingLines: lines(range.getClientRects()),
        serviceLines: lines(strong.getClientRects()),
        leadingTop: Math.round(range.getClientRects()[0].top),
        serviceTop: Math.round(strong.getClientRects()[0].top),
      }
    })
    expect(layout.leadingLines).toBe(1)
    expect(layout.serviceLines).toBe(1)
    expect(Math.abs(layout.serviceTop - layout.leadingTop)).toBeLessThanOrEqual(2)
  })

  test('error state: message and a tappable Retry button using the page font', async ({ page }) => {
    await page.route(HEALTH_URL, (route) => route.abort('connectionrefused'))
    await page.goto('/')
    await expect(page.getByRole('alert')).toHaveText(/backend unavailable/i)

    const retry = page.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeInViewport()
    const box = present(await retry.boundingBox(), 'Retry button box')
    expect(box.height).toBeGreaterThanOrEqual(24) // WCAG 2.5.8 minimum target size
    expect(box.width).toBeGreaterThanOrEqual(24)

    // Regression: buttons don't inherit font by default.
    const fonts = await retry.evaluate((btn) => {
      const b = getComputedStyle(btn)
      const body = getComputedStyle(document.body)
      return { button: [b.fontFamily, b.fontSize], body: [body.fontFamily, body.fontSize] }
    })
    expect(fonts.button).toEqual(fonts.body)

    await retry.tap()
    await expectNoHorizontalOverflow(page)
  })
})

test.describe('mobile layout: auth pages', () => {
  const USER = { id: 1, name: 'Ada Lovelace', email: 'ada@example.com' }

  test.beforeEach(async ({ page }) => {
    await page.route(HEALTH_URL, fulfillOk)
    await page.route('**/api/auth/csrf/', (route) => route.fulfill({ json: { csrfToken: 't' } }))
    await page.route('**/api/auth/me/', (route) => route.fulfill({ json: { user: USER } }))
    await page.route('**/api/auth/login/', (route) =>
      route.fulfill({ status: 401, json: { detail: 'Invalid email or password.' } }),
    )
  })

  /** Every input and button is at least a 24px target (WCAG 2.5.8) and inside the viewport. */
  async function expectTappableControls(page: Page) {
    const viewport = present(page.viewportSize(), 'viewport size')
    for (const control of await page.locator('main input, main button').all()) {
      const box = present(await control.boundingBox(), 'control box')
      expect(box.height).toBeGreaterThanOrEqual(24)
      expect(box.width).toBeGreaterThanOrEqual(24)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    }
  }

  for (const path of ['/login', '/register']) {
    test(`${path} form fits the viewport`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('status')).toContainText('Connected')
      await expect(page.getByLabel('Email')).toBeVisible()

      await expectTappableControls(page)
      await expectNoHorizontalOverflow(page)
    })
  }

  test('/home fits the viewport', async ({ page }) => {
    await page.goto('/home')
    await expect(page.getByRole('heading', { level: 2, name: USER.name })).toBeVisible()

    await expectTappableControls(page)
    await expectNoHorizontalOverflow(page)
  })

  test('the pop-up fits the viewport', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password').fill('secret')
    await page.getByRole('button', { name: 'Log in' }).tap()

    const popup = page.locator('.notification')
    await expect(popup).toContainText('Invalid email or password.')
    const viewport = present(page.viewportSize(), 'viewport size')
    const box = present(await popup.boundingBox(), 'pop-up box')
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
    await expectNoHorizontalOverflow(page)
  })
})
