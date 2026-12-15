import { useEffect, useRef } from 'react'

/**
 * Keyboard focus for a Retry button that unmounts while retrying: focus moves to the
 * container (which needs `tabIndex={-1}` and should stay mounted) meanwhile, and back to Retry
 * if the new attempt fails too.
 */
export function useRetryFocus<T extends HTMLElement = HTMLElement>(
  loading: boolean,
  failed: boolean,
  retry: () => void,
) {
  const containerRef = useRef<T>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const retryPending = useRef(false)

  useEffect(() => {
    if (!retryPending.current || loading) return
    retryPending.current = false
    if (failed) retryRef.current?.focus()
  }, [loading, failed])

  function handleRetry() {
    retryPending.current = true
    containerRef.current?.focus()
    retry()
  }

  return { containerRef, retryRef, handleRetry }
}
