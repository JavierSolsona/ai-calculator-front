import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import App from '../App'

/** Renders the whole app (shell, notifications, routes) at `path`, as the browser would. */
export function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}
