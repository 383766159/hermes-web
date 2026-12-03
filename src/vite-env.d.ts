/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEFAULT_GATEWAY_URL?: string;
  readonly VITE_BASE_PATH?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
