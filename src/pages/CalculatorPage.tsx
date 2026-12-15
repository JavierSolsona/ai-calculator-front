import { useEffect, useRef, useState } from 'react'
import Button from '@mui/material/Button'
import { NetworkError, TimeoutError } from '../api/client'
import { toFormErrors } from '../api/auth'
import {
  createOperation,
  formatExpression,
  OPERATOR_SYMBOLS,
  validationMessages,
  type Operation,
  type OperationInput,
  type Operator,
} from '../api/operations'
import { useDismissError, useNotify } from '../hooks/useNotify'
import { useSessionExpired } from '../hooks/useSessionExpired'
import './CalculatorPage.css'

/** Backend operand limits (api-contract.md): input beyond them is blocked while typing. */
const MAX_INTEGER_DIGITS = 15
const MAX_DECIMALS = 10

const UNREACHABLE_NOT_SAVED = 'Could not reach the server. The operation was not saved.'
/** A timeout is not a "never arrived": the backend may have stored the row after we gave up. */
const TIMEOUT_MAYBE_SAVED =
  'The server did not answer in time. The operation may have been saved; check History before trying again.'

interface Entry {
  a: string
  op: Operator | null
  b: string
}

const EMPTY: Entry = { a: '', op: null, b: '' }

/** Appends a digit or "." to an operand, or returns it unchanged if that breaks a limit. */
function appendChar(value: string, char: string): string {
  if (char === '.') {
    if (value.includes('.')) return value
    return `${value === '' ? '0' : value}.`
  }
  const next = value === '0' ? char : value + char
  const [integer, decimals = ''] = next.split('.')
  if (integer.replace('-', '').length > MAX_INTEGER_DIGITS || decimals.length > MAX_DECIMALS) {
    return value
  }
  return next
}

/** Whether a value (e.g. a backend result) fits the operand limits, sign excluded. */
function fitsOperand(value: string): boolean {
  const [integer, decimals = ''] = value.replace('-', '').split('.')
  return integer.length <= MAX_INTEGER_DIGITS && decimals.length <= MAX_DECIMALS
}

const RESULT_TOO_LARGE = 'The result is too large to use in a new operation.'

/** "5." is sent as "5". */
const operand = (value: string) => value.replace(/\.$/, '')

/** Text for a failed POST, inline and in the snackbar. */
function failureMessage(error: unknown): string {
  const messages = validationMessages(error)
  if (messages.length > 0) return messages.join(' ')
  // TimeoutError is a NetworkError subclass: check it first.
  if (error instanceof TimeoutError) return TIMEOUT_MAYBE_SAVED
  if (error instanceof NetworkError) return UNREACHABLE_NOT_SAVED
  return `${toFormErrors(error).message ?? 'Something went wrong.'} The operation was not saved.`
}

const OPERATOR_LABELS: Record<Operator, string> = {
  '+': 'Add',
  '-': 'Subtract',
  '*': 'Multiply',
  '/': 'Divide',
}

type Key =
  | { kind: 'digit'; value: string }
  | { kind: 'point' }
  | { kind: 'operator'; value: Operator }
  | { kind: 'equals' }
  | { kind: 'clear' }

const digit = (value: string): Key => ({ kind: 'digit', value })
const operator = (value: Operator): Key => ({ kind: 'operator', value })

/** Keypad, row by row (4 columns; Clear spans 3, 0 spans 2). */
const KEYS: Key[] = [
  { kind: 'clear' },
  operator('/'),
  digit('7'),
  digit('8'),
  digit('9'),
  operator('*'),
  digit('4'),
  digit('5'),
  digit('6'),
  operator('-'),
  digit('1'),
  digit('2'),
  digit('3'),
  operator('+'),
  digit('0'),
  { kind: 'point' },
  { kind: 'equals' },
]

function keyProps(key: Key): { text: string; label?: string; className: string } {
  switch (key.kind) {
    case 'digit':
      return { text: key.value, className: key.value === '0' ? 'calc__key--wide' : '' }
    case 'point':
      return { text: '.', label: 'Decimal point', className: '' }
    case 'operator':
      return { text: OPERATOR_SYMBOLS[key.value], label: OPERATOR_LABELS[key.value], className: '' }
    case 'equals':
      return { text: '=', label: 'Equals', className: '' }
    case 'clear':
      return { text: 'C', label: 'Clear', className: 'calc__key--clear' }
  }
}

