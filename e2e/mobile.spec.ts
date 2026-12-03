import { test, expect, devices, type Page, type Route } from '@playwright/test'

// Mobile layout checks on a narrow phone (375px, the common small-phone width),
// with mobile emulation (touch, device scale). Backend is mocked.
test.use({ ...devices['Pixel 7'], viewport: { width: 375, height: 667 } })

const HEALTH_URL = '**/api/health/'
const HEALTH_OK = { status: 'ok', service: 'ai-calculator-back', version: '1' }
const fulfillOk = (route: Route) => route.fulfill({ json: HEALTH_OK })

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

    const viewport = page.viewportSize()!
    const box = (await card.boundingBox())!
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
      const strong = el.querySelector('strong')!
      const leading = strong.previousSibling!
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
    const box = (await retry.boundingBox())!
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
