import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '../api/client'
import { useNotify } from './useNotify'

/**
 * For protected pages: returns a handler that, given a request error, sends the user to
 * /login when it is a 401 (the session expired while using the page) and reports whether it
 * did, so the caller can skip its own error handling.
 */
export function useSessionExpired(): (error: unknown) => boolean {
  const navigate = useNavigate()
  const notify = useNotify()
  return useCallback(
    (error: unknown) => {
      if (!(error instanceof ApiError && error.status === 401)) return false
      notify({ severity: 'info', message: 'Your session has ended. Please log in again.' })
      void navigate('/login', { replace: true })
      return true
    },
    [navigate, notify],
  )
}
