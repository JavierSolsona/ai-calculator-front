import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  API_BASE_URL,
  ApiError,
  DEFAULT_TIMEOUT_MS,
  deleteJson,
  devApiBaseUrl,
  getJson,
  InvalidResponseError,
  NetworkError,
  postJson,
  resolveApiBaseUrl,
  TimeoutError,
} from './client'
import {
  detailResponse,
  hangingFetch,
  htmlResponse,
  jsonResponse,
  stubFetch,
} from '../test/fetchMock'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('postJson', () => {
  it('POSTs a JSON body with headers and credentials', async () => {
    const fetchFn = stubFetch(() => Promise.resolve(jsonResponse({ ok: true }, 201)))

    await expect(
      postJson('/api/x/', { a: 1 }, { credentials: 'include', headers: { 'X-CSRFToken': 't' } }),
    ).resolves.toEqual({ ok: true })

    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(`${API_BASE_URL}/api/x/`)
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe('{"a":1}')
    expect(init?.credentials).toBe('include')
    expect(init?.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRFToken': 't',
    })
  })

  it('sends no body and no Content-Type when body is omitted', async () => {
    const fetchFn = stubFetch(() => Promise.resolve(new Response(null, { status: 204 })))

    await expect(postJson('/api/x/')).resolves.toBeUndefined()

    const init = fetchFn.mock.calls[0][1]
    expect(init?.body).toBeUndefined()
    expect(init?.credentials).toBeUndefined()
    expect(init?.headers).toEqual({ Accept: 'application/json' })
  })

  it('parses a JSON error body into ApiError.body', async () => {
    stubFetch(() => Promise.resolve(jsonResponse({ email: ['Bad.'] }, 400)))

    const err = await postJson('/api/x/', {}).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 400, body: { email: ['Bad.'] } })
    expect((err as ApiError).retryAfterSeconds).toBeUndefined()
  })

  it('does not parse an HTML error page', async () => {
    const res = htmlResponse(403)
    const jsonSpy = vi.spyOn(res, 'json')
    stubFetch(() => Promise.resolve(res))

    const err = await postJson('/api/x/', {}).catch((e: unknown) => e)
    expect(err).toMatchObject({ status: 403, body: undefined })
    expect(jsonSpy).not.toHaveBeenCalled()
  })

  it('keeps the status when a JSON error body is malformed', async () => {
    stubFetch(() =>
      Promise.resolve(
        new Response('{oops', { status: 500, headers: { 'Content-Type': 'application/json' } }),
      ),
    )
    await expect(postJson('/api/x/', {})).rejects.toMatchObject({ status: 500, body: undefined })
  })

  it('reads Retry-After in seconds and ignores other forms', async () => {
    stubFetch(() => Promise.resolve(detailResponse(429, 'Throttled.', { 'Retry-After': '30' })))
    await expect(postJson('/api/x/', {})).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 30,
      body: { detail: 'Throttled.' },
    })

    stubFetch(() =>
      Promise.resolve(
        detailResponse(429, 'Throttled.', { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' }),
      ),
    )
    const err = (await postJson('/api/x/', {}).catch((e: unknown) => e)) as ApiError
    expect(err.retryAfterSeconds).toBeUndefined()
  })

  it('maps network failures and timeouts', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(postJson('/api/x/', {})).rejects.toBeInstanceOf(NetworkError)

    vi.useFakeTimers()
    stubFetch(hangingFetch)
    const result = postJson('/api/x/', {}, { timeoutMs: 100 }).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(100)
    expect(await result).toBeInstanceOf(TimeoutError)
  })

  it('rejects a 2xx body that is not JSON', async () => {
    stubFetch(() => Promise.resolve(new Response('nope', { status: 200 })))
    await expect(postJson('/api/x/', {})).rejects.toBeInstanceOf(InvalidResponseError)
  })
})

describe('deleteJson', () => {
  it('sends DELETE with no body, credentials and headers; 204 resolves to undefined', async () => {
    const fetchFn = stubFetch(() => Promise.resolve(new Response(null, { status: 204 })))

    await expect(
      deleteJson('/api/x/7/', { credentials: 'include', headers: { 'X-CSRFToken': 't' } }),
    ).resolves.toBeUndefined()

    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe(`${API_BASE_URL}/api/x/7/`)
    expect(init?.method).toBe('DELETE')
    expect(init?.body).toBeUndefined()
    expect(init?.credentials).toBe('include')
    expect(init?.headers).toEqual({ Accept: 'application/json', 'X-CSRFToken': 't' })
  })

  it('maps errors like the other helpers', async () => {
    stubFetch(() => Promise.resolve(detailResponse(404, 'Not found.')))
    await expect(deleteJson('/api/x/7/')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      body: { detail: 'Not found.' },
    })

    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(deleteJson('/api/x/7/')).rejects.toBeInstanceOf(NetworkError)
  })
})

describe('getJson', () => {
  it('keeps a query string after the trailing slash', async () => {
    const fetchFn = stubFetch(() => Promise.resolve(jsonResponse({})))
    await getJson('/api/y/?page=2&from=2026-12-14T00%3A00%3A00%2B01%3A00')
    expect(fetchFn.mock.calls[0][0]).toBe(
      `${API_BASE_URL}/api/y/?page=2&from=2026-12-14T00%3A00%3A00%2B01%3A00`,
    )
  })

  it('passes credentials and headers when asked', async () => {
    const fetchFn = stubFetch(() => Promise.resolve(jsonResponse({})))
    await getJson('/api/y/', { credentials: 'include', headers: { 'X-Test': '1' } })
    const init = fetchFn.mock.calls[0][1]
    expect(init?.credentials).toBe('include')
    expect(init?.headers).toEqual({ Accept: 'application/json', 'X-Test': '1' })
  })

  it('returns undefined for 204', async () => {
    stubFetch(() => Promise.resolve(new Response(null, { status: 204 })))
    await expect(getJson('/api/y/')).resolves.toBeUndefined()
  })

  it('a caller abort while reading an error body stays an AbortError', async () => {
    const controller = new AbortController()
    const res = jsonResponse({}, 400)
    vi.spyOn(res, 'json').mockImplementation(() => {
      controller.abort()
      return Promise.reject(new DOMException('Aborted', 'AbortError'))
    })
    stubFetch(() => Promise.resolve(res))
    await expect(getJson('/api/y/', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
  })
})

describe('request timeout', () => {
  it(`fails with TimeoutError after ${String(DEFAULT_TIMEOUT_MS)} ms without a response`, async () => {
    vi.useFakeTimers()
    stubFetch(hangingFetch)

    const result = getJson('/api/operations/').catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1)
    expect(vi.getTimerCount()).toBe(1) // still waiting
    await vi.advanceTimersByTimeAsync(1)

    const err = await result
    expect(err).toBeInstanceOf(TimeoutError)
    expect(err).toBeInstanceOf(NetworkError) // treated as "backend unavailable"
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
