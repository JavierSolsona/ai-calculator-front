import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import HealthStatus from './HealthStatus'
import { DEFAULT_TIMEOUT_MS } from '../api/client'
import { HEALTH_OK, hangingFetch, htmlResponse, jsonResponse, stubFetch } from '../test/fetchMock'

afterEach(() => {
  vi.useRealTimers()
})

/** The status region exists from the first render, so wait for its text rather than for the element. */
async function expectStatusText(text: string | RegExp) {
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(text))
}

describe('HealthStatus', () => {
  it('shows loading, then the connected service', async () => {
    stubFetch(() => Promise.resolve(jsonResponse(HEALTH_OK)))
    render(<HealthStatus />)

    expect(screen.getByText(/checking backend/i)).toBeInTheDocument()
    await expectStatusText('Connected to ai-calculator-back (API v1)')
  })

  it('shows "backend unavailable" on network failure', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
    render(<HealthStatus />)

    expect(await screen.findByRole('alert')).toHaveTextContent(/backend unavailable/i)
  })

  it('shows the status code on an HTTP error', async () => {
    stubFetch(() => Promise.resolve(htmlResponse(404)))
    render(<HealthStatus />)

    expect(await screen.findByRole('alert')).toHaveTextContent('status 404')
  })

  it('retries after a failure', async () => {
    const fetchFn = stubFetch()
    fetchFn
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(HEALTH_OK))
    render(<HealthStatus />)

    await userEvent.click(await screen.findByRole('button', { name: /retry/i }))

    await expectStatusText(/ai-calculator-back/)
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('B2: a hung backend times out to "backend unavailable" with Retry', async () => {
    vi.useFakeTimers()
    stubFetch(hangingFetch)
    render(<HealthStatus />)
    expect(screen.getByText(/checking backend/i)).toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS))

    expect(screen.getByRole('alert')).toHaveTextContent(/backend unavailable.*did not respond/i)
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument()
  })

  it('B3: a wrong-shaped 200 is an error, not "connected"', async () => {
    stubFetch(() => Promise.resolve(jsonResponse({ status: 'degraded' })))
    render(<HealthStatus />)

    expect(await screen.findByRole('alert')).toHaveTextContent(/unexpected response/i)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('B6: keyboard Retry keeps focus in the card, then on Retry if it fails again', async () => {
    const user = userEvent.setup()
    const fetchFn = stubFetch()
    fetchFn.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<HealthStatus />)
    const card = screen.getByRole('region', { name: 'Backend status' })

    const retry = await screen.findByRole('button', { name: /retry/i })
    retry.focus()
    await user.keyboard('{Enter}')
    const retryAgain = await screen.findByRole('button', { name: /retry/i })
    expect(retryAgain).toHaveFocus()

    fetchFn.mockResolvedValue(jsonResponse(HEALTH_OK))
    await user.keyboard('{Enter}')
    await expectStatusText(/connected/i)
    expect(card).toHaveFocus()
    expect(document.body).not.toHaveFocus()
  })

  describe('screen reader announcements', () => {
    it('the card is not a live region, so changes are not announced twice', async () => {
      stubFetch(() => Promise.resolve(jsonResponse(HEALTH_OK)))
      render(<HealthStatus />)
      const card = screen.getByRole('region', { name: 'Backend status' })

      await expectStatusText(/connected/i)
      expect(card).not.toHaveAttribute('aria-live')
      // No live region nested inside another one
      expect(card.querySelectorAll('[aria-live], [role="status"], [role="alert"]')).toHaveLength(1)
    })

    it('keeps the same status element from loading to connected', async () => {
      stubFetch(() => Promise.resolve(jsonResponse(HEALTH_OK)))
      render(<HealthStatus />)
      const statusWhileLoading = screen.getByRole('status')
      expect(statusWhileLoading).toHaveTextContent(/checking backend/i)

      await expectStatusText(/connected/i)
      expect(screen.getByRole('status')).toBe(statusWhileLoading)
    })

    it('reports errors through a single alert and empties the status region', async () => {
      stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))
      render(<HealthStatus />)

      expect(await screen.findByRole('alert')).toHaveTextContent(/backend unavailable/i)
      expect(screen.getAllByRole('alert')).toHaveLength(1)
      expect(screen.getByRole('status')).toBeEmptyDOMElement()
    })
  })
})
