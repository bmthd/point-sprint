import { defineConfig } from "vite-plus";

export default defineConfig({
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "import"],
    jsPlugins: [
      "./packages/lint/src/jotai-plugin.ts",
      "./packages/lint/src/style-plugin.ts",
      "./packages/lint/src/react-plugin.ts",
    ],
    categories: { correctness: "error" },
    rules: { "import/extensions": ["error", "always", { ignorePackages: true }] },
    overrides: [
      {
        files: ["apps/web/src/**"],
        plugins: ["react"],
        rules: {
          "react/rules-of-hooks": "error",
          "react/exhaustive-deps": "error",
          "react/error-boundaries": "error",
          "react/globals": "error",
          "react/immutability": "error",
          "react/incompatible-library": "error",
          "react/preserve-manual-memoization": "error",
          "react/purity": "error",
          "react/refs": "error",
          "react/rule-suppression": "error",
          "react/set-state-in-effect": "error",
          "react/set-state-in-render": "error",
          "react/static-components": "error",
          "react/unsupported-syntax": "error",
          "react/use-memo": "error",
          "jotai/no-callback-only-subscription": "error",
          "yamada/no-conditional-style": "error",
          "yamada/no-raw-selector": "error",
        },
      },
      {
        files: ["apps/web/src/**", "packages/domain/src/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["../**"],
                  message:
                    "親ディレクトリのモジュールは `#/`（package.json の imports）から読み込む。",
                },
              ],
            },
          ],
        },
      },
      {
        files: ["apps/web/src/**"],
        rules: { "react-app/no-effect-hooks": "error" },
        excludeFiles: ["**/*.test.{ts,tsx}", "apps/web/src/test-color-mode.tsx"],
      },
    ],
    env: { builtin: true },
    ignorePatterns: [
      "node_modules/**",
      "coverage/**",
      ".superpowers/**",
      ".claude/**",
      "docs/**",
      "**/routeTree.gen.ts",
      "**/dist/**",
    ],
  },
  fmt: {
    printWidth: 100,
    tabWidth: 2,
    useTabs: false,
    ignorePatterns: [
      "node_modules/**",
      ".next/**",
      "coverage/**",
      "src/**",
      ".superpowers/**",
      ".claude/**",
      "docs/**",
      "**/routeTree.gen.ts",
      "**/dist/**",
      "pnpm-lock.yaml",
      "ui.json",
      "packages/ui/src/index.ts",
      "packages/ui/src/**/registry.json",
      "packages/ui/src/components/**",
      "packages/ui/src/hooks/**",
      "packages/ui/src/providers/**",
    ],
  },
  // The checks run through `vp run`, which replays a check whose inputs have not changed (CI keeps
  // the results between runs). The build is left out: it calls the Rakuten API and reads the git
  // log, neither of which the cache can see.
  run: {
    tasks: {
      lint: { command: "vp lint --deny-warnings" },
      "fmt:check": { command: "vp fmt --check" },
      // tsc's reads are not traced, so its inputs are listed. Packages change only with the lockfile.
      "type:check": {
        command: "pnpm -r exec tsc --noEmit",
        cache: {
          input: [
            "**/*.{ts,tsx,mts,cts,json}",
            "pnpm-lock.yaml",
            "!**/node_modules/**",
            "!**/{dist,.output,.tanstack,.wrangler,coverage}/**",
          ],
        },
      },
      // cspell lists node_modules before ignoring it, and the build writes there while this runs.
      "spell:check": {
        command: "cspell .",
        cache: { input: [{ auto: true }, "!**/node_modules/**"] },
      },
      test: { command: "vp test run" },
    },
  },
  test: {
    projects: ["packages/*", "apps/*", "apps/*/vitest.browser.config.ts"],
  },
});
