import { describe, it, expect } from 'vitest'
import {
  fetchCurrentUser,
  login,
  logout,
  parseUserResponse,
  register,
  toFormErrors,
  UNREACHABLE_MESSAGE,
} from './auth'
import { ApiError, InvalidResponseError, NetworkError, TimeoutError } from './client'
import {
  callsTo,
  CSRF_TOKEN,
  detailResponse,
  jsonBody,
  jsonResponse,
  pathsCalled as pathsOf,
  stubRoutes,
  USER_OK,
} from '../test/fetchMock'

const REGISTER = { name: 'Ada Lovelace', email: 'ada@example.com', password: 'x'.repeat(16) }

describe('auth requests', () => {
  it('register: fetches a CSRF token, then POSTs with it and credentials', async () => {
    const fetchFn = stubRoutes({
      '/api/auth/register/': () => jsonResponse({ user: USER_OK }, 201),
    })

    await expect(register(REGISTER)).resolves.toEqual(USER_OK)

    expect(pathsOf(fetchFn)).toEqual(['/api/auth/csrf/', '/api/auth/register/'])
    const [csrfCall, postCall] = fetchFn.mock.calls
    expect(csrfCall[1]?.method).toBe('GET')
    expect(csrfCall[1]?.credentials).toBe('include')
    expect(postCall[1]?.method).toBe('POST')
    expect(postCall[1]?.credentials).toBe('include')
    expect(postCall[1]?.headers).toMatchObject({
      'X-CSRFToken': CSRF_TOKEN,
      'Content-Type': 'application/json',
    })
    expect(jsonBody(postCall[1])).toEqual(REGISTER)
  })

  it('login: fresh CSRF token per attempt', async () => {
    const fetchFn = stubRoutes({ '/api/auth/login/': () => jsonResponse({ user: USER_OK }) })
    const input = { email: 'ada@example.com', password: 'pw' }

    await login(input)
    await login(input)

    expect(pathsOf(fetchFn)).toEqual([
      '/api/auth/csrf/',
      '/api/auth/login/',
      '/api/auth/csrf/',
      '/api/auth/login/',
    ])
    expect(jsonBody(callsTo(fetchFn, '/api/auth/login/')[0][1])).toEqual(input)
  })

  it('logout: POSTs no body and resolves on 204', async () => {
    const fetchFn = stubRoutes({
      '/api/auth/logout/': () => new Response(null, { status: 204 }),
    })
    await expect(logout()).resolves.toBeUndefined()
    const [, init] = callsTo(fetchFn, '/api/auth/logout/')[0]
    expect(init?.body).toBeUndefined()
    expect(init?.headers).toMatchObject({ 'X-CSRFToken': CSRF_TOKEN })
    expect(init?.credentials).toBe('include')
  })

  it('me: GETs with credentials; 401 is an ApiError', async () => {
    const fetchFn = stubRoutes({ '/api/auth/me/': () => jsonResponse({ user: USER_OK }) })
    await expect(fetchCurrentUser()).resolves.toEqual(USER_OK)
    expect(callsTo(fetchFn, '/api/auth/me/')[0][1]?.credentials).toBe('include')

    stubRoutes({
      '/api/auth/me/': () => detailResponse(401, 'Authentication credentials were not provided.'),
    })
    await expect(fetchCurrentUser()).rejects.toMatchObject({ name: 'ApiError', status: 401 })
  })

  it('stops before the POST when the CSRF token is missing', async () => {
    const fetchFn = stubRoutes({ '/api/auth/csrf/': () => jsonResponse({}) })
    await expect(logout()).rejects.toBeInstanceOf(InvalidResponseError)
    expect(pathsOf(fetchFn)).toEqual(['/api/auth/csrf/'])
  })
})

