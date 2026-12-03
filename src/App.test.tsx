import { it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from './App'
import { HEALTH_OK, jsonResponse, stubFetch } from './test/fetchMock'

it('renders the app shell with backend status', async () => {
  stubFetch(() => Promise.resolve(jsonResponse(HEALTH_OK)))
  render(<App />)
  expect(screen.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeInTheDocument()
  expect(await screen.findByRole('status')).toBeInTheDocument()
})
