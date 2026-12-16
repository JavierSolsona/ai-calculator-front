import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { ApiError, InvalidResponseError } from './client'
import {
  createOperation,
  dayRange,
  deleteOperation,
  formatExpression,
  isValidDate,
  listOperations,
  parseOperationResponse,
  parseOperationsPage,
  todayString,
  toLocalIsoString,
  validationMessages,
} from './operations'
import {
  callsTo,
  CSRF_TOKEN,
  detailResponse,
  jsonBody,
  jsonResponse,
  operation,
  OPERATIONS,
  pageBody,
  pathsCalled,
  queriesTo,
  stubRoutes,
} from '../test/fetchMock'

/** Runs the tests in a fixed time zone with DST (Node re-reads TZ when it changes). */
function useTimeZone(tz: string) {
  beforeEach(() => {
    vi.stubEnv('TZ', tz)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })
}

describe('dates', () => {
  useTimeZone('Europe/Madrid')

  it('formats local ISO strings with the offset', () => {
    expect(toLocalIsoString(new Date(2026, 11, 14))).toBe('2026-12-14T00:00:00+01:00')
    expect(toLocalIsoString(new Date(2026, 6, 1, 9, 5, 7))).toBe('2026-07-01T09:05:07+02:00')
  })

  it('a single day is local midnight to the next local midnight', () => {
    const { from, to } = dayRange('2026-12-14', '2026-12-14')
    expect(from && toLocalIsoString(from)).toBe('2026-12-14T00:00:00+01:00')
    expect(to && toLocalIsoString(to)).toBe('2026-12-15T00:00:00+01:00')
  })

  it('a range includes both days', () => {
    const { from, to } = dayRange('2026-12-01', '2026-12-14')
    expect(from && toLocalIsoString(from)).toBe('2026-12-01T00:00:00+01:00')
    expect(to && toLocalIsoString(to)).toBe('2026-12-15T00:00:00+01:00')
  })

  it('handles DST days (23 and 25 hour days)', () => {
    const spring = dayRange('2026-03-29', '2026-03-29')
    expect(spring.from && toLocalIsoString(spring.from)).toBe('2026-03-29T00:00:00+01:00')
    expect(spring.to && toLocalIsoString(spring.to)).toBe('2026-03-30T00:00:00+02:00')
    expect(Number(spring.to) - Number(spring.from)).toBe(23 * 3600_000)

    const autumn = dayRange('2026-10-25', '2026-10-25')
    expect(autumn.to && toLocalIsoString(autumn.to)).toBe('2026-10-26T00:00:00+01:00')
    expect(Number(autumn.to) - Number(autumn.from)).toBe(25 * 3600_000)
  })

  it('crosses month and year ends', () => {
    const { to } = dayRange(undefined, '2026-12-31')
    expect(to && toLocalIsoString(to)).toBe('2027-01-01T00:00:00+01:00')
  })

  it('leaves missing or invalid bounds open', () => {
    expect(dayRange()).toEqual({ from: undefined, to: undefined })
    expect(dayRange('2026-12-01')).toMatchObject({ to: undefined })
    expect(dayRange('2026-02-30', 'nope')).toEqual({ from: undefined, to: undefined })
  })

  it('validates calendar dates', () => {
    expect(isValidDate('2026-12-14')).toBe(true)
    expect(isValidDate('2028-02-29')).toBe(true)
    expect(isValidDate('2026-02-29')).toBe(false)
    expect(isValidDate('2026-13-01')).toBe(false)
    expect(isValidDate('2026-1-01')).toBe(false)
    expect(isValidDate('2026-12-14T00:00')).toBe(false)
    expect(isValidDate('')).toBe(false)
  })

  it('today is the local date', () => {
    expect(todayString(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })

  it('rounds historical offsets that are not whole minutes, keeping the instant', () => {
    // Before 1901 Madrid used local mean time (−0:14:44), a fractional number of minutes.
    const midnight = new Date(1850, 0, 1)
    const text = toLocalIsoString(midnight)
    expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/)
    expect(Date.parse(text)).toBe(Math.floor(midnight.getTime() / 1000) * 1000)
  })

  it('formats negative offsets', () => {
    vi.stubEnv('TZ', 'America/New_York')
    expect(toLocalIsoString(new Date(2026, 11, 14))).toBe('2026-12-14T00:00:00-05:00')
  })
})

describe('listOperations', () => {
  useTimeZone('Asia/Kolkata')

  it('GETs the page with credentials and encodes the date bounds with their offset', async () => {
    const fetchFn = stubRoutes({ [OPERATIONS]: () => jsonResponse(pageBody([operation()])) })

    const result = await listOperations({
      page: 2,
      pageSize: 25,
      ...dayRange('2026-12-14', '2026-12-14'),
    })

    expect(result).toEqual({
      operations: [operation()],
      count: 1,
      page: 1,
      pageSize: 10,
      totalPages: 1,
    })
    const [[input, init]] = callsTo(fetchFn, OPERATIONS)
    expect(init?.method).toBe('GET')
    expect(init?.credentials).toBe('include')
    // The "+" of the offset must reach the backend as %2B, not as a space.
    expect(input).toEqual(expect.stringContaining('from=2026-12-14T00%3A00%3A00%2B05%3A30'))
    expect(input).toEqual(expect.stringContaining(`${OPERATIONS}?page=2&page_size=25&`))
    const [query] = queriesTo(fetchFn, OPERATIONS)
    expect(query.get('from')).toBe('2026-12-14T00:00:00+05:30')
    expect(query.get('to')).toBe('2026-12-15T00:00:00+05:30')
  })

  it('sends no date params without a filter', async () => {
    const fetchFn = stubRoutes({ [OPERATIONS]: () => jsonResponse(pageBody([])) })
    await listOperations({ page: 1, pageSize: 10 })
    const [query] = queriesTo(fetchFn, OPERATIONS)
    expect([...query.keys()]).toEqual(['page', 'page_size'])
  })

  it('rejects a malformed page', async () => {
    stubRoutes({ [OPERATIONS]: () => jsonResponse({ results: [] }) })
    await expect(listOperations({ page: 1, pageSize: 10 })).rejects.toBeInstanceOf(
      InvalidResponseError,
    )
  })
})

describe('createOperation / deleteOperation', () => {
  it('POSTs only the expression with a fresh CSRF token', async () => {
    const stored = operation({ id: 9, expression: '(7 + 5) * 2 - 4 / 2', result: '22' })
    const fetchFn = stubRoutes({ [OPERATIONS]: () => jsonResponse({ operation: stored }, 201) })

    const input = { expression: '(7 + 5) * 2 - 4 / 2', extra: 'ignored' }
    await expect(createOperation(input)).resolves.toEqual(stored)

    expect(pathsCalled(fetchFn)).toEqual(['/api/auth/csrf/', OPERATIONS])
    const [, init] = callsTo(fetchFn, OPERATIONS)[0]
    expect(init?.method).toBe('POST')
    expect(init?.credentials).toBe('include')
    expect(init?.headers).toMatchObject({ 'X-CSRFToken': CSRF_TOKEN })
    expect(jsonBody(init)).toEqual({ expression: '(7 + 5) * 2 - 4 / 2' })
  })

  it('a 400 is an ApiError with the field messages', async () => {
    stubRoutes({
      [OPERATIONS]: () => jsonResponse({ expression: ['Cannot divide by zero.'] }, 400),
    })
    const error = await createOperation({ expression: '5 / (2 - 2)' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(validationMessages(error)).toEqual(['Cannot divide by zero.'])
  })

  it('DELETEs /api/operations/{id}/ with a CSRF token', async () => {
    const fetchFn = stubRoutes({ '/api/operations/42/': () => new Response(null, { status: 204 }) })
    await expect(deleteOperation(42)).resolves.toBeUndefined()
    expect(pathsCalled(fetchFn)).toEqual(['/api/auth/csrf/', '/api/operations/42/'])
    const [, init] = callsTo(fetchFn, '/api/operations/42/')[0]
    expect(init?.method).toBe('DELETE')
    expect(init?.credentials).toBe('include')
    expect(init?.headers).toMatchObject({ 'X-CSRFToken': CSRF_TOKEN })
  })

  it('a 404 on DELETE is an ApiError', async () => {
    stubRoutes({ '/api/operations/42/': () => detailResponse(404, 'Not found.') })
    await expect(deleteOperation(42)).rejects.toMatchObject({ status: 404 })
  })
})

/** The Operation object before add-calculator-capabilities (no `expression`). */
const LEGACY_OPERATION = {
  id: 1,
  operand_a: '10',
  operator: '/',
  operand_b: '3',
  result: '3.3333333333',
  created_at: '2026-12-14T10:15:30Z',
}

describe('validators', () => {
  it.each([
    ['not an object', null],
    ['no operation', {}],
    ['string id', { operation: { ...operation(), id: '1' } }],
    ['missing expression', { operation: { ...operation(), expression: undefined } }],
    ['numeric expression', { operation: { ...operation(), expression: 5 } }],
    ['empty expression', { operation: { ...operation(), expression: '' } }],
    ['legacy object', { operation: LEGACY_OPERATION }],
    ['numeric result', { operation: { ...operation(), result: 3 } }],
    ['bad date', { operation: { ...operation(), created_at: 'yesterday' } }],
  ])('parseOperationResponse rejects %s', (_label, body) => {
    expect(() => parseOperationResponse(body)).toThrow(InvalidResponseError)
  })

  it.each([
    ['null', null],
    ['no operations array', { ...pageBody([]), operations: undefined }],
    ['string count', { ...pageBody([]), count: '0' }],
    ['negative page', { ...pageBody([]), page: -1 }],
    ['missing total_pages', { ...pageBody([]), total_pages: undefined }],
    ['bad row', pageBody([{ ...operation(), expression: 10 } as never])],
  ])('parseOperationsPage rejects %s', (_label, body) => {
    expect(() => parseOperationsPage(body)).toThrow(InvalidResponseError)
  })

  it('parses the Operation object and drops unknown fields', () => {
    const op = operation({ expression: '(2 + 3) * 4', result: '20' })
    expect(parseOperationResponse({ operation: { ...op, user: 1, operator: null } })).toEqual(op)
    expect(parseOperationsPage(pageBody([op])).operations).toEqual([op])
  })

  it('validationMessages reads only DRF 400 field lists', () => {
    const api = (status: number, body: unknown) => new ApiError(status, OPERATIONS, { body })
    expect(
      validationMessages(api(400, { from: ['Bad from.'], non_field_errors: ['Order.'] })),
    ).toEqual(['Bad from.', 'Order.'])
    expect(validationMessages(api(400, { detail: 'JSON parse error' }))).toEqual([])
    expect(validationMessages(api(500, { expression: ['x'] }))).toEqual([])
    expect(validationMessages(new Error('boom'))).toEqual([])
  })

  it('formats binary operators with display symbols; a unary minus stays a hyphen', () => {
    expect(formatExpression('10 / 3')).toBe('10 ÷ 3')
    expect(formatExpression('2 * 3')).toBe('2 × 3')
    expect(formatExpression('2 - 3 - 4')).toBe('2 − 3 − 4')
    expect(formatExpression('(7 + 5) * 2 - 4 / 2')).toBe('(7 + 5) × 2 − 4 ÷ 2')
    expect(formatExpression('-3 + 2')).toBe('-3 + 2')
    expect(formatExpression('5 - -2')).toBe('5 − -2')
    expect(formatExpression('2 * -3 / (-1 - -4)')).toBe('2 × -3 ÷ (-1 − -4)')
  })
})
