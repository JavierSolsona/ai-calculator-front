import { useRef, useState, type SubmitEvent } from 'react'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import TextField from '@mui/material/TextField'
import { isValidDate, todayString } from '../api/operations'
import type { DateFilter } from '../history/params'

type Field = 'date' | 'from' | 'to'
type Errors = Partial<Record<Field, string>>

interface HistoryFilterProps {
  /** The filter in the URL; the form follows it when it changes from outside the form. */
  applied: DateFilter
  onApply: (filter: DateFilter) => void
  onClear: () => void
}

function valuesOf(filter: DateFilter): Record<Field, string> {
  return {
    date: filter.kind === 'single' ? filter.date : '',
    from: filter.kind === 'range' ? filter.from : '',
    to: filter.kind === 'range' ? filter.to : '',
  }
}

function validate(range: boolean, values: Record<Field, string>): Errors {
  if (!range) return isValidDate(values.date) ? {} : { date: 'Choose a date.' }
  const errors: Errors = {}
  if (!isValidDate(values.from)) errors.from = 'Choose both dates.'
  if (!isValidDate(values.to)) errors.to = 'Choose both dates.'
  if (!errors.from && !errors.to && values.from > values.to) {
    errors.to = 'From must be on or before To.'
  }
  return errors
}

/**
 * Date filter of the History page. "Date range" off: one "Date" field (a single local day).
 * On: "From" and "To", both days inclusive. Date-only inputs (`type="date"`); invalid input is
 * reported inline and nothing is applied.
 */
export default function HistoryFilter({ applied, onApply, onClear }: HistoryFilterProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const [range, setRange] = useState(applied.kind === 'range')
  const [values, setValues] = useState<Record<Field, string>>(() => valuesOf(applied))
  const [errors, setErrors] = useState<Errors>({})
  const today = todayString()

  // Sync the form with the URL only when the URL changes from outside (back/forward, a
  // link). The URL commits a moment after Apply/Clear; by then the user may already be
  // editing the next filter, which must not be reset to the value just submitted.
  const appliedKey = JSON.stringify(applied)
  const [syncedKey, setSyncedKey] = useState(appliedKey)
  const [submittedKey, setSubmittedKey] = useState(appliedKey)
  if (appliedKey !== syncedKey) {
    setSyncedKey(appliedKey)
    if (appliedKey !== submittedKey) {
      setSubmittedKey(appliedKey)
      setRange(applied.kind === 'range')
      setValues(valuesOf(applied))
      setErrors({})
    }
  }

  function toggleRange(checked: boolean) {
    // Carry the value over: Date → From, and From → Date.
    setValues((prev) => (checked ? { ...prev, from: prev.date } : { ...prev, date: prev.from }))
    setRange(checked)
    setErrors({})
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const found = validate(range, values)
    setErrors(found)
    const first = (['date', 'from', 'to'] as const).find((field) => found[field])
    if (first) {
      const input = formRef.current?.elements.namedItem(first)
      if (input instanceof HTMLInputElement) input.focus()
      return
    }
    const next: DateFilter = range
      ? { kind: 'range', from: values.from, to: values.to }
      : { kind: 'single', date: values.date }
    setSubmittedKey(JSON.stringify(next))
    onApply(next)
  }

  function handleClear() {
    const none: DateFilter = { kind: 'none' }
    setRange(false)
    setValues(valuesOf(none))
    setErrors({})
    setSubmittedKey(JSON.stringify(none))
    onClear()
  }

  function field(name: Field, label: string) {
    return (
      <TextField
        id={`history-${name}`}
        name={name}
        label={label}
        type="date"
        size="small"
        value={values[name]}
        onChange={(event) => {
          setValues((prev) => ({ ...prev, [name]: event.target.value }))
          if (errors[name]) setErrors((prev) => ({ ...prev, [name]: undefined }))
        }}
        error={Boolean(errors[name])}
        helperText={errors[name]}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
      />
    )
  }

  return (
    <form
      ref={formRef}
      className="history-filter"
      aria-label="Filter by date"
      onSubmit={handleSubmit}
      noValidate
    >
      <FormControlLabel
        control={
          <Checkbox checked={range} onChange={(event) => toggleRange(event.target.checked)} />
        }
        label="Date range"
      />
      <div className="history-filter__fields">
        {range ? (
          <>
            {field('from', 'From')}
            {field('to', 'To')}
          </>
        ) : (
          field('date', 'Date')
        )}
      </div>
      <div className="history-filter__actions">
        <Button type="submit" variant="contained">
          Apply
        </Button>
        <Button type="button" variant="outlined" onClick={handleClear}>
          Clear
        </Button>
      </div>
    </form>
  )
}
