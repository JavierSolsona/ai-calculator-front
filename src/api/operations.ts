import { ApiError, getJson, InvalidResponseError, type RequestOptions } from './client'
import { sendWithCsrf, SESSION_OPTIONS } from './csrf'
import { isRecord, isStringArray } from './json'

// Contract: tasks/add-calculator-capabilities/api-contract.md (Operation object and POST),
// tasks/calculator/api-contract.md (the rest). Paths keep the trailing slash.
const OPERATIONS_PATH = '/api/operations/'

export type Operator = '+' | '-' | '*' | '/'

/** One stored operation. Decimals are strings in plain notation (e.g. `"3.3333333333"`). */
export interface Operation {
  id: number
  /**
   * Canonical ASCII expression, e.g. `"(7 + 5) * 2 - 4 / 2"`: one space around each binary
   * operator, a unary minus attached to its number (`"5 - -2"`).
   */
  expression: string
  result: string
  /** ISO 8601 in UTC. */
  created_at: string
}

export interface OperationInput {
  /** ASCII expression with 2 to 5 numbers, e.g. `"(2 + 3) * 4"`. */
  expression: string
}

export interface OperationsPage {
  operations: Operation[]
  count: number
  page: number
  pageSize: number
  totalPages: number
}

interface ListQuery {
  page: number
  pageSize: number
  /** Inclusive lower bound on `created_at`. */
  from?: Date
  /** Exclusive upper bound on `created_at`. */
  to?: Date
}

/** How an operator is shown to the user. */
export const OPERATOR_SYMBOLS: Record<Operator, string> = {
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
}

/**
 * A binary operator: always surrounded by single spaces in the canonical form. No
 * lookbehind, which Safari only supports from 16.4.
 */
const BINARY_OPERATOR = / ([-*/]) /g

/**
 * `(7 + 5) × 2 − 4 ÷ 2`, as shown in the calculator and the history table. Only binary
 * operators get display symbols; a unary minus stays a hyphen, as in results
 * (`5 - -2` → `5 − -2`).
 */
