/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the ai-calculator-back API, without trailing slash. */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
