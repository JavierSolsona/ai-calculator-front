import { useCallback, useEffect, useState } from 'react'
import { isAbortError } from '../api/client'
import { fetchCurrentUser, type User } from '../api/auth'

type CurrentUserState =
  { status: 'loading' } | { status: 'ok'; user: User } | { status: 'error'; error: unknown }

export type UseCurrentUserResult = CurrentUserState & { retry: () => void }

/** Loads the logged-in user (`GET /api/auth/me/`); aborts the in-flight request on unmount or retry. */
export function useCurrentUser(): UseCurrentUserResult {
  const [state, setState] = useState<CurrentUserState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchCurrentUser({ signal: controller.signal })
      .then((user) => setState({ status: 'ok', user }))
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
