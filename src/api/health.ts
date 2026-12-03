import { getJson, InvalidResponseError, type RequestOptions } from './client'

export const HEALTH_PATH = '/api/health/'

/** Response body of `GET /api/health/`. */
export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/** Checks a parsed body against the contract; throws `InvalidResponseError` if it doesn't match. */
export function parseHealthResponse(body: unknown): HealthResponse {
  if (typeof body !== 'object' || body === null) {
    throw new InvalidResponseError(HEALTH_PATH, 'body is not a JSON object')
  }
  const { status, service, version } = body as Record<string, unknown>
  if (status !== 'ok') {
    throw new InvalidResponseError(
      HEALTH_PATH,
      `status is ${JSON.stringify(status)}, expected "ok"`,
    )
  }
  if (!isNonEmptyString(service) || !isNonEmptyString(version)) {
    throw new InvalidResponseError(HEALTH_PATH, 'service and version must be non-empty strings')
  }
  return { status, service, version }
}

export async function fetchHealth(options: RequestOptions = {}): Promise<HealthResponse> {
  return parseHealthResponse(await getJson(HEALTH_PATH, options))
}
