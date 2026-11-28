/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base do backend, por exemplo http://127.0.0.1:3000. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
