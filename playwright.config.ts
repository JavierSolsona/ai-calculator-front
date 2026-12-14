import { defineConfig, devices } from '@playwright/test'

// Same address the Vite dev server binds (vite.config.ts), so no IPv6 -> IPv4 fallback is needed.
const PORT = 5173
const BASE_URL = `http://127.0.0.1:${PORT}`

/**
 * End-to-end tests against the Vite dev server on 127.0.0.1:5173.
 * Locally, a server already on that port is reused: the frontend container
 * (`docker compose up`) or a `pnpm dev` you started. Otherwise, and always in CI,
 * Playwright starts `pnpm dev` itself.
 * - `chromium` project (`pnpm test:e2e`): backend mocked, runs without Django.
 * - `live` project (`pnpm test:e2e:live`): `*.live.spec.ts` against the real backend on :8000.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /\.live\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'live',
      testMatch: /\.live\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    // The page runs on 127.0.0.1, so the API must too: the SameSite=Lax session cookie set by
    // `localhost:8000` is not sent from `127.0.0.1:5173` (different sites). Mocked tests match
    // `**/api/...`, so they work with either host. A reused dev server keeps its own setting;
    // without the variable the app's default follows the page host, which also works.
    env: { VITE_API_BASE_URL: 'http://127.0.0.1:8000' },
  },
})
