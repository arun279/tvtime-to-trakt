# tvtime-to-trakt

A free, zero-storage web page and Node CLI that migrates a TV Time account to Trakt before TV Time shuts down on 2026-07-15.

**Live:** <https://tvtime-to-trakt.arunkris.workers.dev>

## Stack

- Preact + Vite + TypeScript for the wizard SPA.
- A shared, runtime-agnostic core (`src/core`) that runs in the browser, Node 22, and Cloudflare Workers.
- A single Cloudflare Worker (`worker/index.ts`) serves the built SPA (static assets) and handles three route groups — the TV Time `/tv/*` and `/auth/*` proxies and the Trakt `/trakt/token` exchange.
- A Node CLI (`src/cli`) run through tsx.

## Scripts

- `pnpm dev` — start the Vite dev server.
- `pnpm build` — build the static site into `dist`.
- `pnpm cli` — run the migration CLI.
- `pnpm check` — run the full lint, type, test, and audit pipeline.
- `pnpm e2e` — run the Playwright end-to-end suite (first run: `pnpm exec playwright install chromium`).
- `pnpm deploy` — build, then `wrangler deploy` (Workers static-assets).

## How it works for everyone

This is standard "Sign in with Trakt": the deployer registers **one** Trakt app (its `client_id`/`secret` identify the app, not any account). Every visitor is sent to Trakt's own OAuth page, signs into **their own** Trakt account, and their TV Time history imports into **their own** Trakt. No visitor needs anything but the URL, their TV Time login, and their Trakt account.

## Configuration

Create one free Trakt app at <https://trakt.tv/oauth/applications>. In its settings, register the deployment origin as a Redirect URI (e.g. `https://tvtime-to-trakt.arunkris.workers.dev`, plus `http://localhost:5173` for local dev) — the wizard sends the current origin as the `redirect_uri`.

**Public — `VITE_TRAKT_CLIENT_ID`** (browser, build-time). The OAuth `client_id`; not a secret. Vite bakes `VITE_*` vars into the SPA bundle; the wizard uses it to build the `trakt.tv/oauth/authorize` redirect. If unset, the wizard still exports and downloads, but the "Connect Trakt & import" step is disabled with an on-screen explanation.

- Local: copy `.env.example` to `.env` and fill it in.
- Deploy: rebuild with the var set (e.g. `VITE_TRAKT_CLIENT_ID=… pnpm build`) before `wrangler deploy`.

**Secret — `TRAKT_CLIENT_ID` + `TRAKT_CLIENT_SECRET`** (the Worker's `/trakt/token` route). Trakt has no PKCE, so the `code`→`token` exchange must carry the `client_secret`; it lives only in the Worker's environment and never ships to the browser.

- Local: put both in `.dev.vars` (see `.dev.vars.example`); `wrangler dev` loads them.
- Deploy: `wrangler secret put TRAKT_CLIENT_SECRET` and `wrangler secret put TRAKT_CLIENT_ID` (or set them as variables in the Cloudflare dashboard).

## Deploy

This ships as a Worker with static assets (`wrangler.toml` → `main` + `[assets]`). `pnpm deploy` runs `vite build && wrangler deploy`, so make sure `VITE_TRAKT_CLIENT_ID` is set (in `.env` or inline) — the build bakes it into the SPA:

```
CLOUDFLARE_ACCOUNT_ID=<account id> pnpm deploy
```

No user data is ever persisted server-side. Across the single Trakt OAuth redirect the finished export lives in the tab's own `sessionStorage` (the user's own device), and is cleared the moment the import begins.

## License

MIT — see [LICENSE](LICENSE).
