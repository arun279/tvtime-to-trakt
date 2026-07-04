/**
 * Node CLI over the shared core — a thin shell, no re-implementation.
 *
 * Mirrors the reference Python tool (`tvtime_export/cli.py`): `whoami` decodes a
 * token, `export` runs the full account export to a TV-Time-faithful layout on
 * disk, and `trakt-import` projects that export into Trakt and (unless dry-run)
 * pushes it via the OAuth device flow. All network + transform logic lives in
 * `src/core`; this file only parses args, does file I/O, and prints.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import {
  buildHistory,
  buildWatchlist,
  type CompletenessReport,
  collisions,
  countEpisodes,
  decodeJwt,
  EXPORT_PLAN,
  type ExportProgress,
  followedShowsSchema,
  forLaterSchema,
  runExport,
  signIn,
  TraktClient,
  TraktError,
  TVTIME_API_BASE,
  TVTIME_AUTH_BASE,
  TvTimeClient,
  type TvTimeShow,
  type WatchedEpisode,
} from "../core";

const INSTRUCTIONS = `\
TV Time export — how to get the one thing this tool needs
=========================================================
The ONLY input required is your account *access token* (a JWT). It is not your
password, and it only grants read access to your own account's data.

Get it from the web app (about 30 seconds):
  1. Open https://app.tvtime.com in Chrome or Firefox and log in.
     - Use the *email* option. (The "Sign in with Google" button on the web app
       is broken by the site's own content-security-policy, but email works.)
  2. Open DevTools:  F12  ->  "Application" tab (Chrome)  /  "Storage" (Firefox).
  3. Left sidebar: Local Storage  ->  https://app.tvtime.com
  4. Copy the value of the key:   flutter.jwtToken
     (a long string that starts with "eyJ...")

Or from the mobile app: the same value lives in the app's local storage
(key \`flutter.jwtToken\`), reachable via device backup / storage inspection.

Then run:
  pnpm cli export --token 'eyJ....(paste)....'
  # or:  TVTIME_TOKEN='eyJ...'  pnpm cli export
  # or, if your account uses email/password (not social login):
  #      pnpm cli export --email 'you@example.com' --password '...'

Notes
  * The token is valid ~60 days from issue. \`whoami\` shows its expiry.
  * TV Time shuts down 2026-07-15 and deletes all data — export before then.
  * You can also request the official, complete GDPR package at
    https://gdpr.tvtime.com/gdpr/self-service (email + password).
`;

type ResourceStatus = { ok: boolean; error?: string };

function resolveToken(
  token: string | undefined,
  tokenFile: string | undefined,
): string | undefined {
  if (token) return token;
  if (tokenFile) return readFileSync(expandHome(tokenFile), "utf8").trim();
  return process.env["TVTIME_TOKEN"];
}

interface Credentials {
  email: string | undefined;
  password: string | undefined;
}

/**
 * The token for an export: a pasted/env token if present, else the real
 * email+password sign-in (same two-step flow the web wizard uses) against the
 * direct upstreams. `undefined` when neither is supplied.
 */
async function resolveExportToken(
  token: string | undefined,
  tokenFile: string | undefined,
  credentials: Credentials,
): Promise<string | undefined> {
  const existing = resolveToken(token, tokenFile);
  if (existing) return existing;
  if (!(credentials.email && credentials.password)) return undefined;
  const result = await signIn({
    email: credentials.email,
    password: credentials.password,
    tvBaseUrl: TVTIME_API_BASE,
    authBaseUrl: TVTIME_AUTH_BASE,
  });
  return result.token;
}

function expandHome(path: string): string {
  return path.startsWith("~/") ? join(process.env["HOME"] ?? "", path.slice(2)) : path;
}

