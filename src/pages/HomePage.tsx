import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import Button from '@mui/material/Button'
import { ApiError } from '../api/client'
import { logout, toFormErrors } from '../api/auth'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useNotify } from '../hooks/useNotify'
import './AuthPage.css'

export default function HomePage() {
  const current = useCurrentUser()
  const navigate = useNavigate()
  const notify = useNotify()
  const [loggingOut, setLoggingOut] = useState(false)
  const cardRef = useRef<HTMLElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const retryPending = useRef(false)

  // Same focus handling as HealthStatus: Retry unmounts while loading, so keep focus in the
  // card, and put it back on Retry if the new attempt fails too.
  useEffect(() => {
    if (!retryPending.current || current.status === 'loading') return
    retryPending.current = false
    if (current.status === 'error') retryRef.current?.focus()
  }, [current.status])

  function handleRetry() {
    retryPending.current = true
    cardRef.current?.focus()
    current.retry()
  }

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await logout()
    } catch (error) {
      // 401: the session had already ended, which is what the user asked for.
      if (!(error instanceof ApiError && error.status === 401)) {
        notify({
          severity: 'error',
          message: toFormErrors(error).message ?? 'Could not log out. Please try again.',
        })
        setLoggingOut(false)
        return
      }
    }
    notify({ severity: 'info', message: 'You have been logged out.' })
    void navigate('/login')
  }

  if (current.status === 'error' && current.error instanceof ApiError) {
    if (current.error.status === 401) return <Navigate to="/login" replace />
  }

  return (
    <section
      ref={cardRef}
      className="auth-card"
      aria-busy={current.status === 'loading'}
      tabIndex={-1}
    >
      {current.status === 'loading' && <p className="auth-card__msg">Loading your account…</p>}
      {current.status === 'ok' && (
        <>
          <h2 className="auth-card__title">{current.user.name}</h2>
          <Button
            variant="outlined"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            fullWidth
          >
            {loggingOut ? 'Logging out…' : 'Log out'}
          </Button>
        </>
      )}
      {current.status === 'error' && (
        <>
          <p className="auth-card__error" role="alert">
            {toFormErrors(current.error).message}
          </p>
          <Button ref={retryRef} variant="outlined" onClick={handleRetry} sx={{ mt: 1.5 }}>
            Retry
          </Button>
        </>
      )}
    </section>
  )
}
