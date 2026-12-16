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

/** Backend number limits (api-contract.md): input beyond them is blocked while typing. */
const MAX_INTEGER_DIGITS = 15
const MAX_DECIMALS = 10
/** Numbers per expression (api-contract.md: 2 to 5). */
const MAX_NUMBERS = 5

const UNREACHABLE_NOT_SAVED = 'Could not reach the server. The operation was not saved.'
/** A timeout is not a "never arrived": the backend may have stored the row after we gave up. */
const TIMEOUT_MAYBE_SAVED =
  'The server did not answer in time. The operation may have been saved; check History before trying again.'
const RESULT_TOO_LARGE = 'The result is too large to use in a new operation.'
const HINT_MAX_NUMBERS = 'Up to 5 numbers.'
const HINT_CLOSE_PARENTHESES = 'Close all parentheses.'

/** One piece of the expression being typed. The number being typed is the last token. */
type Token =
  | { kind: 'number'; value: string }
  | { kind: 'operator'; value: Operator }
  | { kind: 'open' }
  | { kind: 'close' }

/** Appends a digit or "." to a number, or returns it unchanged if that breaks a limit. */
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

/** Whether a value (e.g. a backend result) fits the number limits, sign excluded. */
function fitsOperand(value: string): boolean {
  const [integer, decimals = ''] = value.replace('-', '').split('.')
  return integer.length <= MAX_INTEGER_DIGITS && decimals.length <= MAX_DECIMALS
}

/** Unclosed `(` count. */
const openParentheses = (tokens: Token[]) =>
  tokens.reduce((n, t) => n + (t.kind === 'open' ? 1 : t.kind === 'close' ? -1 : 0), 0)

const countNumbers = (tokens: Token[]) => tokens.filter((t) => t.kind === 'number').length

/** A number or `)` ends an operand: an operator or `)` may follow it. */
const endsOperand = (token: Token | undefined) =>
  token?.kind === 'number' || token?.kind === 'close'

/**
 * The tokens in the API's canonical ASCII form, e.g. `(7 + 5) * 2 - 4 / 2`. A trailing "."
 * is dropped ("5." is sent as "5"). A trailing operator keeps its trailing space.
 */
function toExpression(tokens: Token[]): string {
  return tokens
    .map((t) => {
      switch (t.kind) {
        case 'number':
          return t.value.replace(/\.$/, '')
        case 'operator':
          return ` ${t.value} `
        case 'open':
          return '('
        case 'close':
          return ')'
      }
    })
    .join('')
}

/** Display form of (part of) the expression being typed, e.g. `(7 + 5) ×`. */
const display = (tokens: Token[]) => formatExpression(toExpression(tokens)).trim()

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
  | { kind: 'open' }
  | { kind: 'close' }
  | { kind: 'equals' }
  | { kind: 'clear' }

const digit = (value: string): Key => ({ kind: 'digit', value })
const operator = (value: Operator): Key => ({ kind: 'operator', value })

/** Keypad, row by row (4 columns; 0 spans 2). */
const KEYS: Key[] = [
  { kind: 'clear' },
  { kind: 'open' },
  { kind: 'close' },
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
    case 'open':
      return { text: '(', label: 'Open parenthesis', className: '' }
    case 'close':
      return { text: ')', label: 'Close parenthesis', className: '' }
    case 'equals':
      return { text: '=', label: 'Equals', className: '' }
    case 'clear':
      return { text: 'C', label: 'Clear', className: '' }
  }
}

/**
 * Expression calculator: up to 5 numbers with `+ − × ÷` and parentheses. `=` stores the
 * expression through the backend, which computes the result (precedence included); nothing
 * is calculated here. Input that can never be valid (implicit multiplication, empty or
 * unbalanced parentheses, a 6th number) is blocked while typing. A failed operation is not
 * stored and is explained inline and in the snackbar (with Retry when the server could not
 * be reached; not after a timeout, when the operation may have been stored anyway).
 */
