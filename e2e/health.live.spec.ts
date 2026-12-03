import { test, expect } from '@playwright/test'

// Real backend (no mocks): verifies the frontend reaches Django, including CORS.
// Requires `python manage.py runserver` in ai-calculator-back. Run: pnpm test:e2e:live
test('connects to the running backend', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Connected to ai-calculator-back (API v1)', {
    timeout: 10_000,
  })
})
