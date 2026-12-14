import { Link as RouterLink, useNavigate } from 'react-router'
import Button from '@mui/material/Button'
import Link from '@mui/material/Link'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import { DUPLICATE_EMAIL_MESSAGE, register, type RegisterInput } from '../api/auth'
import { PASSWORD_MIN_LENGTH, validateRegister } from '../auth/validation'
import { useAuthForm } from '../hooks/useAuthForm'
import { useNotify } from '../hooks/useNotify'
import './AuthPage.css'

const FIELDS = ['name', 'email', 'password'] as const

export const RETRY_DUPLICATE_HINT = 'If your account was already created, try logging in.'

export default function RegisterPage() {
  const navigate = useNavigate()
  const notify = useNotify()
  const { formRef, errors, submitting, handleSubmit, fieldProps } = useAuthForm<
    keyof RegisterInput
  >({
    initialValues: { name: '', email: '', password: '' },
    fields: FIELDS,
    validate: validateRegister,
    send: async ({ name, email, password }) => {
      await register({ name: name.trim(), email: email.trim(), password })
      notify({ severity: 'success', message: 'Account created. Please log in.' })
      void navigate('/login')
    },
    // An earlier attempt may have created the account even though its answer was lost.
    errorMessage: (result, { afterUnreachable }) =>
      afterUnreachable && result.fields.email?.includes(DUPLICATE_EMAIL_MESSAGE)
        ? `${result.message ?? DUPLICATE_EMAIL_MESSAGE} ${RETRY_DUPLICATE_HINT}`
        : undefined,
  })

  return (
    <section className="auth-card" aria-labelledby="register-title">
      <h2 id="register-title" className="auth-card__title">
        Create an account
      </h2>
      <form ref={formRef} onSubmit={handleSubmit} noValidate>
        <Stack spacing={2}>
          <TextField
            {...fieldProps('name')}
            id="register-name"
            label="Name"
            autoComplete="name"
            required
            fullWidth
            helperText={errors.name}
          />
          <TextField
            {...fieldProps('email')}
            id="register-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            fullWidth
            helperText={errors.email}
          />
          <TextField
            {...fieldProps('password')}
            id="register-password"
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            fullWidth
            helperText={errors.password ?? `At least ${PASSWORD_MIN_LENGTH} characters`}
          />
          <Button type="submit" variant="contained" disabled={submitting} fullWidth>
            {submitting ? 'Creating account…' : 'Create account'}
          </Button>
        </Stack>
      </form>
      <p className="auth-card__switch">
        Already have an account?{' '}
        <Link component={RouterLink} to="/login">
          Log in
        </Link>
      </p>
    </section>
  )
}
