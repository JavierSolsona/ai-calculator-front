import type { Page, Request, Route } from '@playwright/test'

// Mocked backend for the `chromium` project (contract:
// tasks/add-calculator-capabilities/api-contract.md, tasks/calculator/api-contract.md and
// tasks/register-login/api-contract.md). The *.live.spec.ts files use the real backend.

export const USER = { id: 1, name: 'Ada Lovelace', email: 'ada@example.com' }
export const CSRF_TOKEN = 'e2e-csrf-token'

export interface Operation {
  id: number
  /** Canonical ASCII form, e.g. `(7 + 5) * 2 - 4 / 2`. */
  expression: string
  result: string
  created_at: string
}

export function operation(overrides: Partial<Operation> = {}): Operation {
  return {
    id: 1,
    expression: '10 / 3',
    result: '3.3333333333',
    created_at: '2026-12-14T10:15:30.123456Z',
    ...overrides,
  }
}

export function pageBody(
  operations: Operation[],
  { count = operations.length, page = 1, pageSize = 10 } = {},
) {
  return {
    operations,
    count,
    page,
    page_size: pageSize,
    total_pages: Math.ceil(count / pageSize),
  }
}

export const json = (
  route: Route,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) => route.fulfill({ status, json: body, headers })

/** `GET /api/operations/` with any query string, and POST to the same path. */
const OPERATIONS_URL = /\/api\/operations\/(\?.*)?$/
/** `DELETE /api/operations/{id}/`. */
const OPERATION_URL = /\/api\/operations\/\d+\/$/

type SessionUser = typeof USER | null

/**
 * Mocks the CSRF endpoint and `GET /api/auth/session/`. `session` is the logged-in user (or
 * null), or a function read on every check (e.g. to log in or out during a test).
 */
export async function mockSession(page: Page, session: SessionUser | (() => SessionUser)) {
  await page.route('**/api/auth/csrf/', (route) => json(route, 200, { csrfToken: CSRF_TOKEN }))
  await page.route('**/api/auth/session/', (route) => {
    const user = typeof session === 'function' ? session() : session
    return json(route, 200, { authenticated: user !== null, user })
  })
}

export type Handler = (route: Route, request: Request) => Promise<void>

/** Logged in, with the given operations endpoints (unmocked ones fail like a down server). */
export async function mockLoggedIn(
  page: Page,
  { list, create, remove }: { list?: Handler; create?: Handler; remove?: Handler } = {},
) {
  await mockSession(page, USER)
  await page.route(OPERATIONS_URL, (route, request) => {
    const handler = request.method() === 'POST' ? create : list
    return handler ? handler(route, request) : route.abort('failed')
  })
  await page.route(OPERATION_URL, (route, request) =>
    remove ? remove(route, request) : route.abort('failed'),
  )
}

/** Records console errors and uncaught page errors. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  return errors
}

/** Paths of every `/api/` request the page makes. */
export function collectApiPaths(page: Page): string[] {
  const paths: string[] = []
  page.on('request', (req) => {
    const { pathname } = new URL(req.url())
    if (pathname.startsWith('/api/')) paths.push(pathname)
  })
  return paths
}

export const snackbar = (page: Page) => page.locator('.notification')
