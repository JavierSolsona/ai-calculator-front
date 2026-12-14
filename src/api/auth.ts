import {
  ApiError,
  getJson,
  InvalidResponseError,
  NetworkError,
  postJson,
  type RequestOptions,
} from './client'

// Contract: tasks/register-login/api-contract.md. Paths keep the trailing slash.
const CSRF_PATH = '/api/auth/csrf/'
const REGISTER_PATH = '/api/auth/register/'
const LOGIN_PATH = '/api/auth/login/'
const LOGOUT_PATH = '/api/auth/logout/'
const ME_PATH = '/api/auth/me/'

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'string')
}

/** Checks `{"user": {id, name, email}}`; throws `InvalidResponseError` if it doesn't match. */
export function parseUserResponse(body: unknown, path = ME_PATH): User {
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

const AUTH_OPTIONS = { credentials: 'include' } as const

/** Gets a CSRF token (and sets the `csrftoken` cookie). Fetched before every POST, since
 * login and logout rotate it. */
async function fetchCsrfToken(options: RequestOptions = {}): Promise<string> {
  const body = await getJson(CSRF_PATH, { ...options, ...AUTH_OPTIONS })
  const token = isRecord(body) ? body.csrfToken : undefined
  if (typeof token !== 'string' || token.length === 0) {
    throw new InvalidResponseError(CSRF_PATH, 'csrfToken must be a non-empty string')
  }
  return token
}

async function postWithCsrf(path: string, body: unknown, options: RequestOptions) {
  const token = await fetchCsrfToken(options)
  return postJson(path, body, {
    ...options,
    ...AUTH_OPTIONS,
    headers: { ...options.headers, 'X-CSRFToken': token },
  })
}

/** Creates an account. Does not log the user in. */
export async function register(input: RegisterInput, options: RequestOptions = {}): Promise<User> {
  return parseUserResponse(await postWithCsrf(REGISTER_PATH, input, options), REGISTER_PATH)
}

/** Starts a session (sets the `sessionid` cookie). */
export async function login(input: LoginInput, options: RequestOptions = {}): Promise<User> {
  return parseUserResponse(await postWithCsrf(LOGIN_PATH, input, options), LOGIN_PATH)
}

/** Ends the session. Resolves on 204; a 401 (already logged out) is an `ApiError`. */
export async function logout(options: RequestOptions = {}): Promise<void> {
  await postWithCsrf(LOGOUT_PATH, undefined, options)
}

/** The logged-in user; `ApiError` 401 when there is no session. */
export async function fetchCurrentUser(options: RequestOptions = {}): Promise<User> {
  return parseUserResponse(await getJson(ME_PATH, { ...options, ...AUTH_OPTIONS }))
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
