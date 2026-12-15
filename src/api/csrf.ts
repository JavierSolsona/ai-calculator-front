import { deleteJson, getJson, InvalidResponseError, postJson, type RequestOptions } from './client'
import { isRecord } from './json'

const CSRF_PATH = '/api/auth/csrf/'

/** Every call that needs the session cookie sends it. */
export const SESSION_OPTIONS = { credentials: 'include' } as const

/** Gets a CSRF token (and sets the `csrftoken` cookie). Fetched before every unsafe request,
 * since login and logout rotate it. */
async function fetchCsrfToken(options: RequestOptions): Promise<string> {
  const body = await getJson(CSRF_PATH, { ...options, ...SESSION_OPTIONS })
  const token = isRecord(body) ? body.csrfToken : undefined
  if (typeof token !== 'string' || token.length === 0) {
    throw new InvalidResponseError(CSRF_PATH, 'csrfToken must be a non-empty string')
  }
  return token
}

/**
 * Sends a POST (with an optional JSON body) or a DELETE with a fresh `X-CSRFToken` and the
 * session cookie. Returns the unvalidated JSON response (`undefined` for 204).
 */
export async function sendWithCsrf(
  method: 'POST' | 'DELETE',
  path: string,
  body: unknown,
  options: RequestOptions = {},
): Promise<unknown> {
  const token = await fetchCsrfToken(options)
  const withToken: RequestOptions = {
    ...options,
    ...SESSION_OPTIONS,
    headers: { ...options.headers, 'X-CSRFToken': token },
  }
  return method === 'POST' ? postJson(path, body, withToken) : deleteJson(path, withToken)
}