describe('parseUserResponse', () => {
  it('returns only the contract fields', () => {
    expect(parseUserResponse({ user: { ...USER_OK, password: 'x' } })).toEqual(USER_OK)
  })

  it.each([
    ['null', null],
    ['no user', {}],
    ['user array', { user: [] }],
    ['string id', { user: { ...USER_OK, id: '1' } }],
    ['float id', { user: { ...USER_OK, id: 1.5 } }],
    ['missing name', { user: { id: 1, email: 'a@b.co' } }],
    ['numeric email', { user: { ...USER_OK, email: 1 } }],
  ])('rejects %s', (_label, body) => {
    expect(() => parseUserResponse(body)).toThrow(InvalidResponseError)
  })
})

describe('toFormErrors', () => {
  const api = (status: number, body?: unknown, retryAfterSeconds?: number) =>
    new ApiError(status, '/api/auth/x/', { body, retryAfterSeconds })

  it('maps DRF field errors inline and into the message', () => {
    const result = toFormErrors(
      api(400, {
        email: ['An account with this email already exists.'],
        password: ['This password is too common.', 'This password is entirely numeric.'],
        unknown: ['ignored'],
      }),
    )
    expect(result.fields).toEqual({
      email: ['An account with this email already exists.'],
      password: ['This password is too common.', 'This password is entirely numeric.'],
    })
    expect(result.message).toBe(
      'An account with this email already exists. This password is too common. This password is entirely numeric.',
    )
    expect(result.retryable).toBe(false)
  })

  it('uses non_field_errors and detail as the message', () => {
    expect(toFormErrors(api(400, { non_field_errors: ['Nope.'] })).message).toBe('Nope.')
    expect(toFormErrors(api(401, { detail: 'Invalid email or password.' }))).toEqual({
      fields: {},
      message: 'Invalid email or password.',
      retryable: false,
    })
    expect(toFormErrors(api(400, { detail: 'JSON parse error - x' })).message).toBe(
      'JSON parse error - x',
    )
  })

  it('maps 429 to a wait time, without Retry', () => {
    const detail = { detail: 'Request was throttled. Expected available in 30 seconds.' }
    expect(toFormErrors(api(429, detail, 30))).toEqual({
      fields: {},
      message: 'Too many attempts. Please try again in 30 seconds.',
      retryable: false,
    })
    expect(toFormErrors(api(429, detail, 1)).message).toBe(
      'Too many attempts. Please try again in 1 second.',
    )
    expect(toFormErrors(api(429)).message).toBe('Too many attempts. Please try again later.')
    expect(toFormErrors(api(429, { detail: 'Slow down.' })).message).toBe(
      'Too many attempts. Please try again later.',
    )
  })

  it('reads the wait from the detail text when Retry-After is not readable (CORS)', () => {
    const detail = (n: string) => ({ detail: `Request was throttled. Expected available in ${n}.` })
    expect(toFormErrors(api(429, detail('42 seconds'))).message).toBe(
      'Too many attempts. Please try again in 42 seconds.',
    )
    expect(toFormErrors(api(429, detail('1 second'))).message).toBe(
      'Too many attempts. Please try again in 1 second.',
    )
  })

  it('gives CSRF failures an actionable message', () => {
    expect(toFormErrors(api(403, { detail: 'CSRF Failed: CSRF token missing.' })).message).toMatch(
      /security check.*reload/i,
    )
  })

  it('reports other statuses without a usable body', () => {
    expect(toFormErrors(api(500)).message).toBe(
      'Server error (status 500). Please try again later.',
    )
    expect(toFormErrors(api(404, '<html>')).message).toBe(
      'The server responded with status 404. Please try again.',
    )
  })

  it('marks only "no answer" errors as retryable', () => {
    expect(toFormErrors(new NetworkError('u'))).toEqual({
      fields: {},
      message: UNREACHABLE_MESSAGE,
      retryable: true,
    })
    expect(toFormErrors(new TimeoutError('u', 10)).retryable).toBe(true)
    expect(toFormErrors(new InvalidResponseError('/x', 'bad'))).toEqual({
      fields: {},
      message: 'The server sent an unexpected response.',
      retryable: false,
    })
    expect(toFormErrors(new Error('boom')).message).toBe('Something went wrong. Please try again.')
  })
})
