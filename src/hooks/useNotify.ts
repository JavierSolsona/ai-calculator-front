import { createContext, useContext } from 'react'

interface NotificationAction {
  label: string
  onClick: () => void
}

export interface Notification {
  severity: 'success' | 'error' | 'info'
  message: string
  /** Optional button inside the pop-up, e.g. Retry. */
  action?: NotificationAction
}

export type Notify = (notification: Notification) => void

interface NotifyContextValue {
  notify: Notify
  /** Closes the snackbar if it shows an error; success and info messages are left alone. */
  dismissError: () => void
}

export const NotifyContext = createContext<NotifyContextValue | null>(null)

function useNotifyContext(hook: string): NotifyContextValue {
  const value = useContext(NotifyContext)
  if (!value) throw new Error(`${hook} must be used inside <NotificationProvider>`)
  return value
}

/** Shows a snackbar pop-up. Must be used inside `NotificationProvider`. */
export function useNotify(): Notify {
  return useNotifyContext('useNotify').notify
}

/**
 * Closes a stale error snackbar, e.g. when a form is submitted again, so an old
 * "Invalid email or password." does not follow the user to the next page.
 */
export function useDismissError(): () => void {
  return useNotifyContext('useDismissError').dismissError
}
