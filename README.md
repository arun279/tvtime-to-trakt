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
