/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set by the release workflow; absent in local builds and forks, which never report crashes. */
  readonly VITE_SENTRY_DSN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
