import { test, expect, type Page } from '@playwright/test'

// Real backend (no mocks): calculate, see the history, filter it by date, delete with
// confirmation, log out. Requires the Django backend on http://127.0.0.1:8000 with the
// operations migration applied (see playwright.config.ts and auth.live.spec.ts).
// Registers one new user per run (1 register call, counted by the backend's per-IP throttle)
// and never deletes it.
const PASSWORD = 'Live-E2E-Password-Strong-91'
const LONG = { timeout: 10_000 }

const snackbar = (page: Page) => page.locator('.notification')
/** The display `<output>` (the hint line under it is a second `status` region). */
const display = (page: Page) => page.locator('output.calc__display')
const table = (page: Page) => page.getByRole('table', { name: 'Operations' })

async function press(page: Page, ...names: string[]) {
  for (const name of names) await page.getByRole('button', { name, exact: true }).click()
}

/** Today as `YYYY-MM-DD` in the browser's time zone (what the date inputs use). */
function today(page: Page) {
  return page.evaluate(() => {
    const d = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })
}

/**
 * Clicks Apply and waits for the filtered list response whose `from` starts with `fromDay`
 * (the local day start), so the assertions that follow see the new filter's data.
 */
async function apply(page: Page, fromDay: string) {
  const response = page.waitForResponse((res) => {
    const url = new URL(res.url())
    return (
      url.pathname === '/api/operations/' &&
      res.request().method() === 'GET' &&
      (url.searchParams.get('from') ?? '').startsWith(fromDay)
    )
  }, LONG)
  await page.getByRole('button', { name: 'Apply' }).click()
  expect((await response).status()).toBe(200)
}

async function applyDate(page: Page, date: string) {
  await page.getByLabel('Date', { exact: true }).fill(date)
  await apply(page, date)
}

test('calculate, review and filter the history, delete, log out', async ({ page }) => {
  const email = `e2e-calc-${Date.now()}@example.com`

  // Register and log in one fresh user.
  await page.goto('/register')
  await page.getByLabel('Name').fill('E2E Calculator')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/login$/, LONG)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/calculator$/, LONG)

  // 7 + 5 is stored and the backend's result is shown.
  await press(page, '7', 'Add', '5', 'Equals')
  await expect(display(page)).toContainText('7 + 5 =', LONG)
  await expect(display(page)).toContainText('12')

  // 8 ÷ 0 fails: feedback inline and in the pop-up, nothing stored.
  await press(page, 'Clear', '8', 'Divide', '0', 'Equals')
  await expect(page.locator('#calc-error')).toHaveText('Cannot divide by zero.', LONG)
  await expect(snackbar(page)).toContainText('Cannot divide by zero.')

  // A zero divisor inside parentheses is caught by the backend too.
  await press(page, 'Clear', '5', 'Divide', 'Open parenthesis', '2', 'Subtract', '2')
  await press(page, 'Close parenthesis', 'Equals')
  await expect(page.locator('#calc-error')).toHaveText('Cannot divide by zero.', LONG)

  // Backend precedence: × before +.
  await press(page, 'Clear', '2', 'Add', '3', 'Multiply', '4', 'Equals')
  await expect(display(page)).toContainText('2 + 3 × 4 =', LONG)
  await expect(display(page).locator('.calc__value')).toHaveText('14')

  // Parentheses and 5 numbers.
  await press(page, 'Open parenthesis', '7', 'Add', '5', 'Close parenthesis', 'Multiply', '2')
  await press(page, 'Subtract', '4', 'Divide', '2', 'Equals')
  await expect(display(page)).toContainText('(7 + 5) × 2 − 4 ÷ 2 =', LONG)
  await expect(display(page).locator('.calc__value')).toHaveText('22')

  // History: only the stored operations, newest first.
  const panel = page.getByRole('navigation', { name: 'Main' })
  await panel.getByRole('link', { name: 'History' }).click()
  await expect(page).toHaveURL(/\/history$/)
  const rows = table(page).getByRole('row')
  await expect(rows).toHaveCount(4, LONG) // header + three rows
  await expect(rows.nth(1)).toContainText('(7 + 5) × 2 − 4 ÷ 2')
  await expect(rows.nth(1)).toContainText('22')
  await expect(rows.nth(2)).toContainText('2 + 3 × 4')
  await expect(rows.nth(2)).toContainText('14')
  await expect(rows.nth(3)).toContainText('7 + 5')
  await expect(rows.nth(3)).toContainText('12')

  // Clean up the two expression rows; the rest of the flow works with the 7 + 5 row.
  const dialog = page.getByRole('dialog', { name: 'Delete operation?' })
  for (const label of ['Delete (7 + 5) × 2 − 4 ÷ 2 = 22', 'Delete 2 + 3 × 4 = 14']) {
    await page.getByRole('button', { name: label }).click()
    await expect(dialog).toContainText(label.replace(/^Delete /, ''))
    await dialog.getByRole('button', { name: 'Delete' }).click()
    await expect(dialog).toBeHidden(LONG)
  }
  await expect(rows).toHaveCount(2, LONG) // header + one row
  await expect(rows.nth(1)).toContainText('7 + 5')
  await expect(rows.nth(1)).toContainText('12')

  // Single-date filter: today shows the row; a past day is empty.
  const day = await today(page)
  await applyDate(page, day)
  await expect(page).toHaveURL(new RegExp(`date=${day}`))
  await expect(rows).toHaveCount(2, LONG)
  await applyDate(page, '2020-01-01')
  await expect(page).toHaveURL(/date=2020-01-01/)
  await expect(page.getByText('No operations in this date range.')).toBeVisible(LONG)

  // Range ending today shows the row.
  await page.getByRole('checkbox', { name: 'Date range' }).check()
  await page.getByLabel('From', { exact: true }).fill('2020-01-01')
  await page.getByLabel('To', { exact: true }).fill(day)
  await apply(page, '2020-01-01')
  await expect(page).toHaveURL(new RegExp(`from=2020-01-01.*to=${day}`))
  await expect(rows).toHaveCount(2, LONG)

  // Clear the filter; the row persists across a reload.
  await page.getByRole('button', { name: 'Clear' }).click()
  await page.reload()
  await expect(rows).toHaveCount(2, LONG)

  // Delete: Cancel first (nothing changes), then confirm.
  const deleteButton = page.getByRole('button', { name: 'Delete 7 + 5 = 12' })
  await deleteButton.click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(deleteButton).toBeVisible()

  await deleteButton.click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(snackbar(page)).toContainText('Operation deleted.', LONG)
  await expect(page.getByText('No operations yet.')).toBeVisible(LONG)

  // Soft-deleted rows never come back.
  await page.reload()
  await expect(page.getByText('No operations yet.')).toBeVisible(LONG)

  await panel.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/login$/, LONG)
})
