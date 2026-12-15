/** Port of the local Django dev server. */
const DEV_API_PORT = 8000

type PageLocation = Pick<Location, 'protocol' | 'hostname'>

/**
 * Development default when `VITE_API_BASE_URL` is not set: the backend on port 8000 of the
 * **same host name as the page**. The session and CSRF cookies are `SameSite=Lax`, and
 * `localhost` and `127.0.0.1` are different sites, so a fixed host would break login whenever
 * the app is opened on the other one. Without a page (e.g. Node), falls back to localhost.
 */
export function devApiBaseUrl(page: PageLocation | undefined): string {
  if (!page?.hostname) return `http://localhost:${String(DEV_API_PORT)}`
  return `${page.protocol}//${page.hostname}:${String(DEV_API_PORT)}`
}

/**
 * Works out the backend base URL (without a trailing slash). Outside development
 * a missing value is an error, not a silent fallback to localhost. `vite build`
 * also refuses to build without it (see vite.config.ts).
 */
export function resolveApiBaseUrl(
  configured: string | undefined,
  isDev: boolean,
  // `undefined` at runtime outside a browser (no `location`), even though the DOM types say otherwise.
  page: PageLocation | undefined = globalThis.location,
): string {
  const value = configured?.trim()
  if (value) return value.replace(/\/+$/, '')
  if (isDev) return devApiBaseUrl(page)
  throw new Error('VITE_API_BASE_URL is not set. It is required for production builds.')
}

export const API_BASE_URL = resolveApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL,
  import.meta.env.DEV,
)

/** Requests that get no response within this time fail with `TimeoutError`. */
export const DEFAULT_TIMEOUT_MS = 10_000

export interface RequestOptions {
  /** Caller-owned cancellation (e.g. component unmount). Aborting rethrows the AbortError. */
  signal?: AbortSignal
  /** Overall time limit for the request, including reading the body. */
  timeoutMs?: number
  /** Cookie policy. Left unset (browser default) unless the endpoint needs the session cookie. */
  credentials?: RequestCredentials
  /** Extra request headers (e.g. `X-CSRFToken`). */
  headers?: Record<string, string>
}

interface ApiErrorDetails {
  /** Parsed JSON error body; only set when the response declared a JSON content type. */
  body?: unknown
  /** Seconds from the `Retry-After` header (e.g. on 429), when present and numeric. */
  retryAfterSeconds?: number
}

/** Thrown when the backend answers with a non-2xx status. */
export class ApiError extends Error {
  readonly status: number
  /** Parsed JSON error body (e.g. DRF's `{"detail": …}`); `undefined` for non-JSON bodies. */
  readonly body?: unknown
  readonly retryAfterSeconds?: number