export function formatExpression(expression: string): string {
  return expression.replace(
    BINARY_OPERATOR,
    (_match, op: string) => ` ${OPERATOR_SYMBOLS[op as Operator]} `,
  )
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/** Checks one Operation object; throws `InvalidResponseError` if it doesn't match. */
function parseOperation(value: unknown, path: string): Operation {
  if (!isRecord(value)) throw new InvalidResponseError(path, 'operation must be an object')
  const { id, expression, result, created_at } = value
  if (typeof id !== 'number' || !Number.isInteger(id)) {
    throw new InvalidResponseError(path, 'operation.id must be an integer')
  }
  if (typeof expression !== 'string' || expression === '') {
    throw new InvalidResponseError(path, 'operation.expression must be a non-empty string')
  }
  if (typeof result !== 'string') {
    throw new InvalidResponseError(path, 'operation.result must be a string')
  }
  if (typeof created_at !== 'string' || Number.isNaN(Date.parse(created_at))) {
    throw new InvalidResponseError(path, 'operation.created_at must be a date-time string')
  }
  return { id, expression, result, created_at }
}

/** Checks `{"operation": Operation}` (POST 201). */
export function parseOperationResponse(body: unknown): Operation {
  if (!isRecord(body)) throw new InvalidResponseError(OPERATIONS_PATH, 'body must be an object')
  return parseOperation(body.operation, OPERATIONS_PATH)
}

/** Checks the paginated list `{"operations": [...], "count", "page", "page_size", "total_pages"}`. */
export function parseOperationsPage(body: unknown): OperationsPage {
  if (!isRecord(body) || !Array.isArray(body.operations)) {
    throw new InvalidResponseError(OPERATIONS_PATH, 'body has no "operations" array')
  }
  const { count, page, page_size, total_pages } = body
  if (
    !isNonNegativeInteger(count) ||
    !isNonNegativeInteger(page) ||
    !isNonNegativeInteger(page_size) ||
    !isNonNegativeInteger(total_pages)
  ) {
    throw new InvalidResponseError(
      OPERATIONS_PATH,
      'count, page, page_size and total_pages must be non-negative integers',
    )
  }
  return {
    operations: body.operations.map((op) => parseOperation(op, OPERATIONS_PATH)),
    count,
    page,
    pageSize: page_size,
    totalPages: total_pages,
  }
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/**
 * ISO 8601 in the **local** time zone with its offset, e.g. `2026-12-14T00:00:00+01:00`
 * (`toISOString()` would give the same instant in UTC). Seconds precision.
 *
 * Historical local-mean-time offsets (usually before ~1900) are not whole minutes (e.g.
 * Madrid's −0:14:44), which ISO 8601 offsets cannot express. The offset is rounded to whole
 * minutes and the clock time is written for that offset, so the string is still valid and
 * names the same instant (e.g. `1849-12-31T23:59:44-00:15`).
 */
export function toLocalIsoString(date: Date): string {
  const offset = Math.round(-date.getTimezoneOffset())
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  // The UTC fields of the shifted time are the clock time at `offset`.
  const local = new Date(date.getTime() + offset * 60_000)
  return (
    `${pad(local.getUTCFullYear(), 4)}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}` +
    `T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Local midnight of a `YYYY-MM-DD` date plus `addDays`, or `null` if it is not a real date. */
function localMidnight(value: string, addDays = 0): Date | null {
  const match = DATE_RE.exec(value)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(year, month - 1, day)
  // `new Date` rolls invalid dates over (2026-02-30 → March 2); reject those.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  if (addDays) date.setDate(date.getDate() + addDays)
  return date
}

/** True for a `YYYY-MM-DD` string that is a real calendar date. */
export function isValidDate(value: string): boolean {
  return localMidnight(value) !== null
}

/** Today as `YYYY-MM-DD` in the local time zone (for the date inputs' `max`). */
export function todayString(now = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * Turns date-input values (`YYYY-MM-DD`, both days inclusive) into the API's half-open
 * interval of **local** days: `[fromDate 00:00, (toDate + 1 day) 00:00)`. A single day is
 * `dayRange(d, d)`. A missing or invalid bound is left open (`undefined`).
 */
export function dayRange(fromDate?: string, toDate?: string): { from?: Date; to?: Date } {
  return {
    from: fromDate ? (localMidnight(fromDate) ?? undefined) : undefined,
    to: toDate ? (localMidnight(toDate, 1) ?? undefined) : undefined,
  }
}

/** The current user's non-deleted operations, newest first, one page at a time. */
export async function listOperations(
  { page, pageSize, from, to }: ListQuery,
  options: RequestOptions = {},
): Promise<OperationsPage> {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) })
  // URLSearchParams encodes the offset's "+" as %2B, which the backend requires.
  if (from) params.set('from', toLocalIsoString(from))
  if (to) params.set('to', toLocalIsoString(to))
  const body = await getJson(`${OPERATIONS_PATH}?${params.toString()}`, {
    ...options,
    ...SESSION_OPTIONS,
  })
  return parseOperationsPage(body)
}

/** Computes and stores an expression; the result comes from the backend. */
export async function createOperation(
  input: OperationInput,
  options: RequestOptions = {},
): Promise<Operation> {
  // Only the contract field; numbers stay text (no float rounding on the way).
  const body: OperationInput = { expression: input.expression }
  return parseOperationResponse(await sendWithCsrf('POST', OPERATIONS_PATH, body, options))
}

/** Soft-deletes one operation. A 404 (already gone, or not the user's) is an `ApiError`. */
export async function deleteOperation(id: number, options: RequestOptions = {}): Promise<void> {
  await sendWithCsrf('DELETE', `${OPERATIONS_PATH}${String(id)}/`, undefined, options)
}

/**
 * Validation messages from a DRF 400 body (`{"expression": ["Cannot divide by zero."]}`,
 * `{"non_field_errors": [...]}`, `{"from": [...]}`), joined in body order. Empty when the
 * error is not a 400 with field messages.
 */
export function validationMessages(error: unknown): string[] {
  if (!(error instanceof ApiError) || error.status !== 400 || !isRecord(error.body)) return []
  return Object.values(error.body).flatMap((messages) => (isStringArray(messages) ? messages : []))
}
