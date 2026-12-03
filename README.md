# ai-calculator-front

React 19 + TypeScript + Vite frontend for the AI Calculator. Backend: `ai-calculator-back` (Django).

## Setup

Requires Node 22+ and pnpm 11 (pinned via `packageManager`; `corepack enable` picks it up).

```bash
pnpm install
cp .env.example .env   # optional; defaults to http://localhost:8000
pnpm dev               # http://localhost:5173 (allowed by backend CORS)
```

| Script | Purpose |
|---|---|
| `pnpm dev` | Dev server on port 5173 |
| `pnpm build` | Type-check and production build into `dist/` |
| `pnpm typecheck` | Type-check only (`tsc -b`) |
| `pnpm test` | Run tests once (Vitest + Testing Library) |
| `pnpm lint` | ESLint |
| `pnpm test:e2e` | Playwright end-to-end tests (backend mocked) |
| `pnpm test:e2e:live` | Playwright tests against the real backend on `:8000` |
| `pnpm test:e2e:ui` | Playwright interactive UI mode |

## End-to-end tests (Playwright)

First time only, download the browser:

```bash
pnpm exec playwright install chromium
```

Playwright starts the Vite dev server itself (or reuses one already on `:5173`).

- `pnpm test:e2e`: runs `e2e/health.spec.ts` with `/api/health/` mocked, so no backend is
  needed. It covers the connected, unavailable + retry, and HTTP-error states, plus no console errors.
  It also runs `e2e/robustness.spec.ts` (hung backend timeout, malformed 200 responses, focus after Retry)
  and `e2e/mobile.spec.ts`: the 375px phone layout (no sideways scroll, card fits,
  status text wraps naturally, Retry button is tappable and uses the page font).
- `pnpm test:e2e:live`: runs `e2e/live.spec.ts` against the real Django backend, which
  checks the full path including CORS. Start the backend first (`python manage.py runserver`).

Failure screenshots and traces go to `test-results/` (gitignored).

## Configuration

- `VITE_API_BASE_URL` — backend base URL, no trailing slash. Default `http://localhost:8000`.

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
- If there's no response within 10 s (`DEFAULT_TIMEOUT_MS`, or `timeoutMs` per call), it raises `TimeoutError`,
  a kind of `NetworkError`. The UI shows "Backend unavailable" with Retry.
- A 2xx body that isn't JSON raises `InvalidResponseError`. Endpoint modules check the JSON shape
  (see `parseHealthResponse`) and raise the same error on a mismatch.

The dev server binds `127.0.0.1:5173`, so both `http://localhost:5173` and
`http://127.0.0.1:5173` work (both are in the backend's CORS allow-list).
