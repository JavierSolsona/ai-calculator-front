import { useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import Button from '@mui/material/Button'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import { ApiError } from '../api/client'
import { logout, toFormErrors, type User } from '../api/auth'
import { useNotify } from '../hooks/useNotify'
import { useRetryFocus } from '../hooks/useRetryFocus'
import { useSession } from '../hooks/useSession'
import '../pages/AuthPage.css'
import './AppLayout.css'

/** Width of the side panel; matches `.layout__sidebar` in AppLayout.css. */
const PANEL_WIDTH = 224
const PANEL_ID = 'main-navigation'

interface PanelProps {
  user: User
  /** Called when a link is followed (closes the mobile drawer). */
  onNavigate?: () => void
}

/** Side panel content: the page links, the user's name and Log out. */
function Panel({ user, onNavigate }: PanelProps) {
  const navigate = useNavigate()
  const notify = useNotify()
  const [loggingOut, setLoggingOut] = useState(false)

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

  return (
    <nav aria-label="Main" className="panel">
      <ul className="panel__links">
        <li>
          <NavLink to="/calculator" className="panel__link" onClick={onNavigate}>
            Calculator
          </NavLink>
        </li>
        <li>
          <NavLink to="/history" className="panel__link" onClick={onNavigate}>
            History
          </NavLink>
        </li>
      </ul>
      <div className="panel__account">
        <p className="panel__user">{user.name}</p>
        <Button
          variant="outlined"
          disabled={loggingOut}
          onClick={() => void handleLogout()}
          fullWidth
        >
          {loggingOut ? 'Logging out…' : 'Log out'}
        </Button>
      </div>
    </nav>
  )
}

const paperSx = { '& .MuiDrawer-paper': { width: PANEL_WIDTH, boxSizing: 'border-box' } }

/**
 * Frame of every logged-in page: checks the session once (navigating between its pages keeps
 * it mounted), then shows the side panel and the page in `<Outlet />`. At `md` and above the
 * panel is always visible; below, it opens from a menu button in the top bar.
 */
export default function AppLayout() {
  const session = useSession()
  const { containerRef, retryRef, handleRetry } = useRetryFocus(
    session.status === 'loading',
    session.status === 'error',
    session.retry,
  )
  const [mobileOpen, setMobileOpen] = useState(false)
  const { pathname } = useLocation()
  const [shownPath, setShownPath] = useState(pathname)

  // Close the mobile drawer on any navigation (links, back/forward).
  if (shownPath !== pathname) {
    setShownPath(pathname)
    setMobileOpen(false)
  }

  if (session.status === 'anonymous') return <Navigate to="/login" replace />

  if (session.status !== 'authenticated') {
    return (
      <main className="app">
        <h1>AI Calculator</h1>
        <section
          ref={containerRef}
          className="auth-card"
          aria-busy={session.status === 'loading'}
          tabIndex={-1}
        >
          {session.status === 'loading' && <p className="auth-card__msg">Loading your account…</p>}
          {session.status === 'error' && (
            <>
              <p className="auth-card__error" role="alert">
                {toFormErrors(session.error).message}
              </p>
              <Button ref={retryRef} variant="outlined" onClick={handleRetry} sx={{ mt: 1.5 }}>
                Retry
              </Button>
            </>
          )}
        </section>
      </main>
    )
  }

  return (
    <div className="layout">
      <div className="layout__sidebar">
        <Drawer variant="permanent" sx={{ display: { xs: 'none', md: 'block' }, ...paperSx }}>
          <Panel user={session.user} />
        </Drawer>
      </div>
      <Drawer
        id={PANEL_ID}
        variant="temporary"
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        sx={{ display: { xs: 'block', md: 'none' }, ...paperSx }}
      >
        <Panel user={session.user} onNavigate={() => setMobileOpen(false)} />
      </Drawer>
      <div className="layout__main">
        <header className="layout__header">
          <IconButton
            aria-label="Open navigation"
            aria-controls={PANEL_ID}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
            sx={{ display: { md: 'none' } }}
          >
            <span aria-hidden="true" className="layout__menu-icon">
              ☰
            </span>
          </IconButton>
          <h1 className="layout__title">AI Calculator</h1>
        </header>
        <main className="layout__content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
