import { test, expect, type Locator, type Page } from '@playwright/test'
import { json, mockLoggedIn, operation, pageBody } from './mocks'

// Wide desktop screen: the page content is centered in the space right of the side panel,
// not stuck to the panel. Backend is mocked.
test.use({ viewport: { width: 1920, height: 1080 } })

/** Width of the permanent side panel (AppLayout.tsx). */
const PANEL_WIDTH = 224

async function box(locator: Locator) {
  const b = await locator.boundingBox()
  if (!b) throw new Error('element has no box')
  return b
}

/** The element's center is at the center of the area right of the panel (±2px). */
async function expectCentered(page: Page, locator: Locator) {
  const viewport = page.viewportSize()
  if (!viewport) throw new Error('no viewport')
  const b = await box(locator)
  const areaCenter = PANEL_WIDTH + (viewport.width - PANEL_WIDTH) / 2
  expect(Math.abs(b.x + b.width / 2 - areaCenter)).toBeLessThanOrEqual(2)
}

test.describe('wide screen layout', () => {
  test('the calculator is centered, with its title', async ({ page }) => {
    await mockLoggedIn(page)
    await page.goto('/calculator')
    const title = page.getByRole('heading', { level: 2, name: 'Calculator' })
    await expect(title).toBeVisible()

    const calc = page.locator('section.calc')
    await expectCentered(page, calc)
    // The title sits in the same column as the keypad.
    const keys = await box(page.locator('.calc__keys'))
    expect((await box(title)).x).toBeCloseTo(keys.x, 0)
  })

  test('the History content is centered', async ({ page }) => {
    await mockLoggedIn(page, {
      list: (route) => json(route, 200, pageBody([operation({ id: 1 })])),
    })
    await page.goto('/history')
    await expect(page.getByRole('table', { name: 'Operations' })).toBeVisible()

    await expectCentered(page, page.locator('section.history'))
  })
})
