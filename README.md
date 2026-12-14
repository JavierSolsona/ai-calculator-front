# ai-calculator-front

React 19 + TypeScript + Vite frontend for the AI Calculator. Backend: `ai-calculator-back` (Django).

## Pages

Every page shows the app shell (the `AI Calculator` heading and the backend status card).

| Route       | Page                                                                                   |
| ----------- | -------------------------------------------------------------------------------------- |
| `/login`    | Log in with email + password, then go to `/home`. `/` and unknown routes redirect here |
| `/register` | Create an account (name, email, password), then go to `/login` with a success message  |
| `/home`     | The logged-in user's name and a **Log out** button. Without a session, go to `/login`  |

Form rules (same as the backend, which stays authoritative):

- Name: required, 3 to 150 characters after trimming.
- Email: required, a valid `local@domain.tld` address, at most 50 characters.
- Password: at least 16 characters (not trimmed). The backend also rejects common, all-numeric
  and too-similar passwords; those messages come back under the Password field.

Errors appear under each field. Backend errors also appear in a pop-up (snackbar). When the
backend does not answer, the pop-up has a **Retry** button that submits the form again; nothing
is retried automatically (register is not idempotent, and retries count against the login and
register rate limits). A 429 shows how long to wait.

UI library: [Material UI](https://mui.com/material-ui/) (`@mui/material` with its Emotion peers),
themed in `src/theme.ts` to use the page font and follow the system light/dark setting. Import
components **by path** (`import Button from '@mui/material/Button'`); ESLint rejects
`import { Button } from '@mui/material'`. Routing: `react-router` (declarative mode,
`BrowserRouter` in `main.tsx`).

## Setup

Requires Node 22+ and pnpm 11. The pnpm version is pinned in `package.json` (`packageManager`);
run `corepack enable` once so the pinned version is used.

```bash
corepack enable        # once per machine
pnpm install
cp .env.example .env   # optional in development; defaults to port 8000 on the page's host
pnpm dev               # http://localhost:5173 (allowed by backend CORS)
```

| Script               | Purpose                                               |
| -------------------- | ----------------------------------------------------- |
| `pnpm dev`           | Dev server on port 5173                               |
| `pnpm build`         | Type-check and production build into `dist/`          |
| `pnpm typecheck`     | Type-check only (`tsc -b`)                            |
| `pnpm test`          | Unit tests once (Vitest + Testing Library)            |
| `pnpm test:coverage` | Unit tests with v8 coverage (fails below 80%)         |
| `pnpm lint`          | ESLint (strict type-aware rules + jsx-a11y)           |
| `pnpm knip`          | Dead-code check: unused files, exports, dependencies  |
| `pnpm format`        | Format with Prettier (`format:check` to verify only)  |
| `pnpm test:e2e`      | Playwright end-to-end tests (backend mocked)          |
| `pnpm test:e2e:live` | Playwright tests against the real backend on `:8000`  |
| `pnpm test:e2e:ui`   | Playwright interactive UI mode (mocked-backend tests) |

CI (`.github/workflows/ci.yml`) runs format check, type-check, lint, Knip, unit tests with
coverage, build and the mocked e2e tests on every pull request.

Lint uses the `strictTypeChecked` and `stylisticTypeChecked` presets of `typescript-eslint`, plus
the `eslint-plugin-jsx-a11y` recommended rules for components (`src/**/*.tsx`). Every rule that is
adjusted is explained in `eslint.config.js`. Coverage thresholds (80% lines, branches, functions
and statements) live in `vite.config.ts`; the HTML report goes to `coverage/` (gitignored).

## Docker (local development)

Requires Docker with Docker Compose. The container runs the Vite dev server with hot reload
(HMR); it is **not** a production image.

```bash
docker compose up --build   # http://localhost:5173
docker compose down         # stop
```

- Only `src/`, `public/` and `index.html` are bind-mounted (read-only), so edits there reload
  the app without rebuilding. Everything else, including `node_modules`, comes from the image:
  after changing `package.json`, `pnpm-lock.yaml`, `vite.config.ts` or other config files, run
  `docker compose up --build` again. The rebuild always gives fresh dependencies; there is no
  `node_modules` volume to renew.
- The container never writes into your checkout, so it works whatever your host user's uid is,
  and it does not need a host `pnpm install` (you still need one for lint, typecheck, the git
  hooks and Playwright).
- The container starts Vite directly (not `pnpm dev`), so pnpm's pre-run dependency check never
  tries to reinstall at start-up.
- By default the app calls the backend on port 8000 of the page's own host name
  (`http://localhost:8000` from `http://localhost:5173`, `http://127.0.0.1:8000` from
  `http://127.0.0.1:5173`), so the `SameSite=Lax` session cookie works on both. To use another
  backend, run `VITE_API_BASE_URL=http://… docker compose up` (or put it in `.env`, which
  Compose reads). A value in `.env.local` is ignored in the container (the compose file always
  passes the variable, blank by default); it only applies to `pnpm dev` on the host.
- The backend is not part of this compose file: start it with `docker compose up --build` in
  `ai-calculator-back` (it has its own compose with PostgreSQL). Without it the app shows
  "Backend unavailable" with Retry.
- The container publishes port 5173, the same as `pnpm dev` on the host: run one or the other.
- On Docker Desktop (macOS/Windows), file change events may not reach the container; if hot
  reload does not trigger there, file watching needs polling (`server.watch.usePolling` in
  Vite), which is not configured.

## Git hooks and commit messages

Hooks are managed by [husky](https://typicode.github.io/husky/) and install automatically on
`pnpm install` (the `prepare` script). They live in `.husky/`:

| Hook         | Runs                                                                               |
| ------------ | ---------------------------------------------------------------------------------- |
| `pre-commit` | `lint-staged`: ESLint `--fix` + Prettier on staged files (`lint-staged.config.js`) |
| `commit-msg` | `commitlint`: the message must follow Conventional Commits                         |
| `pre-push`   | `pnpm typecheck && pnpm test` (e2e tests are left to CI)                           |

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/):
`type(optional-scope): description`, header up to 100 characters. Allowed types: `feat`, `fix`,
`docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert` (same list as the
backend). Examples:

```text
feat(api): add calculation endpoint client
fix(a11y): avoid nested live regions
docs: document the commit convention
```

In an emergency, `git commit --no-verify` (or `git push --no-verify`) skips the hooks. CI still
runs the `pre-commit` and `pre-push` checks (lint, format, typecheck, tests), so those problems
are caught there. CI does **not** lint commit messages, so a message committed with
`--no-verify` (or in the GitHub web UI) is not checked: keep it conventional by hand.

## Configuration

- `VITE_API_BASE_URL`: backend base URL (a trailing slash is ignored).
  - Development and tests: optional. Defaults to port 8000 on the **same host name as the page**
    (`http://localhost:8000` when the app is opened on `localhost`, `http://127.0.0.1:8000` on
    `127.0.0.1`), so the session cookie always works.
  - **Production builds: required.** `pnpm build` fails if it is missing, so a deployed bundle
    never points at the visitor's own `localhost`. Example:
    `VITE_API_BASE_URL=https://api.example.com pnpm build`.

> **Never put secrets in `VITE_*` variables.** Vite inlines them into the JavaScript bundle,
> which anyone can download and read.

**Login needs the page and the API on the same host name.** The session cookie is
`SameSite=Lax`, and `localhost` and `127.0.0.1` are different sites: a cookie set by
`localhost:8000` is not sent from `127.0.0.1:5173`. The development default follows the page's
host, so this only matters when you set `VITE_API_BASE_URL` yourself: then open the app on the
same host name as that URL. In production the frontend and the API must share a registrable
domain.

## End-to-end tests (Playwright)

First time only, download the browser:

```bash
pnpm exec playwright install chromium
```

Tests run against `http://127.0.0.1:5173`. If a dev server is already running there (the
frontend container from `docker compose up`, or your own `pnpm dev`), Playwright reuses it with
that server's own `VITE_API_BASE_URL`. The container leaves it blank by default, and so does
`pnpm dev` without the variable: the API then follows the page host (`127.0.0.1`), so the session
cookie works. If it is set to another host name, the live auth tests fail with a clear message. Otherwise it starts `pnpm dev` itself with `VITE_API_BASE_URL=http://127.0.0.1:8000`
(same host as the page, so the session cookie works). CI always starts `pnpm dev` (no Docker).
`e2e/auth.live.spec.ts` first checks that the API host matches the page host and that
`GET csrf/` sets a cookie the page can see, and fails with a clear message if not.

- `pnpm test:e2e` (project `chromium`): backend mocked, so no Django needed.
  - `e2e/health.spec.ts`: connected, unavailable + retry, HTTP-error states, no console errors.
  - `e2e/robustness.spec.ts`: hung-backend timeout, malformed 200 responses, focus after Retry.
  - `e2e/auth.spec.ts`: register (inline errors with no request, success, duplicate email),
    login (success to `/home`, 401, unreachable backend + Retry, 429 wait time), logout, the
    `/home` redirect without a session, and `/` loading with only the health call.
  - `e2e/mobile.spec.ts`: 375px phone layout (no sideways scroll, card fits, status text wraps
    naturally, Retry is tappable and uses the page font; login, register and home forms and the
    pop-up fit, with 24px+ targets).
- `pnpm test:e2e:live` (project `live`): `e2e/*.live.spec.ts` against the real Django backend on
  `127.0.0.1:8000`, checking the full path including CORS, CSRF and the session cookie. Start
  the backend first (`docker compose up` in `ai-calculator-back`, or
  `uv run python manage.py runserver 127.0.0.1:8000`).
  - `e2e/auth.live.spec.ts` registers a new `e2e-<timestamp>@example.com` user on every run and
    never deletes it. Each run makes 2 register calls and 1 login call; the backend allows 20
    registrations per hour per IP by default (`AUTH_REGISTER_THROTTLE_RATE`).

Failure screenshots and traces go to `test-results/` (gitignored).

## Structure

```
src/
  api/          typed fetch wrapper (client.ts) and endpoint modules (health.ts, auth.ts)
  auth/         client-side form validation (same rules as the backend)
  hooks/        data and form hooks (useHealthCheck, useCurrentUser, useAuthForm, useNotify)
  components/   UI components with co-located CSS and tests (HealthStatus, NotificationProvider)
  pages/        route pages (LoginPage, RegisterPage, HomePage) with co-located tests
  test/         test setup, fetch mocks and renderApp
e2e/            Playwright end-to-end tests
```

## API client behaviour (`src/api/client.ts`)

- `getJson(path, options)` and `postJson(path, body?, options)`. `postJson` sends
  `Content-Type: application/json` only when there is a body.
- API paths always include the trailing slash (`/api/health/`).
- `credentials` is only sent when asked for. Health sends none; every `/api/auth/` call uses
  `credentials: 'include'`, and every auth POST first gets a fresh CSRF token from
  `GET /api/auth/csrf/` and sends it as `X-CSRFToken` (login and logout rotate it).
- Non-2xx responses raise `ApiError` with the status code. A JSON error body (DRF's
  `{"field": [...]}` or `{"detail": "..."}`) is parsed into `ApiError.body`; other bodies, such
  as Django's HTML error pages, are never parsed. A numeric `Retry-After` header is read into
  `ApiError.retryAfterSeconds` when the browser exposes it (cross-origin, only if the backend
  lists it in `Access-Control-Expose-Headers`; otherwise the wait comes from DRF's 429 text).
- A 204 response resolves to `undefined`.
- If the backend is unreachable or the request is blocked by CORS, it raises `NetworkError`.
- If there's no response within 10 s (`DEFAULT_TIMEOUT_MS`, or `timeoutMs` per call), it raises
  `TimeoutError`, a kind of `NetworkError`. The UI shows "Backend unavailable" with Retry.
- A 2xx body that isn't JSON raises `InvalidResponseError`. Endpoint modules check the JSON shape
  (see `parseHealthResponse`) and raise the same error on a mismatch.

The dev server binds `127.0.0.1:5173`, so both `http://localhost:5173` and
`http://127.0.0.1:5173` work (both are in the backend's CORS allow-list).
