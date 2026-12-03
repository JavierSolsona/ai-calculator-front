import { useEffect, useRef } from 'react'
import { useHealthCheck } from '../hooks/useHealthCheck'
import { ApiError, InvalidResponseError, NetworkError, TimeoutError } from '../api/client'
import './HealthStatus.css'

function errorMessage(error: unknown): string {
  if (error instanceof TimeoutError) return 'Backend unavailable: it did not respond in time.'
  if (error instanceof NetworkError) return 'Backend unavailable. Is the server running?'
  if (error instanceof ApiError) return `Backend responded with status ${error.status}.`
  if (error instanceof InvalidResponseError) return 'Backend sent an unexpected response.'
  return 'Unexpected error while contacting the backend.'
}

export default function HealthStatus() {
  const health = useHealthCheck()
  const cardRef = useRef<HTMLElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const retryPending = useRef(false)

  // The Retry button unmounts while retrying. Keep keyboard focus in the card meanwhile,
  // and put it back on Retry if the new attempt fails too.
  useEffect(() => {
    if (!retryPending.current || health.status === 'loading') return
    retryPending.current = false
    if (health.status === 'error') retryRef.current?.focus()
  }, [health.status])

  function handleRetry() {
    retryPending.current = true
    cardRef.current?.focus()
    health.retry()
  }

  return (
    <section
      ref={cardRef}
      className="health"
      aria-labelledby="health-title"
      aria-live="polite"
      tabIndex={-1}
    >
      <h2 id="health-title" className="health__title">
        Backend status
      </h2>
      {health.status === 'loading' && <p className="health__msg">Checking backend…</p>}
      {health.status === 'ok' && (
        <p className="health__msg health__msg--ok" role="status">
          <span className="health__dot" aria-hidden="true" />
          <span>
            Connected to <strong>{health.data.service}</strong> (API v{health.data.version})
          </span>
        </p>
      )}
      {health.status === 'error' && (
        <>
          <p className="health__msg health__msg--error" role="alert">
            {errorMessage(health.error)}
          </p>
          <button ref={retryRef} type="button" className="health__retry" onClick={handleRetry}>
            Retry
          </button>
        </>
      )}
    </section>
  )
}
