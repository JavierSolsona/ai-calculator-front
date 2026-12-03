/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the ai-calculator-back API, without trailing slash. Required for production builds. */
  readonly VITE_API_BASE_URL?: string
}