/**
 * Two-number calculator. `=` stores the operation through the backend, which computes the
 * result; nothing is calculated here. A failed operation is not stored and is explained
 * inline and in the snackbar (with Retry when the server could not be reached; not after a
 * timeout, when the operation may have been stored anyway).
 */
export default function CalculatorPage() {
  const notify = useNotify()
  const dismissError = useDismissError()
  const sessionExpired = useSessionExpired()
  const [entry, setEntry] = useState<Entry>(EMPTY)
  /** The last stored operation, shown until the next key press. */
  const [result, setResult] = useState<Operation | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(false)

  // The snackbar lives above the routes: close an error (and its Retry) when leaving the page.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      dismissError()
    }
  }, [dismissError])

  async function send(input: OperationInput) {
    dismissError()
    setError(null)
    setPending(true)
    try {
      const stored = await createOperation(input)
      if (!mounted.current) return
      setResult(stored)
      setEntry(EMPTY)
    } catch (err) {
      if (!mounted.current || sessionExpired(err)) return
      const message = failureMessage(err)
      setError(message)
      notify({
        severity: 'error',
        message,
        // Retry only when the request never reached the server; after a timeout it may
        // have been stored, and a blind retry could save it twice.
        ...(err instanceof NetworkError &&
          !(err instanceof TimeoutError) && {
            action: { label: 'Retry', onClick: () => void send(input) },
          }),
      })
    } finally {
      if (mounted.current) setPending(false)
    }
  }

  function press(key: Key) {
    if (pending) return
    if (key.kind === 'equals') {
      if (!entry.a || !entry.op || !entry.b) return // incomplete: nothing to send
      void send({ operand_a: operand(entry.a), operator: entry.op, operand_b: operand(entry.b) })
      return
    }
    if (error) {
      setError(null)
      dismissError()
    }
    if (key.kind === 'clear') {
      setEntry(EMPTY)
      setResult(null)
      return
    }
    if (key.kind === 'operator') {
      // Chaining: the shown result becomes the first operand.
      if (result) {
        // A result beyond the operand limits would always be rejected: keep it on screen.
        if (!fitsOperand(result.result)) {
          setError(RESULT_TOO_LARGE)
          return
        }
        setEntry({ a: result.result, op: key.value, b: '' })
        setResult(null)
      } else if (entry.a && !entry.b) {
        setEntry({ ...entry, op: key.value })
      }
      return
    }
    const char = key.kind === 'digit' ? key.value : '.'
    // After a result, typing starts a new operation.
    const base = result ? EMPTY : entry
    setResult(null)
    setEntry(
      base.op ? { ...base, b: appendChar(base.b, char) } : { ...base, a: appendChar(base.a, char) },
    )
  }

  let expression = ''
  let value: string
  if (pending && entry.op) {
    expression = `${entry.a} ${OPERATOR_SYMBOLS[entry.op]} ${entry.b} =`
    value = 'Calculating…'
  } else if (result) {
    expression = `${formatExpression(result)} =`
    value = result.result
  } else {
    if (entry.op) expression = `${entry.a} ${OPERATOR_SYMBOLS[entry.op]}`
    value = (entry.op ? entry.b : entry.a) || '0'
  }

  return (
    <section className="calc" aria-labelledby="calc-title">
      <h2 id="calc-title" className="page-title">
        Calculator
      </h2>
      <div className="calc__body">
        <output
          className={`calc__display${error ? ' calc__display--error' : ''}`}
          aria-live="polite"
          aria-describedby={error ? 'calc-error' : undefined}
        >
          <span className="calc__expression">{expression}</span>
          <span className="calc__value">{value}</span>
        </output>
        {error && (
          <p id="calc-error" className="calc__error" role="alert">
            {error}
          </p>
        )}
        <div className="calc__keys">
          {KEYS.map((key) => {
            const { text, label, className } = keyProps(key)
            return (
              <Button
                key={label ?? text}
                variant={key.kind === 'equals' ? 'contained' : 'outlined'}
                className={`calc__key ${className}`}
                aria-label={label}
                disabled={pending}
                onClick={() => press(key)}
                sx={{ minWidth: 0, minHeight: 48, fontSize: '1.25rem' }}
              >
                {text}
              </Button>
            )
          })}
        </div>
      </div>
    </section>
  )
}