export default function CalculatorPage() {
  const notify = useNotify()
  const dismissError = useDismissError()
  const sessionExpired = useSessionExpired()
  const [tokens, setTokens] = useState<Token[]>([])
  /** The last stored operation, shown until the next key press. */
  const [result, setResult] = useState<Operation | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Why the last key did nothing (not an error); cleared when the expression changes. */
  const [hint, setHint] = useState<string | null>(null)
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
    setHint(null)
    setPending(true)
    try {
      const stored = await createOperation(input)
      if (!mounted.current) return
      setResult(stored)
      setTokens([])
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

  /** Replaces the expression (and drops the shown result and any hint). */
  function edit(next: Token[]) {
    setTokens(next)
    setResult(null)
    setHint(null)
  }

  function press(key: Key) {
    if (pending) return
    const last = tokens.at(-1)
    if (key.kind === 'equals') {
      if (openParentheses(tokens) > 0) {
        setHint(HINT_CLOSE_PARENTHESES)
        return
      }
      // Incomplete (empty, no operator, trailing operator): nothing to send.
      if (!endsOperand(last) || !tokens.some((t) => t.kind === 'operator')) return
      void send({ expression: toExpression(tokens) })
      return
    }
    if (error) {
      setError(null)
      dismissError()
    }
    switch (key.kind) {
      case 'clear':
        edit([])
        return
      case 'operator': {
        // Chaining: the shown result becomes the first number.
        if (result) {
          // A result beyond the number limits would always be rejected: keep it on screen.
          if (!fitsOperand(result.result)) {
            setError(RESULT_TOO_LARGE)
            return
          }
          edit([{ kind: 'number', value: result.result }, key])
        } else if (last?.kind === 'operator') {
          edit([...tokens.slice(0, -1), key])
        } else if (endsOperand(last)) {
          // The operator would start one more number.
          if (countNumbers(tokens) >= MAX_NUMBERS) setHint(HINT_MAX_NUMBERS)
          else edit([...tokens, key])
        }
        return
      }
      case 'open': {
        // After a result, `(` starts a new expression; never right after a number or `)`.
        const base = result ? [] : tokens
        const prev = base.at(-1)
        if (!endsOperand(prev)) edit([...base, { kind: 'open' }])
        return
      }
      case 'close':
        // Only to close an open `(` that already holds a complete operand: no `()` or `(2 +)`.
        if (!result && openParentheses(tokens) > 0 && endsOperand(last)) {
          edit([...tokens, { kind: 'close' }])
        }
        return
      case 'digit':
      case 'point': {
        const char = key.kind === 'digit' ? key.value : '.'
        // After a result, typing starts a new expression.
        const base = result ? [] : tokens
        const prev = base.at(-1)
        if (prev?.kind === 'close') return // no implicit multiplication
        if (prev?.kind === 'number') {
          const value = appendChar(prev.value, char)
          if (value !== prev.value) edit([...base.slice(0, -1), { kind: 'number', value }])
        } else {
          edit([...base, { kind: 'number', value: appendChar('', char) }])
        }
        return
      }
    }
  }

  let expression: string
  let value: string
  if (pending) {
    expression = `${display(tokens)} =`
    value = 'Calculating…'
  } else if (result) {
    expression = `${formatExpression(result.expression)} =`
    value = result.result
  } else {
    // The number being typed is shown large; everything before it on the line above.
    const last = tokens.at(-1)
    const typing = last?.kind === 'number'
    expression = display(typing ? tokens.slice(0, -1) : tokens)
    value = typing ? last.value : '0'
  }

  const describedBy = [error && 'calc-error', hint && 'calc-hint'].filter(Boolean).join(' ')

  return (
    <section className="calc" aria-labelledby="calc-title">
      <h2 id="calc-title" className="page-title">
        Calculator
      </h2>
      <div className="calc__body">
        <output
          className={`calc__display${error ? ' calc__display--error' : ''}`}
          aria-live="polite"
          aria-describedby={describedBy || undefined}
        >
          <span className="calc__expression">{expression}</span>
          <span className="calc__value">{value}</span>
        </output>
        {error && (
          <p id="calc-error" className="calc__error" role="alert">
            {error}
          </p>
        )}
        {/* Always rendered, so screen readers announce the hint when it appears. */}
        <p id="calc-hint" className="calc__hint" role="status">
          {hint}
        </p>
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
