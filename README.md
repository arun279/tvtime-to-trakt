# tvtime-to-trakt

A free, zero-storage web page and Node CLI that migrates a TV Time account to Trakt before TV Time shuts down on 2026-07-15.

## Stack

- Preact + Vite + TypeScript for the wizard SPA.
- A shared, runtime-agnostic core (`src/core`) that runs in the browser, Node 22, and Cloudflare Workers.
- Two Cloudflare Pages Functions proxy the TV Time API and the Trakt token exchange.
- A Node CLI (`src/cli`) run through tsx.

## Scripts

- `pnpm dev` — start the Vite dev server.
- `pnpm build` — build the static site into `dist`.
- `pnpm cli` — run the migration CLI.
- `pnpm check` — run the full lint, type, test, and audit pipeline.

## Configuration

Trakt OAuth needs two kinds of credentials for one app. Create a free app at <https://trakt.tv/oauth/applications> and, in its settings, register your deployment origin (e.g. `https://tvt2trakt.pages.dev`, and `http://localhost:5173` for local dev) as a Redirect URI — the wizard sends the current origin as the `redirect_uri`.

**Public — `VITE_TRAKT_CLIENT_ID`** (browser, build-time). This is the OAuth `client_id`; it is not a secret. Vite bakes any `VITE_*` var into the SPA bundle. The web wizard uses it to build the `trakt.tv/oauth/authorize` redirect. If it is unset, the wizard still exports and downloads, but the "Connect Trakt & import" step is disabled with an on-screen explanation.

- Local: copy `.env.example` to `.env` and fill it in.
- Deploy: set it in the Cloudflare Pages project's build environment variables.

**Secret — `TRAKT_CLIENT_ID` + `TRAKT_CLIENT_SECRET`** (server, the `/trakt/token` Function). Trakt has no PKCE, so the `code`→`token` exchange must carry the `client_secret`; it lives only in the Function's environment and never ships to the browser.

- Local: put both in `.dev.vars` (see `.dev.vars.example`); `wrangler pages dev` loads them.
- Deploy: `wrangler pages secret put TRAKT_CLIENT_SECRET` (and set `TRAKT_CLIENT_ID` as a Pages env var), or add them as encrypted variables in the Pages dashboard.

No user data is ever persisted server-side. Across the single Trakt OAuth redirect the finished export lives in the tab's own `sessionStorage` (the user's own device), and is cleared the moment the import begins.
