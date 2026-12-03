import { it, expect } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import App from './App'
import { HEALTH_OK, jsonResponse, stubFetch } from './test/fetchMock'

it('renders the app shell with backend status', async () => {
  stubFetch(() => Promise.resolve(jsonResponse(HEALTH_OK)))
  render(<App />)
  expect(screen.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/connected/i))
})
