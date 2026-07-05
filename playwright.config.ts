import { defineConfig, devices } from "@playwright/test";

const PREVIEW_URL = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  webServer: {
    // Build with a throwaway Trakt client id so the OAuth "Connect Trakt" path
    // renders and the authorize-URL spec can assert against it.
    command: "pnpm exec vite build && pnpm exec vite preview --port 4173 --strictPort",
    url: PREVIEW_URL,
    reuseExistingServer: true,
    timeout: 120_000,
    env: { VITE_TRAKT_CLIENT_ID: "e2e-test-client-id" },
  },
  use: {
    baseURL: PREVIEW_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
