import { useCallback, useMemo, useState, type ReactNode, type SyntheticEvent } from 'react'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Snackbar, { type SnackbarCloseReason } from '@mui/material/Snackbar'
import { NotifyContext, type Notification } from '../hooks/useNotify'

/** Success and info messages close themselves; errors stay until closed or replaced. */
export const AUTO_HIDE_MS = 6000

interface Shown extends Notification {
  id: number
  open: boolean
}

/**
 * One snackbar for the whole app. Mount it above the routes so a message survives navigation
 * (e.g. "Account created" after moving to /login). Nothing is rendered until the first
 * `notify()`, so a plain page load has no extra `role="alert"`.
 */
export default function NotificationProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null)

  const notify = useCallback((notification: Notification) => {
    setShown((prev) => ({ ...notification, id: (prev?.id ?? 0) + 1, open: true }))
  }, [])

  const close = useCallback(() => {
    setShown((prev) => (prev ? { ...prev, open: false } : prev))
  }, [])

  const dismissError = useCallback(() => {
    setShown((prev) => (prev?.open && prev.severity === 'error' ? { ...prev, open: false } : prev))
  }, [])

  const contextValue = useMemo(() => ({ notify, dismissError }), [notify, dismissError])

  function handleClose(_event: SyntheticEvent | Event | null, reason: SnackbarCloseReason) {
    // A click elsewhere on the page must not dismiss an error the user hasn't read.
    if (reason === 'clickaway') return
    close()
  }

  const action = shown?.action

  return (
    <NotifyContext value={contextValue}>
      {children}
      {shown && (
        <Snackbar
          // A new message restarts the auto-hide timer.
          key={shown.id}
          open={shown.open}
          autoHideDuration={shown.severity === 'error' ? null : AUTO_HIDE_MS}
          onClose={handleClose}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
          slotProps={{
            transition: {
              onExited: () => setShown((prev) => (prev?.open === false ? null : prev)),
            },
          }}
        >
          <Alert
            severity={shown.severity}
            variant="filled"
            className="notification"
            action={
              <>
                {action && (
                  <Button
                    color="inherit"
                    size="small"
                    onClick={() => {
                      close()
                      action.onClick()
                    }}
                  >
                    {action.label}
                  </Button>
                )}
                <IconButton
                  aria-label="Close"
                  title="Close"
                  color="inherit"
                  size="small"
                  onClick={close}
                >
                  <span aria-hidden="true">×</span>
                </IconButton>
              </>
            }
          >
            {shown.message}
          </Alert>
        </Snackbar>
      )}
    </NotifyContext>
  )
}
