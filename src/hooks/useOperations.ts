import { useCallback, useEffect, useState } from 'react'
import { isAbortError } from '../api/client'
import { dayRange, listOperations, type OperationsPage } from '../api/operations'

interface OperationsQuery {
  page: number
  pageSize: number
  /** First local day (`YYYY-MM-DD`, inclusive). */
  fromDate?: string
  /** Last local day (`YYYY-MM-DD`, inclusive). */
  toDate?: string
}

interface UseOperationsResult {
  /** The last page that loaded, kept (dimmed by the page) while the next one loads. */
  data: OperationsPage | null
  loading: boolean
  /** The error of the current query, if it failed. */
  error: unknown
  /** Loads the current query again (Retry, or a refresh after a delete). */
  reload: () => void
}

const queryKey = (q: OperationsQuery, attempt: number) =>
  [q.page, q.pageSize, q.fromDate ?? '', q.toDate ?? '', attempt].join('|')

/**
 * Loads one page of the user's operations. A query change or `reload()` aborts the request in
 * flight; so does unmounting. Loading is derived from which query last settled, so no state
 * is set synchronously in the effect.
 */
export function useOperations(query: OperationsQuery): UseOperationsResult {
  const { page, pageSize, fromDate, toDate } = query
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState<OperationsPage | null>(null)
  const [settled, setSettled] = useState<{ key: string; error?: unknown } | null>(null)
  const key = queryKey(query, attempt)

  useEffect(() => {
    const controller = new AbortController()
    const settledKey = queryKey({ page, pageSize, fromDate, toDate }, attempt)
    async function load() {
      try {
        const result = await listOperations(
          { page, pageSize, ...dayRange(fromDate, toDate) },
          { signal: controller.signal },
        )
        setData(result)
        setSettled({ key: settledKey })
      } catch (error) {
        if (isAbortError(error)) return
        setSettled({ key: settledKey, error })
      }
    }
    void load()
    return () => controller.abort()
  }, [page, pageSize, fromDate, toDate, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  const current = settled?.key === key ? settled : null
  return { data, loading: current === null, error: current?.error, reload }
}
