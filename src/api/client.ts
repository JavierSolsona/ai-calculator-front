/** Used only in development and tests, when `VITE_API_BASE_URL` is not set. */
export const DEV_API_BASE_URL = 'http://localhost:8000'

/**
 * Works out the backend base URL (without a trailing slash). Outside development
 * a missing value is an error, not a silent fallback to localhost. `vite build`
 * also refuses to build without it (see vite.config.ts).
 */
export function resolveApiBaseUrl(configured: string | undefined, isDev: boolean): string {
  const value = configured?.trim()
  if (value) return value.replace(/\/+$/, '')
  if (isDev) return DEV_API_BASE_URL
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
}

/** Thrown when the backend answers with a non-2xx status. */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, path: string) {
    super(`Request to ${path} failed with status ${status}`)
    this.name = 'ApiError'
    this.status = status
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

/**
 * GET a JSON resource from the backend.
 * Paths must include the trailing slash (e.g. `/api/health/`); the backend
 * redirects slash-less URLs. Error bodies (e.g. Django's HTML 404) are never parsed.
 * The result is unvalidated JSON: endpoint modules must check its shape.
 */
export async function getJson(
  path: string,
  { signal, timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions = {},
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

  try {
    let res: Response
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
    } catch (err) {
      throw mapFailure(err)
    }
    if (!res.ok) throw new ApiError(res.status, path)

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
