import { test, expect, devices, type Locator, type Page } from '@playwright/test'
import { json, mockLoggedIn, mockSession, operation, pageBody, USER } from './mocks'

// Mobile layout checks on a narrow phone (375px, the common small-phone width),
// with mobile emulation (touch, device scale). Backend is mocked.
test.use({ ...devices['Pixel 7'], viewport: { width: 375, height: 667 } })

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

/** Every control is at least a 24px target (WCAG 2.5.8) and inside the viewport. */
async function expectTappable(page: Page, controls: Locator) {
  const viewport = present(page.viewportSize(), 'viewport size')
  const all = await controls.all()
  expect(all.length).toBeGreaterThan(0)
  for (const control of all) {
    const box = present(await control.boundingBox(), 'control box')
    expect(box.height).toBeGreaterThanOrEqual(24)
    expect(box.width).toBeGreaterThanOrEqual(24)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
  }
}

/** The box fits inside the viewport. */
async function expectInViewport(page: Page, locator: Locator, what: string) {
  const viewport = present(page.viewportSize(), 'viewport size')
  const box = present(await locator.boundingBox(), what)
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
}

/** The box fits the viewport's width (it may be taller than the screen). */
async function expectWithinWidth(page: Page, locator: Locator, what: string) {
  const viewport = present(page.viewportSize(), 'viewport size')
  const box = present(await locator.boundingBox(), what)
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
}

// Long numbers in a 5-number expression, to check that it wraps instead of scrolling the page.
const LONG = '123456789012345.0123456789'
const LONG_EXPRESSION = `(${LONG} + ${LONG}) * ${LONG} - ${LONG} / ${LONG}`
const ROWS = [
  operation({ id: 3, expression: LONG_EXPRESSION, result: LONG }),
  operation({ id: 2, expression: '2 * 4', result: '8' }),
]

