import { afterEach, describe, it, expect, vi } from 'vitest'
import { fetchHealth, parseHealthResponse } from './health'
import {
  API_BASE_URL,
  ApiError,
  DEFAULT_TIMEOUT_MS,
  InvalidResponseError,
  NetworkError,
  TimeoutError,
} from './client'
import { HEALTH_OK, hangingFetch, htmlResponse, jsonResponse, stubFetch } from '../test/fetchMock'

afterEach(() => {
  vi.useRealTimers()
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

  it('defaults to the local dev backend', () => {
    expect(API_BASE_URL).toBe('http://localhost:8000')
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
    stubFetch(() =>
      Promise.resolve(new Response(null, { status: 405, headers: { Allow: 'GET' } })),
    )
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
