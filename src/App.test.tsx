import { describe, it, expect } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { callsTo, pathsCalled, stubRoutes } from './test/fetchMock'
import { renderApp } from './test/renderApp'

describe('App', () => {
  it('renders the app shell with backend status and the login form at /', async () => {
    const fetchFn = stubRoutes()
    renderApp('/')

    expect(screen.getByRole('heading', { level: 1, name: 'AI Calculator' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/connected/i))
    // Loading a page calls only the health endpoint (CSRF is fetched on submit).
    expect(pathsCalled(fetchFn)).toEqual(['/api/health/'])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each(['/register', '/unknown/page'])('routes %s', (path) => {
    stubRoutes()
    renderApp(path)
    const expected = path === '/register' ? 'Create an account' : 'Log in'
    expect(screen.getByRole('heading', { level: 2, name: expected })).toBeInTheDocument()
  })

  it('links between login and register', async () => {
    stubRoutes()
    renderApp('/login')
    screen.getByRole('link', { name: 'Create one' }).click()
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Create an account' }),
    ).toBeInTheDocument()
    screen.getByRole('link', { name: 'Log in' }).click()
    expect(await screen.findByRole('heading', { level: 2, name: 'Log in' })).toBeInTheDocument()
  })

  it('health keeps sending no credentials', async () => {
    const fetchFn = stubRoutes()
    renderApp('/login')
    await waitFor(() => expect(callsTo(fetchFn, '/api/health/')).toHaveLength(1))
    expect(callsTo(fetchFn, '/api/health/')[0][1]?.credentials).toBeUndefined()
  })
})