test.describe('mobile layout: logged-in pages', () => {
  test('the side panel is collapsed behind the menu button and opens and closes', async ({
    page,
  }) => {
    await mockLoggedIn(page, { list: (route) => json(route, 200, pageBody(ROWS)) })
    await page.goto('/calculator')
    await expect(page.getByRole('heading', { level: 2, name: 'Calculator' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)

    const menu = page.getByRole('button', { name: 'Open navigation' })
    await expectTappable(page, menu)
    await menu.tap()
    const panel = page.getByRole('navigation', { name: 'Main' })
    await expect(panel).toBeVisible()
    await expect(panel.getByText(USER.name)).toBeVisible()
    // The temporary Drawer slides in from the left: it counts as visible while still
    // off-screen, so wait until the slide-in has finished before measuring.
    const paper = page.locator('.MuiDrawer-modal .MuiDrawer-paper')
    await expect
      .poll(async () => present(await paper.boundingBox(), 'panel box').x, {
        message: 'the panel finishes sliding in',
      })
      .toBe(0)
    await expectTappable(page, panel.getByRole('link'))

    await panel.getByRole('link', { name: 'History' }).tap()
    await expect(page).toHaveURL(/\/history$/)
    await expect(panel).toBeHidden()
    await expectNoHorizontalOverflow(page)
  })

  test('the calculator fits, with 24px+ keys', async ({ page }) => {
    await mockLoggedIn(page)
    await page.goto('/calculator')
    await expect(page.getByRole('heading', { level: 2, name: 'Calculator' })).toBeVisible()

    await expectTappable(page, page.locator('main button'))
    await expectNoHorizontalOverflow(page)
  })

  test('a long 5-number expression wraps inside the calculator display', async ({ page }) => {
    test.setTimeout(60_000) // about 140 key taps
    await mockLoggedIn(page, {
      create: (route) => json(route, 201, { operation: operation(ROWS[0]) }),
    })
    await page.goto('/calculator')
    const key = (name: string) => page.getByRole('button', { name, exact: true }).tap()
    const typeNumber = async () => {
      for (const char of LONG) await key(char === '.' ? 'Decimal point' : char)
    }
    await key('Open parenthesis')
    for (const op of ['Add', 'Multiply', 'Subtract', 'Divide']) {
      await typeNumber()
      if (op === 'Multiply') await key('Close parenthesis')
      await key(op)
    }
    await typeNumber()
    const display = page.locator('output.calc__display')
    await expect(display.locator('.calc__value')).toHaveText(LONG)
    await expectWithinWidth(page, display.locator('.calc__expression'), 'expression line')
    await expectNoHorizontalOverflow(page)

    await key('Equals')
    await expect(display.locator('.calc__expression')).toContainText('× 123456789012345')
    await expectWithinWidth(page, display.locator('.calc__expression'), 'expression line')
    await expectWithinWidth(page, display, 'display box')
    await expectNoHorizontalOverflow(page)
  })

  test('the History table and filters fit; the table scrolls in its own box', async ({ page }) => {
    await mockLoggedIn(page, { list: (route) => json(route, 200, pageBody(ROWS)) })
    await page.goto('/history')
    await expect(page.getByRole('table', { name: 'Operations' })).toBeVisible()
    // The long expression (about 1000px on one line) wraps inside its cell.
    const cell = page.getByRole('cell', { name: /^\(123456789012345/ })
    await expect(cell).toContainText('× 123456789012345.0123456789 −')
    const viewport = present(page.viewportSize(), 'viewport size')
    expect(present(await cell.boundingBox(), 'expression cell').width).toBeLessThan(viewport.width)

    await expectTappable(page, page.locator('form[aria-label="Filter by date"] button'))
    await page.getByRole('checkbox', { name: 'Date range' }).check()
    const field = (label: string) => page.getByLabel(label, { exact: true })
    await expectInViewport(page, field('From'), 'From field')
    await expectInViewport(page, field('To'), 'To field')
    await expectNoHorizontalOverflow(page)
  })

  test('the delete confirmation dialog fits', async ({ page }) => {
    await mockLoggedIn(page, { list: (route) => json(route, 200, pageBody(ROWS)) })
    await page.goto('/history')

    await page.getByRole('button', { name: /^Delete 2 × 4/ }).tap()
    const dialog = page.getByRole('dialog', { name: 'Delete operation?' })
    await expect(dialog).toBeVisible()
    await expectInViewport(page, page.locator('.MuiDialog-paper'), 'dialog box')
    await expectTappable(page, dialog.getByRole('button'))
    await expectNoHorizontalOverflow(page)
  })

  test('History load error: a tappable Retry button using the page font', async ({ page }) => {
    await mockLoggedIn(page, { list: (route) => route.abort('connectionrefused') })
    await page.goto('/history')
    await expect(page.getByRole('alert')).toHaveText(/could not reach the server/i)

    const retry = page.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeInViewport()
    await expectTappable(page, retry)

    // Regression: buttons don't inherit the font family by default.
    const fonts = await retry.evaluate((btn) => ({
      button: getComputedStyle(btn).fontFamily,
      body: getComputedStyle(document.body).fontFamily,
    }))
    expect(fonts.button).toEqual(fonts.body)

    await retry.tap()
    await expectNoHorizontalOverflow(page)
  })
})

test.describe('mobile layout: auth pages', () => {
  test.beforeEach(async ({ page }) => {
    await mockSession(page, null)
    await page.route('**/api/auth/login/', (route) =>
      route.fulfill({ status: 401, json: { detail: 'Invalid email or password.' } }),
    )
  })

  for (const path of ['/login', '/register']) {
    test(`${path} form fits the viewport`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByLabel('Email')).toBeVisible()

      await expectTappable(page, page.locator('main input, main button'))
      await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
      await expectNoHorizontalOverflow(page)
    })
  }

  test('the pop-up fits the viewport', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password').fill('secret')
    await page.getByRole('button', { name: 'Log in' }).tap()

    const popup = page.locator('.notification')
    await expect(popup).toContainText('Invalid email or password.')
    await expectInViewport(page, popup, 'pop-up box')
    await expectNoHorizontalOverflow(page)
  })
})
