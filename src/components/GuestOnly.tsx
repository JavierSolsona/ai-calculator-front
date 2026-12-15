import { Navigate, Outlet } from 'react-router'
import { useSession } from '../hooks/useSession'
import '../pages/AuthPage.css'

/**
 * Wraps the guest pages (/login, /register). A logged-in user goes to /calculator. Logged-out
 * users, and anyone when the session check fails (backend unreachable, 5xx, bad answer), see
 * the page: nobody is ever blocked from logging in. While checking, a short placeholder
 * stands in for the form so it does not flash before a redirect.
 */
export default function GuestOnly() {
  const session = useSession()

  if (session.status === 'authenticated') return <Navigate to="/calculator" replace />
  if (session.status === 'loading') {
    return (
      <section className="auth-card" aria-busy="true">
        <p className="auth-card__msg">Loading…</p>
      </section>
    )
  }
  return <Outlet />
}
