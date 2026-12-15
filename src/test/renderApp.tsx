import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect } from 'vitest'
import App from '../App'

/** Renders the whole app (notifications, routes, layouts) at `path`, as the browser would. */
export function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

/** Renders a guest page (/login, /register) and waits until the session check shows it. */
export async function renderGuestPage(path: string) {
  const result = renderApp(path)
  await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
  return result
}
