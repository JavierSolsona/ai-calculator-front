import type { LoginInput, RegisterInput } from '../api/auth'

// Same limits as the backend (api-contract.md). The backend stays authoritative: its
// extra password checks (common, numeric, similar) come back as field errors.
export const NAME_MIN_LENGTH = 3
export const NAME_MAX_LENGTH = 150
export const EMAIL_MAX_LENGTH = 50
export const PASSWORD_MIN_LENGTH = 16

/** One message per invalid field; an empty object means the input is valid. */
export type FieldErrors<K extends string> = Partial<Record<K, string>>

// Simple `local@domain.tld` shape; the backend does the full check.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/

/**
 * Length in characters (Unicode code points), as the backend counts them with Python's
 * len(). String.length counts UTF-16 code units, so an emoji would count as 2.
 */
function charCount(value: string): number {
  // Code points on purpose (not grapheme clusters): that is what the backend counts.
  return Array.from(value).length
}

function nameError(name: string): string | undefined {
  const trimmed = name.trim()
  if (!trimmed) return 'Name is required.'
  const length = charCount(trimmed)
  if (length < NAME_MIN_LENGTH) {
    return `Name must be at least ${NAME_MIN_LENGTH} characters.`
  }
  if (length > NAME_MAX_LENGTH) {
    return `Name must be at most ${NAME_MAX_LENGTH} characters.`
  }
  return undefined
}

function emailError(email: string, { checkLength }: { checkLength: boolean }): string | undefined {
  const trimmed = email.trim()
  if (!trimmed) return 'Email is required.'
  if (checkLength && charCount(trimmed) > EMAIL_MAX_LENGTH) {
    return `Email must be at most ${EMAIL_MAX_LENGTH} characters.`
  }
  if (!EMAIL_PATTERN.test(trimmed)) return 'Enter a valid email address.'
  return undefined
}

function withoutEmpty<K extends string>(errors: Record<K, string | undefined>): FieldErrors<K> {
  const result: FieldErrors<K> = {}
  for (const key of Object.keys(errors) as K[]) {
    const message = errors[key]
    if (message) result[key] = message
  }
  return result
}

/** Register rules. The password is never trimmed. */
export function validateRegister(input: RegisterInput): FieldErrors<keyof RegisterInput> {
  let passwordError: string | undefined
  if (!input.password) passwordError = 'Password is required.'
  else if (charCount(input.password) < PASSWORD_MIN_LENGTH) {
    passwordError = `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`
  }
  return withoutEmpty({
    name: nameError(input.name),
    email: emailError(input.email, { checkLength: true }),
    password: passwordError,
  })
}

/** Login rules: a valid email and a non-empty password (no length rule, like the backend). */
export function validateLogin(input: LoginInput): FieldErrors<keyof LoginInput> {
  return withoutEmpty({
    email: emailError(input.email, { checkLength: false }),
    password: input.password ? undefined : 'Password is required.',
  })
}
