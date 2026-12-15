import { describe, it, expect } from 'vitest'
import { filterDays, filterParams, readHistoryParams } from './params'

const read = (query: string) => readHistoryParams(new URLSearchParams(query))

describe('readHistoryParams', () => {
  it('defaults to page 1, 10 rows and no filter', () => {
    expect(read('')).toEqual({ page: 1, pageSize: 10, filter: { kind: 'none' } })
  })

  it('reads page, page size and a single date', () => {
    expect(read('page=3&page_size=25&date=2026-12-14')).toEqual({
      page: 3,
      pageSize: 25,
      filter: { kind: 'single', date: '2026-12-14' },
    })
  })

  it('reads a range', () => {
    expect(read('from=2026-12-01&to=2026-12-14').filter).toEqual({
      kind: 'range',
      from: '2026-12-01',
      to: '2026-12-14',
    })
  })

  it.each([
    'page=0',
    'page=-2',
    'page=abc',
    'page=1.5',
    'page_size=7',
    'page_size=100',
    'date=2026-02-30',
    'date=14/12/2026',
    'from=2026-12-14&to=2026-12-01',
    'from=2026-12-14',
    'date=2026-12-14T10:00',
  ])('ignores invalid values (%s)', (query) => {
    expect(read(query)).toEqual({ page: 1, pageSize: 10, filter: { kind: 'none' } })
  })
})

describe('filter helpers', () => {
  it('maps filters to URL params and API days', () => {
    expect(filterParams({ kind: 'none' })).toEqual({ date: null, from: null, to: null })
    expect(filterParams({ kind: 'single', date: '2026-12-14' })).toEqual({
      date: '2026-12-14',
      from: null,
      to: null,
    })
    expect(filterParams({ kind: 'range', from: 'a', to: 'b' })).toEqual({
      date: null,
      from: 'a',
      to: 'b',
    })
    expect(filterDays({ kind: 'none' })).toEqual({})
    expect(filterDays({ kind: 'single', date: 'd' })).toEqual({ fromDate: 'd', toDate: 'd' })
    expect(filterDays({ kind: 'range', from: 'a', to: 'b' })).toEqual({
      fromDate: 'a',
      toDate: 'b',
    })
  })
})
