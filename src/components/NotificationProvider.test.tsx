import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import NotificationProvider, { AUTO_HIDE_MS } from './NotificationProvider'
import { useDismissError, useNotify, type Notification } from '../hooks/useNotify'

afterEach(() => {
  vi.useRealTimers()
})

function Trigger({ notification }: { notification: Notification }) {
  const notify = useNotify()
  return (
    <button type="button" onClick={() => notify(notification)}>
      Notify
    </button>
  )
}

function renderWith(notification: Notification) {
  render(
    <NotificationProvider>
      <Trigger notification={notification} />
    </NotificationProvider>,
  )
  return () => fireEvent.click(screen.getByRole('button', { name: 'Notify' }))
}

/** Runs the auto-hide timer plus the exit transition. */
async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms))
}

describe('NotificationProvider', () => {
  it('renders nothing until notify() is called', () => {
    renderWith({ severity: 'info', message: 'Hi' })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows a message and closes it with the close button', async () => {
    vi.useFakeTimers()
    const show = renderWith({ severity: 'error', message: 'Broken.' })
    show()
    expect(screen.getByRole('alert')).toHaveTextContent('Broken.')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await advance(1000)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('success messages hide themselves', async () => {
    vi.useFakeTimers()
    const show = renderWith({ severity: 'success', message: 'Done.' })
    show()
    await advance(AUTO_HIDE_MS - 100)
    expect(screen.getByRole('alert')).toHaveTextContent('Done.')
    await advance(1000) // auto-hide fires and starts the exit transition
    await advance(1000) // exit transition ends
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('errors stay until closed, and ignore clicks elsewhere', async () => {
    vi.useFakeTimers()
    const show = renderWith({ severity: 'error', message: 'Still here.' })
    show()
    await advance(AUTO_HIDE_MS * 5)
    fireEvent.click(document.body)
    await advance(1000)
    expect(screen.getByRole('alert')).toHaveTextContent('Still here.')
  })

  it('runs the action and closes', async () => {
    vi.useFakeTimers()
    const onClick = vi.fn()
    const show = renderWith({
      severity: 'error',
      message: 'Offline.',
      action: { label: 'Retry', onClick },
    })
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    await advance(1000)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a new message replaces the current one', () => {
    render(
      <NotificationProvider>
        <Trigger notification={{ severity: 'error', message: 'First.' }} />
      </NotificationProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Notify' }))
    fireEvent.click(screen.getByRole('button', { name: 'Notify' }))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it.each([
    ['closes an error', 'error', false],
    ['leaves a success message alone', 'success', true],
  ] as const)('dismissError %s', async (_label, severity, stays) => {
    vi.useFakeTimers()
    function Dismiss() {
      const dismissError = useDismissError()
      return (
        <button type="button" onClick={dismissError}>
          Dismiss
        </button>
      )
    }
    render(
      <NotificationProvider>
        <Trigger notification={{ severity, message: 'Message.' }} />
        <Dismiss />
      </NotificationProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' })) // nothing shown: no-op
    fireEvent.click(screen.getByRole('button', { name: 'Notify' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await advance(1000)
    if (stays) expect(screen.getByRole('alert')).toHaveTextContent('Message.')
    else expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('useNotify outside the provider throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<Trigger notification={{ severity: 'info', message: 'x' }} />)).toThrow(
      /NotificationProvider/,
    )
  })
})
