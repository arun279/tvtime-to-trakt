/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Circular dependencies are disallowed.",
      from: {},
      to: { circular: true },
    },
    {
      name: "core-stays-pure",
      severity: "error",
      comment:
        "src/core is runtime-agnostic: no web, cli, or functions imports, no Preact, no Node built-ins. It may use global fetch and zod only.",
      from: { path: "^src/core/" },
      to: {
        path: [
          "^src/web/",
          "^src/cli/",
          "^functions/",
          "^preact",
          "^node:",
          "^(fs|path|os|crypto|util|stream|buffer|process|child_process|http|https|net|url)$",
        ],
      },
    },
    {
      name: "web-imports-core-only",
      severity: "error",
      comment: "src/web (browser SPA) may import src/core, but never src/cli or functions.",
      from: { path: "^src/web/" },
      to: { path: ["^src/cli/", "^functions/"] },
    },
    {
      name: "cli-imports-core-only",
      severity: "error",
      comment: "src/cli (Node entry) may import src/core, but never src/web or functions.",
      from: { path: "^src/cli/" },
      to: { path: ["^src/web/", "^functions/"] },
    },
    {
      name: "functions-import-core-only",
      severity: "error",
      comment:
        "functions (Cloudflare Pages Functions) may import src/core, but never src/web or src/cli.",
      from: { path: "^functions/" },
      to: { path: ["^src/web/", "^src/cli/"] },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(dist|\\.wrangler|coverage)/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "browser", "default"],
      extensions: [".ts", ".tsx", ".mjs", ".cjs", ".js", ".jsx"],
    },
  },
};
