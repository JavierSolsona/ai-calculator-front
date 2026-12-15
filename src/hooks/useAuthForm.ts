import { useEffect, useRef, useState, type ChangeEvent, type SubmitEvent } from 'react'
import { ApiError } from '../api/client'
import { toFormErrors, type AuthField, type FormErrors } from '../api/auth'
import type { FieldErrors } from '../auth/validation'
import { useDismissError, useNotify } from './useNotify'

interface UseAuthFormOptions<K extends AuthField> {
  initialValues: Record<K, string>
  /** Field order: the first invalid field gets focus. */
  fields: readonly K[]
  validate: (values: Record<K, string>) => FieldErrors<K>
  /** Sends the request and handles success (notify + navigate). Errors are thrown. */
  send: (values: Record<K, string>) => Promise<void>
  /** Lets a page adjust the snackbar text; `afterUnreachable` is true when the previous
   * attempt got no answer (the request may have reached the server anyway). */
  errorMessage?: (errors: FormErrors, context: { afterUnreachable: boolean }) => string | undefined
}

/**
 * Form state for Login and Register:
 * - validates on submit, then again on change for fields that already show an error;
 *   invalid input sends no request;
 * - backend field errors go inline and, with every other failure, to the snackbar;
 * - when the backend does not answer, the snackbar offers Retry, which submits the form again
 *   (same as pressing the submit button). Nothing is retried automatically.
 */
export function useAuthForm<K extends AuthField>({
  initialValues,
  fields,
  validate,
  send,
  errorMessage,
}: UseAuthFormOptions<K>) {
  const notify = useNotify()
  const dismissError = useDismissError()
  const formRef = useRef<HTMLFormElement>(null)
  const lastAttemptUnreachable = useRef(false)
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState<FieldErrors<K>>({})
  /** Form-level message shown above the submit button (e.g. "Invalid email or password."). */
  const [formError, setFormError] = useState<string | undefined>()
  const [submitting, setSubmitting] = useState(false)
  const mounted = useRef(false)

  // The snackbar lives above the routes, so an error from this form would otherwise stay open
  // on the next page, where its Retry has no form to submit. Close it when the page goes away.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      dismissError()
    }
  }, [dismissError])

  function handleChange(field: K) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const next = { ...values, [field]: event.target.value }
      setValues(next)
      if (errors[field]) setErrors((prev) => ({ ...prev, [field]: validate(next)[field] }))
    }
  }

  function focusFirstError(found: FieldErrors<K>) {
    const first = fields.find((field) => found[field])
    const input = first ? formRef.current?.elements.namedItem(first) : null
    if (input instanceof HTMLInputElement) input.focus()
  }

  async function submit() {
    const clientErrors = validate(values)
    setErrors(clientErrors)
    setFormError(undefined)
    if (Object.keys(clientErrors).length > 0) {
      focusFirstError(clientErrors)
      return
    }

    // A new attempt makes the previous error stale: close it so it cannot follow the user
    // to /calculator after a successful login. A failure below shows a fresh one.
    dismissError()
    setSubmitting(true)
    try {
      await send(values)
      lastAttemptUnreachable.current = false
    } catch (error) {
      // The user left the page while the request was in flight: there is no form to show
      // the error in, and a Retry would have nothing to submit.
      if (!mounted.current) return
      const result = toFormErrors(error)
      const serverErrors: FieldErrors<K> = {}
      for (const field of fields) {
        const messages = result.fields[field]
        if (messages) serverErrors[field] = messages.join(' ')
      }
      setErrors(serverErrors)
      if (error instanceof ApiError && error.status === 401) setFormError(result.message)
      focusFirstError(serverErrors)

      const message =
        errorMessage?.(result, { afterUnreachable: lastAttemptUnreachable.current }) ??
        result.message ??
        'Something went wrong. Please try again.'
      lastAttemptUnreachable.current = result.retryable
      notify({
        severity: 'error',
        message,
        ...(result.retryable && {
          action: { label: 'Retry', onClick: () => formRef.current?.requestSubmit() },
        }),
      })
      setSubmitting(false)
    }
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    void submit()
  }

  /** Props for an MUI `TextField`: name (used to focus it), value, change handler, error flag. */
  function fieldProps(field: K) {
    return {
      name: field,
      value: values[field],
      onChange: handleChange(field),
      error: Boolean(errors[field]),
    }
  }

  return { formRef, errors, formError, submitting, handleSubmit, fieldProps }
}
