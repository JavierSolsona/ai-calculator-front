# ai-calculator-front

React 19 + TypeScript + Vite frontend for the AI Calculator. Backend: `ai-calculator-back` (Django).

## Setup

Requires Node 22+ and pnpm 11. The pnpm version is pinned in `package.json` (`packageManager`);
run `corepack enable` once so the pinned version is used.

```bash
corepack enable        # once per machine
pnpm install
cp .env.example .env   # optional in development; defaults to http://localhost:8000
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
  - Development and tests: optional, defaults to `http://localhost:8000`.
  - **Production builds: required.** `pnpm build` fails if it is missing, so a deployed bundle
    never points at the visitor's own `localhost`. Example:
    `VITE_API_BASE_URL=https://api.example.com pnpm build`.

> **Never put secrets in `VITE_*` variables.** Vite inlines them into the JavaScript bundle,
> which anyone can download and read.

## End-to-end tests (Playwright)

First time only, download the browser:

```bash
pnpm exec playwright install chromium
```

Playwright starts the Vite dev server itself (or reuses one already on `127.0.0.1:5173`).

- `pnpm test:e2e` (project `chromium`): backend mocked, so no Django needed.
  - `e2e/health.spec.ts`: connected, unavailable + retry, HTTP-error states, no console errors.
  - `e2e/robustness.spec.ts`: hung-backend timeout, malformed 200 responses, focus after Retry.
  - `e2e/mobile.spec.ts`: 375px phone layout (no sideways scroll, card fits, status text wraps
    naturally, Retry is tappable and uses the page font).
- `pnpm test:e2e:live` (project `live`): `e2e/*.live.spec.ts` against the real Django backend,
  checking the full path including CORS. Start the backend first (`python manage.py runserver`).

Failure screenshots and traces go to `test-results/` (gitignored).

## Structure

```
src/
  api/          typed fetch wrapper (client.ts) and endpoint modules (health.ts)
  hooks/        data hooks (useHealthCheck)
  components/   UI components with co-located CSS and tests
  test/         test setup and fetch mocks
e2e/            Playwright end-to-end tests
```

## API client behaviour (`src/api/client.ts`)

- API paths always include the trailing slash (`/api/health/`).
- Non-2xx responses raise `ApiError` with the status code; the body is never parsed.
- If the backend is unreachable or the request is blocked by CORS, it raises `NetworkError`.
- If there's no response within 10 s (`DEFAULT_TIMEOUT_MS`, or `timeoutMs` per call), it raises
  `TimeoutError`, a kind of `NetworkError`. The UI shows "Backend unavailable" with Retry.
- A 2xx body that isn't JSON raises `InvalidResponseError`. Endpoint modules check the JSON shape
  (see `parseHealthResponse`) and raise the same error on a mismatch.

The dev server binds `127.0.0.1:5173`, so both `http://localhost:5173` and
`http://127.0.0.1:5173` work (both are in the backend's CORS allow-list).
