import { useCallback, useEffect, useState } from 'react'
import { isAbortError } from '../api/client'
import { fetchHealth, type HealthResponse } from '../api/health'

export type HealthState =
  | { status: 'loading' }
  | { status: 'ok'; data: HealthResponse }
  | { status: 'error'; error: unknown }

export type UseHealthCheckResult = HealthState & { retry: () => void }

/** Checks backend liveness; aborts the in-flight request on unmount or retry. */
export function useHealthCheck(): UseHealthCheckResult {
  const [state, setState] = useState<HealthState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchHealth({ signal: controller.signal })
      .then((data) => setState({ status: 'ok', data }))
      .catch((error: unknown) => {
        if (isAbortError(error)) return
        setState({ status: 'error', error })
      })
    return () => controller.abort()
  }, [attempt])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  return { ...state, retry }
}
