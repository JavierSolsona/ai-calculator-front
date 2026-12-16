import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import Button from '@mui/material/Button'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TablePagination from '@mui/material/TablePagination'
import TableRow from '@mui/material/TableRow'
import { ApiError } from '../api/client'
import { toFormErrors } from '../api/auth'
import {
  deleteOperation,
  formatExpression,
  validationMessages,
  type Operation,
} from '../api/operations'
import DeleteOperationDialog from '../components/DeleteOperationDialog'
import HistoryFilter from '../components/HistoryFilter'
import {
  DEFAULT_PAGE_SIZE,
  filterDays,
  filterParams,
  PAGE_SIZES,
  readHistoryParams,
  type DateFilter,
} from '../history/params'
import { useNotify } from '../hooks/useNotify'
import { useOperations } from '../hooks/useOperations'
import { useRetryFocus } from '../hooks/useRetryFocus'
import { useSessionExpired } from '../hooks/useSessionExpired'
import './HistoryPage.css'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** `created_at` (UTC) as a local date and time. */
function formatCreatedAt(createdAt: string): string {
  return dateFormat.format(new Date(createdAt))
}

const describeOperation = (op: Operation) => `${formatExpression(op.expression)} = ${op.result}`

/**
 * The user's stored operations: a paginated table (newest first) with a date filter and
 * delete with confirmation. Page, page size and filter live in the URL, so reload and
 * back/forward keep the view.
 */
export default function HistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { page, pageSize, filter } = readHistoryParams(searchParams)
  const { data, loading, error, reload } = useOperations({
    page,
    pageSize,
    ...filterDays(filter),
  })
  const notify = useNotify()
  const sessionExpired = useSessionExpired()
  // The heading stays mounted: it holds focus during a Retry and after a delete.
  const {
    containerRef: headingRef,
    retryRef,
    handleRetry,
  } = useRetryFocus<HTMLHeadingElement>(loading, Boolean(error), reload)

  const [target, setTarget] = useState<Operation | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleted, setDeleted] = useState(false)

  /** Sets (or, with `null`, removes) URL params, keeping the others. */
  function update(changes: Record<string, string | null>, replace = false) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [name, value] of Object.entries(changes)) {
          if (value === null) next.delete(name)
          else next.set(name, value)
        }
        return next
      },
      { replace },
    )
  }

  const pageParam = (n: number) => (n <= 1 ? null : String(n))
  const isStalePage = error instanceof ApiError && error.status === 404 && page !== 1

  useEffect(() => {
    if (!error || sessionExpired(error)) return
    // "Invalid page." (a stale URL, or rows deleted in another tab): back to page 1.
    if (isStalePage) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('page')
          return next
        },
        { replace: true },
      )
    }
  }, [error, isStalePage, sessionExpired, setSearchParams])

  function applyFilter(next: DateFilter) {
    // `filter` may lag behind a URL update that has not committed yet, so the URL is always
    // written (a no-op when it already matches); an unchanged filter also refetches.
    const unchanged = JSON.stringify(next) === JSON.stringify(filter) && page === 1
    update({ ...filterParams(next), page: null }, unchanged)
    if (unchanged) reload()
  }

  function openDelete(operation: Operation) {
    setTarget(operation)
    setDeleteError(null)
    setDeleted(false)
    setDialogOpen(true)
  }

  async function confirmDelete() {
    if (!target) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteOperation(target.id)
    } catch (err) {
      // 404: already deleted (e.g. in another tab), which is what the user asked for.
      if (!(err instanceof ApiError && err.status === 404)) {
        setDeleting(false)
        if (sessionExpired(err)) return
        const reason = toFormErrors(err).message ?? 'Something went wrong.'
        const message = `${reason} The operation was not deleted.`
        setDeleteError(message)
        notify({ severity: 'error', message })
        return
      }
    }
    setDeleting(false)
    setDeleted(true)
    setDialogOpen(false)
    notify({ severity: 'success', message: 'Operation deleted.' })
    const rows = data?.operations.length ?? 0
    if (rows <= 1 && page > 1) update({ page: pageParam(page - 1) })
    else reload()
  }

  const filtered = filter.kind !== 'none'
  const filterErrors = validationMessages(error)
  const expired = error instanceof ApiError && error.status === 401
  const showLoadError = Boolean(error) && filterErrors.length === 0 && !isStalePage && !expired
  const lastPage = data ? Math.max(0, Math.ceil(data.count / pageSize) - 1) : 0

  return (
    <section className="history" aria-labelledby="history-title">
      <h2 id="history-title" ref={headingRef} className="page-title" tabIndex={-1}>
        History
      </h2>
      <HistoryFilter
        applied={filter}
        onApply={applyFilter}
        onClear={() => update({ ...filterParams({ kind: 'none' }), page: null })}
      />
      {filterErrors.length > 0 && (
        <p className="history__error" role="alert">
          {filterErrors.join(' ')}
        </p>
      )}

      {showLoadError && (
        <section className="history__load-error">
          <p className="history__error" role="alert">
            {toFormErrors(error).message}
          </p>
          <Button ref={retryRef} variant="outlined" onClick={handleRetry}>
            Retry
          </Button>
        </section>
      )}

      {!error && !data && loading && <p className="history__msg">Loading operations…</p>}

      {!error && data?.count === 0 && !loading && (
        <p className="history__msg">
          {filtered ? 'No operations in this date range.' : 'No operations yet.'}
        </p>
      )}

      {!error && data && (data.count > 0 || loading) && (
        <div className={`history__results${loading ? ' history__results--loading' : ''}`}>
          <TableContainer>
            <Table size="small" aria-label="Operations" aria-busy={loading}>
              <TableHead>
                <TableRow>
                  <TableCell scope="col">Date</TableCell>
                  <TableCell scope="col">Operation</TableCell>
                  <TableCell scope="col">Result</TableCell>
                  <TableCell scope="col">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.operations.map((op) => (
                  <TableRow key={op.id}>
                    <TableCell>
                      <time dateTime={op.created_at}>{formatCreatedAt(op.created_at)}</time>
                    </TableCell>
                    <TableCell className="history__number">
                      {formatExpression(op.expression)}
                    </TableCell>
                    <TableCell className="history__number">{op.result}</TableCell>
                    <TableCell>
                      <Button
                        size="small"
                        color="error"
                        aria-label={`Delete ${describeOperation(op)}`}
                        onClick={() => openDelete(op)}
                      >
                        Delete
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={data.count}
            page={Math.min(page - 1, lastPage)}
            rowsPerPage={pageSize}
            rowsPerPageOptions={[...PAGE_SIZES]}
            onPageChange={(_event, next) => update({ page: pageParam(next + 1) })}
            onRowsPerPageChange={(event) => {
              const size = Number(event.target.value)
              update({ page_size: size === DEFAULT_PAGE_SIZE ? null : String(size), page: null })
            }}
          />
        </div>
      )}

      <DeleteOperationDialog
        operation={target}
        open={dialogOpen}
        deleting={deleting}
        error={deleteError}
        restoreFocus={!deleted}
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => void confirmDelete()}
        onExited={() => {
          // The deleted row's button goes away with the refresh: focus the page heading.
          if (deleted) headingRef.current?.focus()
          setTarget(null)
        }}
      />
    </section>
  )
}