function toJson(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeJson(path: string, data: unknown): void {
  writeFileSync(path, toJson(data));
}

/** Quote a CSV cell the way Python's `csv.writer` (QUOTE_MINIMAL, CRLF) does. */
function csvField(value: unknown): string {
  const cell =
    value == null ? "" : typeof value === "boolean" ? (value ? "True" : "False") : String(value);
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

function writeCsv(path: string, rows: readonly unknown[][]): void {
  writeFileSync(path, `${rows.map((row) => row.map(csvField).join(",")).join("\r\n")}\r\n`);
}

// --- whoami -----------------------------------------------------------------

function cmdWhoami(token: string | undefined): number {
  if (!token) {
    console.log(INSTRUCTIONS);
    return 2;
  }
  const claims = decodeJwt(token);
  const extra = claims as Record<string, unknown>;
  const exp = extra["exp"];
  console.log(`user id : ${claims.id ?? ""}`);
  console.log(`username: ${claims.username ?? ""}`);
  console.log(`tenant  : ${String(extra["tenant"] ?? "")}`);
  if (typeof exp === "number") {
    const iso = new Date(exp * 1000).toISOString();
    console.log(`expires : ${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`);
  }
  return 0;
}

// --- export -----------------------------------------------------------------

async function cmdExport(token: string | undefined, out: string | undefined): Promise<number> {
  if (!token) {
    console.log(INSTRUCTIONS);
    return 2;
  }
  const client = new TvTimeClient({ baseUrl: TVTIME_API_BASE, token });
  const outDir = out ?? join("exports", client.username);
  const rawDir = join(outDir, "raw");
  const csvDir = join(outDir, "csv");
  mkdirSync(rawDir, { recursive: true });
  mkdirSync(csvDir, { recursive: true });

  console.log(`Exporting TV Time account: ${client.username} (id ${client.userId})`);
  const statuses = new Map<string, ResourceStatus>();
  const result = await runExport(client, { onProgress: (event) => logProgress(event, statuses) });

  const resources: Record<string, unknown> = {};
  for (const { name } of EXPORT_PLAN) {
    const status = statuses.get(name);
    if (status?.ok && name in result.resources) {
      const data = result.resources[name];
      const json = toJson(data);
      writeFileSync(join(rawDir, `${name}.json`), json);
      resources[name] = {
        ok: true,
        count: Array.isArray(data) ? data.length : 1,
        bytes: Buffer.byteLength(json),
      };
    } else {
      resources[name] = { ok: false, error: status?.error ?? "unknown error" };
    }
  }

  writeJson(join(outDir, "watch_history.json"), result.watchHistory);
  writeJson(join(outDir, "manifest.json"), {
    user_id: client.userId,
    username: client.username,
    base_url: client.baseUrl,
    resources,
    completeness: result.completeness,
  });

  writeWatchHistoryCsv(csvDir, result.watchHistory);
  writeFollowedShowsCsv(
    csvDir,
    followedShowsSchema.parse(result.resources["followed_shows"] ?? []),
  );

  reportCompleteness(result.completeness);
  console.log(`Done. Wrote ${outDir}`);
  return 0;
}

function logProgress(event: ExportProgress, statuses: Map<string, ResourceStatus>): void {
  if (event.phase === "resource") {
    statuses.set(event.name, { ok: event.ok, error: event.error });
    console.log(
      event.ok ? `  ok ${event.name}` : `  ! ${event.name} FAILED: ${event.error ?? "unknown"}`,
    );
  } else if (event.done % 50 === 0 || event.done === event.total) {
    console.log(
      `    history: ${event.done}/${event.total} shows  (${event.episodes} episodes so far)`,
    );
  }
}

function reportCompleteness(report: CompletenessReport): void {
  const expected = report.expected_by_followed_shows;
  if (report.ok) {
    console.log(
      `  ✓ completeness OK: ${report.captured_episodes} episodes (expected ~${expected})`,
    );
  } else {
    console.log(
      `  ⚠ COMPLETENESS WARNING: captured ${report.captured_episodes} vs expected ~${expected} ` +
        `(shortfall ${report.shortfall}, ${report.failed_shows.length} shows failed) — data may be missing`,
    );
  }
}

function writeWatchHistoryCsv(csvDir: string, history: readonly WatchedEpisode[]): void {
  if (history.length === 0) return;
  const rows: unknown[][] = [
    [
      "show",
      "show_id",
      "season",
      "episode",
      "episode_name",
      "watched_date",
      "reconstructed",
      "episode_id",
    ],
    ...history.map((e) => [
      e.show,
      e.show_id,
      e.season,
      e.number,
      e.name,
      e.watched_date,
      e.reconstructed,
      e.episode_id,
    ]),
  ];
  writeCsv(join(csvDir, "watch_history.csv"), rows);
  console.log(`  ok csv/watch_history.csv  (${history.length} rows)`);
}

function writeFollowedShowsCsv(csvDir: string, shows: readonly TvTimeShow[]): void {
  if (shows.length === 0) return;
  const rows: unknown[][] = [
    [
      "show",
      "show_id",
      "status",
      "seen_episodes",
      "aired_episodes",
      "up_to_date",
      "favorite",
      "archived",
      "last_seen_date",
    ],
    ...shows.map((s) => [
      s.name,
      s.id,
      s.status,
      s.seen_episodes,
      s.aired_episodes,
      s.up_to_date,
      s.favorite,
      s.archived,
      s.last_seen?.seen_date ?? "",
    ]),
  ];
  writeCsv(join(csvDir, "followed_shows.csv"), rows);
  console.log(`  ok csv/followed_shows.csv (${shows.length} rows)`);
}

// --- trakt-import -----------------------------------------------------------

interface TraktImportOptions {
  from: string | undefined;
  dryRun: boolean;
  clientId: string | undefined;
  clientSecret: string | undefined;
}

async function cmdTraktImport(options: TraktImportOptions): Promise<number> {
  const exportDir = findExportDir(options.from);
  if (!exportDir || !existsSync(join(exportDir, "watch_history.json"))) {
    console.log("No export found. Run `export` first, or pass --from <export dir>.");
    return 2;
  }

  const history = readJson(join(exportDir, "watch_history.json")) as WatchedEpisode[];
  const shows = buildHistory(history);
  const forLaterPath = join(exportDir, "raw", "for_later.json");
  const watchlist = buildWatchlist(
    existsSync(forLaterPath) ? forLaterSchema.parse(readJson(forLaterPath)) : [],
  );

  const traktDir = join(exportDir, "trakt");
  mkdirSync(traktDir, { recursive: true });
  writeJson(join(traktDir, "history.json"), { shows });
  writeJson(join(traktDir, "watchlist.json"), { shows: watchlist });
  console.log(
    `Trakt payload: ${shows.length} shows, ${countEpisodes(shows)} episodes, ` +
      `${watchlist.length} watchlist items → ${traktDir}/`,
  );

  const merged = collisions(history);
  if (merged.length > 0) {
    writeJson(join(traktDir, "collisions.json"), merged);
    console.log(
      `  note: ${merged.length} two-part/duplicate-numbered episodes share a Trakt season+number ` +
        `slot (kept in full in watch_history.json) → trakt/collisions.json`,
    );
  }

  const clientId = options.clientId ?? process.env["TRAKT_CLIENT_ID"];
  const clientSecret = options.clientSecret ?? process.env["TRAKT_CLIENT_SECRET"];
  if (options.dryRun || !(clientId && clientSecret)) {
    console.log("\nDry run — payload written, nothing pushed. To import into Trakt:");
    console.log(
      "  1) Create a free app: https://trakt.tv/oauth/applications (Redirect URI: urn:ietf:wg:oauth:2.0:oob)",
    );
    console.log("  2) pnpm cli trakt-import --trakt-client-id <id> --trakt-client-secret <secret>");
    return 0;
  }

  const client = new TraktClient({ clientId, clientSecret });
  try {
    await client.authorizeDevice((auth) => {
      console.log(`\n  → Go to ${auth.verificationUrl} and enter code:  ${auth.userCode}`);
      console.log("    (waiting for you to authorize...)");
    });
    console.log("  ✓ authorized");
    console.log("Importing watch history into Trakt (writes are paced to Trakt's limit)...");
    const result = await client.syncHistory(shows, (b) =>
      console.log(`    batch ${b.index}/${b.total}: +${b.added} episodes`),
    );
    if (watchlist.length > 0) await client.syncWatchlist(watchlist);

    const notFound = result.not_found_shows;
    console.log(
      `\n✓ Imported ${result.added_episodes} episodes; ${watchlist.length} watchlist items; ` +
        `${notFound.length} shows unmatched.`,
    );
    if (notFound.length > 0) {
      writeJson(join(traktDir, "not_found.json"), notFound);
      console.log(`  Unmatched shows → ${traktDir}/not_found.json (review / add manually).`);
    }
    return 0;
  } catch (err) {
    if (err instanceof TraktError) {
      console.log(`Trakt import failed: ${err.message}`);
      return 1;
    }
    throw err;
  }
}

/** The explicit dir, else the sole `exports/*` holding a `watch_history.json`. */
function findExportDir(explicit: string | undefined): string | undefined {
  if (explicit) return explicit;
  const base = "exports";
  if (!existsSync(base)) return undefined;
  const found = readdirSync(base)
    .sort()
    .map((entry) => join(base, entry))
    .filter((dir) => existsSync(join(dir, "watch_history.json")));
  return found.length === 1 ? found[0] : undefined;
}

// --- entry ------------------------------------------------------------------

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      token: { type: "string", short: "t" },
      "token-file": { type: "string" },
      email: { type: "string" },
      password: { type: "string" },
      out: { type: "string" },
      from: { type: "string" },
      "dry-run": { type: "boolean" },
      "trakt-client-id": { type: "string" },
      "trakt-client-secret": { type: "string" },
    },
  });

  switch (positionals[0]) {
    case undefined:
    case "instructions":
      console.log(INSTRUCTIONS);
      return 0;
    case "whoami":
      return cmdWhoami(resolveToken(values.token, values["token-file"]));
    case "export":
      return cmdExport(
        await resolveExportToken(values.token, values["token-file"], {
          email: values.email,
          password: values.password,
        }),
        values.out,
      );
    case "trakt-import":
      return cmdTraktImport({
        from: values.from,
        dryRun: values["dry-run"] ?? false,
        clientId: values["trakt-client-id"],
        clientSecret: values["trakt-client-secret"],
      });
    default:
      console.error(`Unknown command: ${positionals[0]}`);
      return 1;
  }
}

try {
  process.exitCode = await main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
