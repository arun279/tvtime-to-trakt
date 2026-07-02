import { defineConfig } from "vitest/config";

// No @preact/preset-vite here: vitest@2 pins vite@5 for its config types, which
// clashes with the project's vite@6 plugin types. The preset only adds HMR and a
// react->preact/compat alias — neither matters under test. Preact JSX still
// transforms because Vite feeds esbuild the tsconfig `jsxImportSource: preact`.
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      include: ["src/**", "functions/**"],
    },
  },
});