  constructor(status: number, path: string, { body, retryAfterSeconds }: ApiErrorDetails = {}) {
    super(`Request to ${path} failed with status ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.body = body
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export interface NetworkErrorOptions {
  cause?: unknown
  /** Overrides the default message (used by subclasses). */
  message?: string
}

/** Thrown when no response arrives (backend down, or origin blocked by CORS). */
export class NetworkError extends Error {
  constructor(url: string, { cause, message }: NetworkErrorOptions = {}) {
    super(message ?? `Could not reach the backend at ${url}`, { cause })
    this.name = 'NetworkError'
  }
}

/** Thrown when the backend does not answer within the time limit. A kind of NetworkError. */
export class TimeoutError extends NetworkError {
  readonly timeoutMs: number

  constructor(url: string, timeoutMs: number, cause?: unknown) {
    super(url, { cause, message: `No response from ${url} within ${timeoutMs} ms` })
    this.name = 'TimeoutError'
    this.timeoutMs = timeoutMs
  }
}

/** Thrown when a 2xx response is not the JSON the client expects. */
export class InvalidResponseError extends Error {
  constructor(path: string, reason: string, cause?: unknown) {
    super(`Unexpected response from ${path}: ${reason}`, { cause })
    this.name = 'InvalidResponseError'
  }
}

/** True for a cancelled fetch. Checks `name` because DOMException isn't always an Error subclass. */
export function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError'
}

function isJsonResponse(res: Response): boolean {
  const type = res.headers.get('Content-Type') ?? ''
  return /^application\/([\w.-]+\+)?json\b/i.test(type.trim())
}

/** `Retry-After` in whole seconds. The HTTP-date form is not used by the backend and is ignored. */
function parseRetryAfter(res: Response): number | undefined {
  const value = res.headers.get('Retry-After')?.trim()
  if (!value || !/^\d+$/.test(value)) return undefined
  return Number(value)
}

/**
 * Sends one request and returns the parsed JSON body (`undefined` for 204 No Content).
 * Shared by `getJson`, `postJson` and `deleteJson`: timeout, caller abort and error mapping.
 */
async function request(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body: string | undefined,
  { signal, timeoutMs = DEFAULT_TIMEOUT_MS, credentials, headers }: RequestOptions,
): Promise<unknown> {
  const url = `${API_BASE_URL}${path}`

  // One controller aborts the request on either the caller's signal or the timeout.
  // A plain setTimeout (not AbortSignal.timeout) so fake clocks in tests can drive it.
  const controller = new AbortController()
  // Typed as `boolean` so TypeScript doesn't narrow it to `false`: the timer callback sets it.
  let timedOut = false as boolean
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onCallerAbort = () => controller.abort(signal?.reason)
  if (signal?.aborted) onCallerAbort()
  else signal?.addEventListener('abort', onCallerAbort, { once: true })

  const init: RequestInit = {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    signal: controller.signal,
  }
  if (body !== undefined) init.body = body
  // Only set when asked for, so public endpoints keep the browser default.
  if (credentials) init.credentials = credentials

  try {
    let res: Response
    try {
      res = await fetch(url, init)
    } catch (err) {
      throw mapFailure(err)
    }
    if (!res.ok) {
      // Only JSON error bodies (DRF errors) are read; HTML error pages are never parsed.
      let errorBody: unknown
      if (isJsonResponse(res)) {
        try {
          errorBody = await res.json()
        } catch (err) {
          if (timedOut || signal?.aborted) throw mapFailure(err)
          // A malformed JSON error body: keep the status, drop the body.
        }
      }
      throw new ApiError(res.status, path, {
        body: errorBody,
        retryAfterSeconds: parseRetryAfter(res),
      })
    }
    if (res.status === 204) return undefined

    try {
      return await res.json()
    } catch (err) {
      if (timedOut || signal?.aborted) throw mapFailure(err)
      throw new InvalidResponseError(path, 'body is not valid JSON', err)
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
  }

  function mapFailure(err: unknown): unknown {
    if (timedOut) return new TimeoutError(url, timeoutMs, err)
    if (isAbortError(err) || signal?.aborted) return err
    return new NetworkError(url, { cause: err })
  }
}

/**
 * GET a JSON resource from the backend.
 * Paths must include the trailing slash (e.g. `/api/auth/session/`); the backend
 * redirects slash-less URLs. A query string goes after the slash (`/api/operations/?page=2`).
 * Non-JSON error bodies (e.g. Django's HTML 404) are never parsed.
 * The result is unvalidated JSON: endpoint modules must check its shape.
 */
export function getJson(path: string, options: RequestOptions = {}): Promise<unknown> {
  return request('GET', path, undefined, options)
}

/**
 * POST a JSON body (omit `body` to send none). Returns the unvalidated JSON response,
 * or `undefined` for 204 No Content. Same path rules and error mapping as `getJson`.
 */
export function postJson(
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<unknown> {
  return request('POST', path, body === undefined ? undefined : JSON.stringify(body), options)
}

/**
 * DELETE a resource (no request body). Returns `undefined` for 204 No Content, otherwise the
 * unvalidated JSON response. Same path rules and error mapping as `getJson`.
 */
export function deleteJson(path: string, options: RequestOptions = {}): Promise<unknown> {
  return request('DELETE', path, undefined, options)
}
