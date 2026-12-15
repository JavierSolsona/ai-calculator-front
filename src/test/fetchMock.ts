import { vi, type Mock } from 'vitest'
import type { User } from '../api/auth'
import type { Operation } from '../api/operations'

type FetchFn = typeof fetch

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function htmlResponse(status: number): Response {
  return new Response('<!doctype html><title>Not Found</title>', {
    status,
    headers: { 'Content-Type': 'text/html' },
  })
}

export function stubFetch(impl?: FetchFn): Mock<FetchFn> {
  const fn = impl ? vi.fn<FetchFn>(impl) : vi.fn<FetchFn>()
  vi.stubGlobal('fetch', fn)
  return fn
}

export const USER_OK: User = { id: 1, name: 'Ada Lovelace', email: 'ada@example.com' }

export const CSRF_TOKEN = 'test-csrf-token'

export const SESSION = '/api/auth/session/'
export const OPERATIONS = '/api/operations/'

/** `GET /api/auth/session/` answer: logged in as `user`, or anonymous with `null`. */
export function sessionResponse(user: User | null = USER_OK): Response {
  return jsonResponse({ authenticated: user !== null, user })
}

/** A stored operation; override fields as needed. */
export function operation(overrides: Partial<Operation> = {}): Operation {
  return {
    id: 1,
    operand_a: '10',
    operator: '/',
    operand_b: '3',
    result: '3.3333333333',
    created_at: '2026-12-14T10:15:30.123456Z',
    ...overrides,
  }
}

/** `GET /api/operations/` page body. */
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

/** DRF `{"detail": …}` error, optionally with headers (e.g. `Retry-After`). */
export function detailResponse(
  status: number,
  detail: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ detail }), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

type RouteHandler = (init: RequestInit | undefined, url: URL) => Response | Promise<Response>

/**
 * Stubs fetch by URL path (e.g. `/api/auth/login/`). Unlisted paths fail the request, so a test
 * notices calls it didn't expect. The session check answers "not logged in" unless overridden;
 * the CSRF endpoint returns `CSRF_TOKEN`. Handlers must build a new Response per call; they
 * also get the full URL (for query strings).
 */
export function stubRoutes(routes: Record<string, RouteHandler> = {}): Mock<FetchFn> {
  const all: Record<string, RouteHandler> = {
    [SESSION]: () => sessionResponse(null),
    '/api/auth/csrf/': () => jsonResponse({ csrfToken: CSRF_TOKEN }),
    ...routes,
  }
  return stubFetch((input, init) => {
    const handler = all[pathOf(input)] as RouteHandler | undefined
    if (!handler) return Promise.reject(new Error(`Unmocked request: ${urlOf(input)}`))
    return Promise.resolve(handler(init, new URL(urlOf(input))))
  })
}

/** Query params of each call to one path, in order. */
export function queriesTo(fetchFn: Mock<FetchFn>, path: string): URLSearchParams[] {
  return callsTo(fetchFn, path).map(([input]) => new URL(urlOf(input)).searchParams)
}

function urlOf(input: Parameters<FetchFn>[0]): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.href : input.url
}

/** URL path of a fetch call's first argument, e.g. `/api/auth/login/`. */
function pathOf(input: Parameters<FetchFn>[0]): string {
  return new URL(urlOf(input)).pathname
}

/** Paths of every fetch call, in order. */
export function pathsCalled(fetchFn: Mock<FetchFn>): string[] {
  return fetchFn.mock.calls.map(([input]) => pathOf(input))
}

/** Calls made to one path, as `[url, init]` pairs. */
export function callsTo(fetchFn: Mock<FetchFn>, path: string) {
  return fetchFn.mock.calls.filter(([input]) => pathOf(input) === path)
}

/** The parsed JSON body of a request (the client always sends a string). */
export function jsonBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') throw new Error('request has no string body')
  return JSON.parse(init.body)
}

/** A fetch that never answers, like a hung server; it only settles when its signal aborts. */
export const hangingFetch: FetchFn = (_input, init) =>
  new Promise((_resolve, reject) => {
    const signal = init?.signal
    signal?.addEventListener('abort', () =>
      // Like real fetch, reject with the abort reason. In jsdom it is a DOMException that
      // is not an Error subclass, so it cannot be narrowed to Error here.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError')),
    )
  })
