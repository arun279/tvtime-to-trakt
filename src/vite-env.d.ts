/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public Trakt app id for the OAuth redirect. Empty/unset disables the Trakt step. */
  readonly VITE_TRAKT_CLIENT_ID?: string;
}
