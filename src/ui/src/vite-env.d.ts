/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Melodee server the app points the loopback relay at on first launch. The
   * user can change it in the app; it is never the address the renderer calls.
   */
  readonly VITE_MELODEE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
