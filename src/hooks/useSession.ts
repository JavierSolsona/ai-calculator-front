import { useCallback, useEffect, useState } from 'react'
import { isAbortError } from '../api/client'
import { fetchSession, type User } from '../api/auth'

type SessionState =
  | { status: 'loading' }
  | { status: 'authenticated'; user: User }
  | { status: 'anonymous' }
  | { status: 'error'; error: unknown }

type UseSessionResult = SessionState & { retry: () => void }

/**
 * Checks the session once per mount (`GET /api/auth/session/`, always 200 while the server
 * works). A logged-out user is the normal `anonymous` result, not an error. Network failures,
 * timeouts, 5xx and malformed answers are caught into `error`. Aborts on unmount or retry.
 * There is no cache: each guest or protected page mount asks again.
 */
export function useSession(): UseSessionResult {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function check() {
      try {
        const user = await fetchSession({ signal: controller.signal })
        setState(user ? { status: 'authenticated', user } : { status: 'anonymous' })
      } catch (error) {
        if (isAbortError(error)) return
        setState({ status: 'error', error })
      }
    }
    void check()
    return () => controller.abort()
  }, [attempt])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  return { ...state, retry }
}
