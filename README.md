# ai-calculator-front

React 19 + TypeScript + Vite frontend for the AI Calculator. Backend: [`ai-calculator-back`](https://github.com/JavierSolsona/ai-calculator-back) (Django).

This project was built by the [AI Engineering Team](https://github.com/JavierSolsona/ai-engineering-team-calculator), a set
of Claude Code agents that implement features across this repository and the backend.

## Pages

| Route         | Page                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------- |
| `/login`      | Log in with email + password, then go to `/calculator`. `/` and unknown routes redirect here |
| `/register`   | Create an account (name, email, password), then go to `/login` with a success message        |
| `/calculator` | Two-number calculator (`+ − × ÷`). The home page after login                                 |
| `/history`    | Table of the user's stored operations: pagination, date filter, delete with confirmation     |
| `/home`       | Old link: redirects to `/calculator`                                                         |

Session handling:

- Every guest or logged-in page checks the session once on mount with
  `GET /api/auth/session/`. It answers 200 whether or not the user is logged in, so a logged-out
  visit logs no 401 in the browser console. There is no frontend session cache.
- A logged-in user who opens `/login`, `/register` or `/` goes to `/calculator`. If the check
  fails (backend unreachable, 5xx, malformed answer), the guest page is shown anyway, so nobody
  is blocked from logging in.
- Without a session, `/calculator` and `/history` go to `/login`. If the check fails there, the
  page shows the error with **Retry**. A 401 from an operations request (the session ended
  while using the page) also goes to `/login`.

Logged-in pages share a **side panel** (`src/components/AppLayout.tsx`): links to Calculator and
History (the current one has `aria-current="page"`), the user's name and **Log out**. At MUI's
`md` breakpoint (900px) and above it is always visible; below, a menu button in the top bar
opens it as a drawer, which closes on navigation. Moving between Calculator and History does not
check the session again.

Calculator (`src/pages/CalculatorPage.tsx`):

- Build an expression of **2 to 5 numbers** with `+ − × ÷` and parentheses, e.g.
  `(7 + 5) × 2 − 4 ÷ 2`, and press `=`. The backend computes it (usual precedence, left to
  right, parentheses first), stores it (`POST /api/operations/` with `{"expression": "…"}`) and
  returns the result, which is shown. Nothing is calculated in the browser. Pressing an operator
  after a result uses that result as the first number (a negative one keeps its minus, `-3 + 2`);
  a digit or `(` starts a new expression.
- Input that can never be valid is blocked while typing: implicit multiplication (`2(3)`,
  `(2)3`), empty parentheses, `)` without an open `(` or after an operator, an operator at the
  start or after `(`. An operator right after another replaces it. Each number is limited to the
  backend's 15 integer digits and 10 decimals.
- Hints (not errors) under the display: the operator that would start a 6th number shows
  "Up to 5 numbers."; `=` with unclosed parentheses sends nothing and shows "Close all
  parentheses." (they are not closed automatically). Other incomplete input sends nothing. All
  keys are disabled and the display shows "Calculating…" while the request runs.
- A failed operation is not stored. The reason (e.g. "Cannot divide by zero.") appears inline
  and in the pop-up. When the server does not answer, the message says the operation was not
  saved and the pop-up offers **Retry**, which sends the same operation again.

History (`src/pages/HistoryPage.tsx`):

- Columns Date (local time), Operation, Result and Actions; newest first; 10, 25 or 50 rows per
  page (server-side pagination). A stale page number ("Invalid page.") resets to page 1.
- Date filter with date-only inputs. With **Date range** unchecked, one **Date** field filters
  one day; checked, **From** and **To** filter a range, both days inclusive. Days are the user's
  local days: the frontend sends `from` = first day 00:00 and `to` = the day after the last day
  00:00, with the local UTC offset (`dayRange()` in `src/api/operations.ts`). Empty or reversed
  dates are reported inline without a request.
- Page, rows per page and filter live in the URL (`?page=2&page_size=25&date=2026-12-14`, or
  `?from=2026-12-01&to=2026-12-14`), so reload and back/forward keep the view. Invalid values
  in the URL are ignored.
- **Delete** opens a confirmation dialog. Cancel (or Escape) changes nothing. Confirm
  soft-deletes the operation (`DELETE /api/operations/{id}/`), shows "Operation deleted." and
  reloads the page (the previous page if it was the last row). A 404 counts as already deleted.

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
  `ai-calculator-back` (it has its own compose with PostgreSQL). Without it the login page still
  shows, and logging in reports that the server could not be reached.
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

- `pnpm test:e2e` (project `chromium`): backend mocked (`e2e/mocks.ts`), so no Django needed.
  - `e2e/auth.spec.ts`: register (inline errors with no request, success, duplicate email),
    login (success to `/calculator`, 401, unreachable backend + Retry, 429 wait time), logout
    from the panel, `/home` redirects, and `/` loading with only the session call and no
    console errors.
  - `e2e/session.spec.ts`: logged out, `/`, `/login`, `/register`, `/calculator` and `/history`
    log no console errors; logged in, the guest pages redirect to `/calculator`; an unreachable
    session check still shows the login form, and shows Retry on a protected page; no health or
    `me/` calls.
  - `e2e/calculator.spec.ts`: login lands on `/calculator` with the panel, `12 × 3` request
    body and CSRF header, division by zero feedback, unreachable backend + Retry, panel
    navigation, guest-page redirects.
  - `e2e/history.spec.ts`: table, pagination and rows per page, single-date and range filters
    (date-only inputs, local-day bounds, reload keeps the filter), From > To error without a
    request, empty states, delete (Cancel, Confirm with CSRF, failure keeps the row).
  - `e2e/robustness.spec.ts`: hung-backend timeout, malformed and HTML 200 responses, focus
    after Retry (History load and session check).
  - `e2e/mobile.spec.ts`: 375px phone layout (no sideways scroll; the panel opens from the menu
    button and closes on navigation; calculator keys, History filters, table and the delete
    dialog fit with 24px+ targets; History Retry uses the page font; login and register forms
    and the pop-up fit).
- `pnpm test:e2e:live` (project `live`): `e2e/*.live.spec.ts` against the real Django backend on
  `127.0.0.1:8000`, checking the full path including CORS, CSRF and the session cookie. Start
  the backend first (`docker compose up` in `ai-calculator-back`, or
  `uv run python manage.py runserver 127.0.0.1:8000`), with its migrations applied.
  - `e2e/auth.live.spec.ts`: no console errors on a logged-out `/login`; register, log in to
    `/calculator`, reload, guest pages redirect while logged in, log out from the panel,
    duplicate email.
  - `e2e/calculator.live.spec.ts`: `7 + 5` stored, `8 ÷ 0` rejected and not stored, History
    row, single-date and range filters, reload, delete (Cancel, then Confirm), stays deleted
    after reload, log out.
  - Each run registers new `e2e-…@example.com` users and never deletes them: 3 register calls
    and 2 login calls per run. The backend allows 20 registrations per hour per IP by default
    (`AUTH_REGISTER_THROTTLE_RATE`).

Failure screenshots and traces go to `test-results/` (gitignored).

## Structure

```
src/
  api/          typed fetch wrapper (client.ts), CSRF helper (csrf.ts) and endpoint modules
                (auth.ts, operations.ts)
  auth/         client-side form validation (same rules as the backend)
  history/      History URL params (page, page size, date filter)
  hooks/        data and form hooks (useSession, useOperations, useAuthForm, useNotify, …)
  components/   UI components with co-located CSS and tests (AppLayout, GuestOnly,
                HistoryFilter, DeleteOperationDialog, NotificationProvider)
  pages/        route pages (LoginPage, RegisterPage, CalculatorPage, HistoryPage) with tests
  test/         test setup, fetch mocks and renderApp
e2e/            Playwright end-to-end tests (mocks.ts: shared mocked backend)
```

## API client behaviour (`src/api/client.ts`)

- `getJson(path, options)`, `postJson(path, body?, options)` and `deleteJson(path, options)`.
  `postJson` sends `Content-Type: application/json` only when there is a body.
- API paths always include the trailing slash, with any query string after it
  (`/api/operations/?page=2`). Query strings are built with `URLSearchParams`, which encodes the
  `+` of a UTC offset as `%2B` (required by the backend).
- `credentials` is only sent when asked for. Every `/api/auth/` and `/api/operations/` call uses
  `credentials: 'include'`, and every POST or DELETE goes through `sendWithCsrf` (`csrf.ts`),
  which first gets a fresh CSRF token from `GET /api/auth/csrf/` and sends it as `X-CSRFToken`
  (login and logout rotate it).
- The frontend does not call `GET /api/health/` (the backend keeps it for its Docker
  healthcheck) or `GET /api/auth/me/` (the session check uses `GET /api/auth/session/`).
- Non-2xx responses raise `ApiError` with the status code. A JSON error body (DRF's
  `{"field": [...]}` or `{"detail": "..."}`) is parsed into `ApiError.body`; other bodies, such
  as Django's HTML error pages, are never parsed. A numeric `Retry-After` header is read into
  `ApiError.retryAfterSeconds` when the browser exposes it (cross-origin, only if the backend
  lists it in `Access-Control-Expose-Headers`; otherwise the wait comes from DRF's 429 text).
- A 204 response resolves to `undefined`.
- If the backend is unreachable or the request is blocked by CORS, it raises `NetworkError`.
- If there's no response within 10 s (`DEFAULT_TIMEOUT_MS`, or `timeoutMs` per call), it raises
  `TimeoutError`, a kind of `NetworkError`. The UI says the server could not be reached and
  offers Retry.
- A 2xx body that isn't JSON raises `InvalidResponseError`. Endpoint modules check the JSON shape
  (see `parseSessionResponse` and `parseOperationsPage`) and raise the same error on a mismatch.

The dev server binds `127.0.0.1:5173`, so both `http://localhost:5173` and
`http://127.0.0.1:5173` work (both are in the backend's CORS allow-list).
