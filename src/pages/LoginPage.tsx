import { Link as RouterLink, useNavigate } from 'react-router'
import Button from '@mui/material/Button'
import Link from '@mui/material/Link'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import { login, type LoginInput } from '../api/auth'
import { validateLogin } from '../auth/validation'
import { useAuthForm } from '../hooks/useAuthForm'
import './AuthPage.css'

const FIELDS = ['email', 'password'] as const

export default function LoginPage() {
  const navigate = useNavigate()
  const { formRef, errors, formError, submitting, handleSubmit, fieldProps } = useAuthForm<
    keyof LoginInput
  >({
    initialValues: { email: '', password: '' },
    fields: FIELDS,
    validate: validateLogin,
    send: async ({ email, password }) => {
      await login({ email: email.trim(), password })
      void navigate('/calculator', { replace: true })
    },
  })

  return (
    <section className="auth-card" aria-labelledby="login-title">
      <h2 id="login-title" className="auth-card__title">
        Log in
      </h2>
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        aria-describedby={formError ? 'login-error' : undefined}
      >
        <Stack spacing={2}>
          <TextField
            {...fieldProps('email')}
            id="login-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            fullWidth
            helperText={errors.email}
          />
          <TextField
            {...fieldProps('password')}
            id="login-password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            fullWidth
            helperText={errors.password}
          />
          {formError && (
            <p id="login-error" className="auth-card__error">
              {formError}
            </p>
          )}
          <Button type="submit" variant="contained" disabled={submitting} fullWidth>
            {submitting ? 'Logging in…' : 'Log in'}
          </Button>
        </Stack>
      </form>
      <p className="auth-card__switch">
        No account yet?{' '}
        <Link component={RouterLink} to="/register">
          Create one
        </Link>
      </p>
    </section>
  )
}
