import {
  ApiError,
  getJson,
  InvalidResponseError,
  NetworkError,
  type RequestOptions,
} from './client'
import { sendWithCsrf, SESSION_OPTIONS } from './csrf'
import { isRecord, isStringArray } from './json'

// Contracts: tasks/register-login/api-contract.md and tasks/calculator/api-contract.md
// (session/). Paths keep the trailing slash.
const REGISTER_PATH = '/api/auth/register/'
const LOGIN_PATH = '/api/auth/login/'
const LOGOUT_PATH = '/api/auth/logout/'
const SESSION_PATH = '/api/auth/session/'

/** The logged-in user as returned by the backend. Never includes the password. */
export interface User {
  id: number
  name: string
  email: string
}

export interface RegisterInput {
  name: string
  email: string
  password: string
}

export interface LoginInput {
  email: string
  password: string
}

export type AuthField = 'name' | 'email' | 'password'

/** Errors ready for a form: inline per-field messages plus one summary for the snackbar. */
export interface FormErrors {
  fields: Partial<Record<AuthField, string[]>>
  message?: string
  /** True only when the backend did not answer (network error or timeout). */
  retryable: boolean
}

/** Copy shown when the backend does not answer; the UI offers Retry with it. */
export const UNREACHABLE_MESSAGE =
  'Could not reach the server. Check your connection and try again.'

/** The backend's duplicate-email message (api-contract.md, register 400). */
export const DUPLICATE_EMAIL_MESSAGE = 'An account with this email already exists.'

const AUTH_FIELDS: readonly AuthField[] = ['name', 'email', 'password']

/** Checks `{"user": {id, name, email}}`; throws `InvalidResponseError` if it doesn't match. */
export function parseUserResponse(body: unknown, path = LOGIN_PATH): User {
  const user = isRecord(body) ? body.user : undefined
  if (!isRecord(user)) throw new InvalidResponseError(path, 'body has no "user" object')
  const { id, name, email } = user
  if (typeof id !== 'number' || !Number.isInteger(id)) {
    throw new InvalidResponseError(path, 'user.id must be an integer')
  }
  if (typeof name !== 'string' || typeof email !== 'string') {
    throw new InvalidResponseError(path, 'user.name and user.email must be strings')
  }
  return { id, name, email }
}

/** Creates an account. Does not log the user in. */
export async function register(input: RegisterInput, options: RequestOptions = {}): Promise<User> {
  return parseUserResponse(await sendWithCsrf('POST', REGISTER_PATH, input, options), REGISTER_PATH)
}

/** Starts a session (sets the `sessionid` cookie). */
export async function login(input: LoginInput, options: RequestOptions = {}): Promise<User> {
  return parseUserResponse(await sendWithCsrf('POST', LOGIN_PATH, input, options), LOGIN_PATH)
}

/** Ends the session. Resolves on 204; a 401 (already logged out) is an `ApiError`. */
export async function logout(options: RequestOptions = {}): Promise<void> {
  await sendWithCsrf('POST', LOGOUT_PATH, undefined, options)
}

/**
 * Checks `{"authenticated": true, "user": {…}}` or `{"authenticated": false, "user": null}`.
 * Any other combination throws `InvalidResponseError`.
 */
export function parseSessionResponse(body: unknown): User | null {
  if (!isRecord(body) || typeof body.authenticated !== 'boolean') {
    throw new InvalidResponseError(SESSION_PATH, '"authenticated" must be a boolean')
  }
  if (!body.authenticated) {
    if (body.user !== null) {
      throw new InvalidResponseError(SESSION_PATH, '"user" must be null when not authenticated')
    }
    return null
  }
  return parseUserResponse(body, SESSION_PATH)
}

/**
 * The logged-in user, or `null` without a session. `GET /api/auth/session/` answers 200 in
 * both cases, so a logged-out visit logs no 401 in the browser console.
 */
export async function fetchSession(options: RequestOptions = {}): Promise<User | null> {
  return parseSessionResponse(await getJson(SESSION_PATH, { ...options, ...SESSION_OPTIONS }))
}

function throttledMessage(seconds: number | undefined): string {
  if (seconds === undefined) return 'Too many attempts. Please try again later.'
  return `Too many attempts. Please try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`
}

/**
 * Seconds to wait after a 429. Prefers `Retry-After`, but a cross-origin page can only read
 * that header if the backend lists it in `Access-Control-Expose-Headers`; otherwise it falls
 * back to DRF's documented text "Expected available in N seconds."
 */
function throttleWaitSeconds(error: ApiError): number | undefined {
  if (error.retryAfterSeconds !== undefined) return error.retryAfterSeconds
  const detail = isRecord(error.body) ? error.body.detail : undefined
  if (typeof detail !== 'string') return undefined
  const match = /available in (\d+) seconds?/i.exec(detail)
  return match ? Number(match[1]) : undefined
}

function apiErrorMessage(error: ApiError, fields: FormErrors['fields']): string {
  if (error.status === 429) return throttledMessage(throttleWaitSeconds(error))
  const body = isRecord(error.body) ? error.body : {}
  if (isStringArray(body.non_field_errors)) return body.non_field_errors.join(' ')
  // CSRF failures carry technical text; give the user something they can act on.
  if (error.status === 403) {
    return 'The request was rejected by a security check. Reload the page and try again.'
  }
  if (typeof body.detail === 'string' && body.detail.length > 0) return body.detail
  const fieldMessages = Object.values(fields).flat()
  if (fieldMessages.length > 0) return fieldMessages.join(' ')
  if (error.status >= 500) return `Server error (status ${error.status}). Please try again later.`
  return `The server responded with status ${error.status}. Please try again.`
}

/** Maps any error from the auth calls to inline field errors and one snackbar message. */
export function toFormErrors(error: unknown): FormErrors {
  if (error instanceof ApiError) {
    const fields: FormErrors['fields'] = {}
    if (error.status === 400 && isRecord(error.body)) {
      for (const field of AUTH_FIELDS) {
        const messages = error.body[field]
        if (isStringArray(messages)) fields[field] = messages
      }
    }
    return { fields, message: apiErrorMessage(error, fields), retryable: false }
  }
  // TimeoutError is a kind of NetworkError: in both cases the backend did not answer.
  if (error instanceof NetworkError) {
    return { fields: {}, message: UNREACHABLE_MESSAGE, retryable: true }
  }
  if (error instanceof InvalidResponseError) {
    return { fields: {}, message: 'The server sent an unexpected response.', retryable: false }
  }
  return { fields: {}, message: 'Something went wrong. Please try again.', retryable: false }
}
