import { isValidDate } from '../api/operations'

/** The applied date filter. Dates are local calendar days, `YYYY-MM-DD`, both inclusive. */
export type DateFilter =
  { kind: 'none' } | { kind: 'single'; date: string } | { kind: 'range'; from: string; to: string }

export const PAGE_SIZES = [10, 25, 50] as const
export const DEFAULT_PAGE_SIZE = 10

interface HistoryParams {
  page: number
  pageSize: number
  filter: DateFilter
}

function positiveInteger(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined
  const n = Number(value)
  return n >= 1 && Number.isSafeInteger(n) ? n : undefined
}

/**
 * Reads the History view from the URL: `?page=2&page_size=25` plus `?date=2026-12-14` (one
 * day) or `?from=2026-12-01&to=2026-12-14` (a range). Invalid values are ignored: a bad page
 * is page 1, an unknown page size is 10, and an invalid or reversed date filter is no filter.
 */
export function readHistoryParams(params: URLSearchParams): HistoryParams {
  const size = positiveInteger(params.get('page_size'))
  const pageSize = PAGE_SIZES.find((s) => s === size) ?? DEFAULT_PAGE_SIZE
  const date = params.get('date') ?? ''
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  let filter: DateFilter = { kind: 'none' }
  if (isValidDate(date)) filter = { kind: 'single', date }
  else if (isValidDate(from) && isValidDate(to) && from <= to) filter = { kind: 'range', from, to }
  return { page: positiveInteger(params.get('page')) ?? 1, pageSize, filter }
}

/** URL params of a filter (the keys not listed are removed). */
export function filterParams(filter: DateFilter): Record<'date' | 'from' | 'to', string | null> {
  switch (filter.kind) {
    case 'none':
      return { date: null, from: null, to: null }
    case 'single':
      return { date: filter.date, from: null, to: null }
    case 'range':
      return { date: null, from: filter.from, to: filter.to }
  }
}

/** The days to ask the API for: one day is a range from that day to itself. */
export function filterDays(filter: DateFilter): { fromDate?: string; toDate?: string } {
  switch (filter.kind) {
    case 'none':
      return {}
    case 'single':
      return { fromDate: filter.date, toDate: filter.date }
    case 'range':
      return { fromDate: filter.from, toDate: filter.to }
  }
}
