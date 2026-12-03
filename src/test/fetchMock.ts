import { vi, type Mock } from 'vitest'
import type { HealthResponse } from '../api/health'

type FetchFn = typeof fetch

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function htmlResponse(status: number): Response {
  return new Response('<!doctype html><title>Not Found</title>', {
    status,
    headers: { 'Content-Type': 'text/html' },
  })
}

export function stubFetch(impl?: FetchFn): Mock<FetchFn> {
  const fn = impl ? vi.fn<FetchFn>(impl) : vi.fn<FetchFn>()
  vi.stubGlobal('fetch', fn)
  return fn
}

export const HEALTH_OK: HealthResponse = {
  status: 'ok',
  service: 'ai-calculator-back',
  version: '1',
}

/** A fetch that never answers, like a hung server; it only settles when its signal aborts. */
export const hangingFetch: FetchFn = (_input, init) =>
  new Promise((_resolve, reject) => {
    const signal = init?.signal
    signal?.addEventListener('abort', () =>
      // Like real fetch, reject with the abort reason. In jsdom it is a DOMException that
      // is not an Error subclass, so it cannot be narrowed to Error here.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError')),
    )
  })
