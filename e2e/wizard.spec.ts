import { Buffer } from "node:buffer";
import { expect, test } from "@playwright/test";

/**
 * End-to-end coverage of the wizard's fully client-side paths, run against the
 * built SPA served by `vite preview`. The live sign-in/export/import paths call
 * the Worker's `/tv`, `/auth`, and `/trakt/token` routes (absent under a static
 * preview) and real TV Time / Trakt accounts, so they are intentionally out of
 * scope here — File mode exercises the same export/ready/authorize surface with
 * no network at all. The Trakt client id is injected at build time by the
 * Playwright web server (see playwright.config.ts).
 */

const CONNECT_TITLE = /move your tv time history to trakt/i;
const OPEN_FILE_MODE = /already have a backup file/i;
const FILE_INPUT = /backup file/i;

const validBackup = {
  watchHistory: [
    {
      show_id: 1,
      show: "Test Show",
      season: 1,
      number: 1,
      episode_id: 11,
      name: "Pilot",
      watched_date: "2020-01-01 12:00:00",
      reconstructed: false,
    },
    {
      show_id: 1,
      show: "Test Show",
      season: 1,
      number: 2,
      episode_id: 12,
      name: "Second",
      watched_date: "2020-01-02 12:00:00",
      reconstructed: false,
    },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("renders the first step and the shutdown banner", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(CONNECT_TITLE);
  await expect(page.getByText(/tv time shuts down/i)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /connect & export my tv time data/i }),
  ).toBeVisible();
});

test("shows accessible inline validation when the connect form is empty", async ({ page }) => {
  await page.getByRole("button", { name: /connect & export my tv time data/i }).click();
  await expect(page.getByRole("alert").filter({ hasText: /enter the email/i })).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: /enter your tv time password/i }),
  ).toBeVisible();
  // Validation must not advance the wizard.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(CONNECT_TITLE);
});

test("File mode imports a backup and reaches the export-complete screen", async ({ page }) => {
  await page.getByText(OPEN_FILE_MODE).click();
  await page.getByLabel(FILE_INPUT).setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(validBackup)),
  });

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/export complete/i);
  await expect(page.getByText(/2 watched episodes captured/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /connect trakt & import/i })).toBeVisible();
});

test("File mode rejects a malformed backup with an inline error and no crash", async ({ page }) => {
  await page.getByText(OPEN_FILE_MODE).click();
  await page.getByLabel(FILE_INPUT).setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{ not valid json"),
  });

  await expect(
    page.getByRole("alert").filter({ hasText: /doesn't look like a tv time backup/i }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(CONNECT_TITLE);
});

test("builds a correct Trakt OAuth authorize URL from the ready screen", async ({ page }) => {
  let authorizeUrl: string | null = null;
  await page.route("**/trakt.tv/oauth/authorize**", (route) => {
    authorizeUrl = route.request().url();
    return route.abort();
  });

  // Capture the page origin before the redirect aborts it (aborting a top-level
  // navigation leaves page.url() with a null origin).
  const expectedRedirect = new URL(page.url()).origin;

  await page.getByText(OPEN_FILE_MODE).click();
  await page.getByLabel(FILE_INPUT).setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(validBackup)),
  });
  await page.getByRole("button", { name: /connect trakt & import/i }).click();

  await expect.poll(() => authorizeUrl).not.toBeNull();
  const url = new URL(String(authorizeUrl));
  expect(`${url.origin}${url.pathname}`).toBe("https://trakt.tv/oauth/authorize");
  expect(url.searchParams.get("response_type")).toBe("code");
  expect(url.searchParams.get("client_id")).toBe("e2e-test-client-id");
  expect(url.searchParams.get("redirect_uri")).toBe(expectedRedirect);
  expect(url.searchParams.get("state")).toBeTruthy();
});

test("toggles the color theme", async ({ page }) => {
  await page.getByRole("button", { name: /theme/i }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
