import { afterEach, describe, it, expect, vi } from 'vitest'
import { fetchHealth, parseHealthResponse } from './health'
import {
  API_BASE_URL,
  ApiError,
  DEFAULT_TIMEOUT_MS,
  devApiBaseUrl,
  InvalidResponseError,
  NetworkError,
  resolveApiBaseUrl,
  TimeoutError,
} from './client'
import { HEALTH_OK, hangingFetch, htmlResponse, jsonResponse, stubFetch } from '../test/fetchMock'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('fetchHealth', () => {
  it('GETs /api/health/ with trailing slash and no credentials', async () => {
    const fetchFn = stubFetch(() => Promise.resolve(jsonResponse(HEALTH_OK)))

    await expect(fetchHealth()).resolves.toEqual(HEALTH_OK)

    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(`${API_BASE_URL}/api/health/`)
    expect(init?.method).toBe('GET')
    expect(init?.credentials).toBeUndefined()
  })

  it('throws ApiError on non-2xx without parsing the HTML body', async () => {
    const res = htmlResponse(404)
    const jsonSpy = vi.spyOn(res, 'json')
    stubFetch(() => Promise.resolve(res))

    const err = await fetchHealth().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(404)
    expect(jsonSpy).not.toHaveBeenCalled()
  })

  it('throws ApiError on 405', async () => {
    stubFetch(() => Promise.resolve(new Response(null, { status: 405, headers: { Allow: 'GET' } })))
    await expect(fetchHealth()).rejects.toMatchObject({ name: 'ApiError', status: 405 })
  })

  it('throws NetworkError when the backend is unreachable / CORS-blocked', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(fetchHealth()).rejects.toBeInstanceOf(NetworkError)
  })

  it('propagates AbortError untouched', async () => {
    stubFetch(() => Promise.reject(new DOMException('Aborted', 'AbortError')))
    await expect(fetchHealth()).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('fetchHealth timeout (B2)', () => {
  it(`fails with TimeoutError after ${DEFAULT_TIMEOUT_MS} ms without a response`, async () => {
    vi.useFakeTimers()
    stubFetch(hangingFetch)

    const result = fetchHealth().catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1)
    expect(vi.getTimerCount()).toBe(1) // still waiting
    await vi.advanceTimersByTimeAsync(1)

    const err = await result
    expect(err).toBeInstanceOf(TimeoutError)
    expect(err).toBeInstanceOf(NetworkError) // treated as "backend unavailable"
  })

  it('honours a custom timeoutMs', async () => {
    vi.useFakeTimers()
    stubFetch(hangingFetch)

    const result = fetchHealth({ timeoutMs: 500 }).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(500)
    expect(await result).toMatchObject({ name: 'TimeoutError', timeoutMs: 500 })
  })

  it('a caller abort is an AbortError, not a timeout, and clears the timer', async () => {
    vi.useFakeTimers()
    stubFetch(hangingFetch)
    const controller = new AbortController()

    const result = fetchHealth({ signal: controller.signal }).catch((e: unknown) => e)
    controller.abort()

    expect(await result).toMatchObject({ name: 'AbortError' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the timer after a successful response', async () => {
    vi.useFakeTimers()
    stubFetch(() => Promise.resolve(jsonResponse(HEALTH_OK)))

    await fetchHealth()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('response validation (B3)', () => {
  it.each([
    ['status other than "ok"', { status: 'degraded' }],
    ['missing service', { status: 'ok', version: '1' }],
    ['missing version', { status: 'ok', service: 'ai-calculator-back' }],
    ['empty service', { status: 'ok', service: '', version: '1' }],
    ['non-string version', { status: 'ok', service: 'ai-calculator-back', version: 1 }],
    ['null body', null],
    ['array body', []],
    ['string body', 'ok'],
  ])('rejects %s', async (_label, body) => {
    stubFetch(() => Promise.resolve(jsonResponse(body)))
    await expect(fetchHealth()).rejects.toBeInstanceOf(InvalidResponseError)
  })

  it('rejects a 200 HTML body (e.g. API base URL pointing at an SPA host)', async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response('<!doctype html><div id="root"></div>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    )
    await expect(fetchHealth()).rejects.toBeInstanceOf(InvalidResponseError)
  })

  it('returns only the contract fields', () => {
    expect(parseHealthResponse({ ...HEALTH_OK, extra: true })).toEqual(HEALTH_OK)
  })
})

// Independent of any local .env: the resolver is tested directly, and the module-level
// value is checked with a stubbed env and a fresh import.
describe('API base URL', () => {
  it('defaults to port 8000 on the same host as the page in development', () => {
    const onIp = { protocol: 'http:', hostname: '127.0.0.1' }
    const onLocalhost = { protocol: 'http:', hostname: 'localhost' }
    expect(resolveApiBaseUrl(undefined, true, onIp)).toBe('http://127.0.0.1:8000')
    expect(resolveApiBaseUrl('  ', true, onLocalhost)).toBe('http://localhost:8000')
    expect(resolveApiBaseUrl(undefined, true, { protocol: 'https:', hostname: 'dev.test' })).toBe(
      'https://dev.test:8000',
    )
    // Uses the real page location by default (jsdom: localhost).
    expect(resolveApiBaseUrl(undefined, true)).toBe(devApiBaseUrl(window.location))
  })

  it('falls back to localhost when there is no page', () => {
    expect(devApiBaseUrl(undefined)).toBe('http://localhost:8000')
    expect(resolveApiBaseUrl(undefined, true, { protocol: 'http:', hostname: '' })).toBe(
      'http://localhost:8000',
    )
  })

  it('the configured URL wins over the page host', () => {
    const onIp = { protocol: 'http:', hostname: '127.0.0.1' }
    expect(resolveApiBaseUrl('http://localhost:8000', true, onIp)).toBe('http://localhost:8000')
  })

  it('uses the configured URL without trailing slashes', () => {
    expect(resolveApiBaseUrl('https://api.example.com//', false)).toBe('https://api.example.com')
    expect(resolveApiBaseUrl(' https://api.example.com ', true)).toBe('https://api.example.com')
  })

  it('refuses to fall back to localhost outside development', () => {
    expect(() => resolveApiBaseUrl(undefined, false)).toThrow(/VITE_API_BASE_URL/)
    expect(() => resolveApiBaseUrl('', false)).toThrow(/VITE_API_BASE_URL/)
  })

  it('reads VITE_API_BASE_URL when the module loads', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com/')
    vi.resetModules()
    const client = await import('./client')
    expect(client.API_BASE_URL).toBe('https://api.example.com')
  })
})

describe('error details', () => {
  it('NetworkError keeps the underlying cause', async () => {
    const cause = new TypeError('Failed to fetch')
    stubFetch(() => Promise.reject(cause))

    const err = await fetchHealth().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(NetworkError)
    expect((err as NetworkError).cause).toBe(cause)
    expect((err as NetworkError).message).toBe(
      `Could not reach the backend at ${API_BASE_URL}/api/health/`,
    )
  })

  it('TimeoutError has its own message and keeps the abort as its cause', async () => {
    vi.useFakeTimers()
    stubFetch(hangingFetch)

    const result = fetchHealth({ timeoutMs: 500 }).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(500)
    const err = (await result) as TimeoutError

    expect(err.message).toBe(`No response from ${API_BASE_URL}/api/health/ within 500 ms`)
    expect(err.cause).toMatchObject({ name: 'AbortError' })
  })
})
