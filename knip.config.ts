import type { KnipConfig } from 'knip'

// Knip evaluates vite.config.ts for every command/mode, including a production build, which
// refuses to run without VITE_API_BASE_URL. Give it the same placeholder CI uses for `pnpm build`.
// This only affects the Knip process; it is never part of a real build.
process.env.VITE_API_BASE_URL ??= 'https://api.example.invalid'

const config: KnipConfig = {
  // Most entries are also found by the vite, vitest, playwright, eslint, commitlint and
  // lint-staged plugins; they are listed so the entry points stay explicit.
  entry: [
    'src/main.tsx',
    'e2e/**/*.spec.ts',
    'vite.config.ts',
    'playwright.config.ts',
    'eslint.config.js',
    'commitlint.config.js',
    'lint-staged.config.js',
  ],
  project: ['src/**/*.{ts,tsx}', 'e2e/**/*.ts'],
}

export default config
