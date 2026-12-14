import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  API_BASE_URL,
  ApiError,
  getJson,
  InvalidResponseError,
  NetworkError,
  postJson,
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

describe('getJson', () => {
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
