import viteReact from "@vitejs/plugin-react";
import { playwright } from "vite-plus/test/browser-playwright";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [viteReact({ compiler: true })],
  // Found only after the first test files load, Vite optimizes these mid-run and reloads the
  // tests, which then fail to import.
  optimizeDeps: {
    // Server adapters are replaced through atoms and never called in browser tests.
    exclude: ["cloudflare:workers", "@tanstack/react-start"],
    include: [
      "@formisch/react",
      "@simplewebauthn/browser",
      "@tanstack/markdown/react",
      "@tanstack/markdown/parser",
      "@tanstack/query-core",
      "@tanstack/react-query",
      "jotai",
      "jotai/utils",
      "jotai-family",
      "jotai-tanstack-query",
      "jotai-tanstack-query/react",
      "ky",
      "motion/react",
      "seitu/web/indexed-db",
      "seitu/web/indexed-db-table",
    ],
  },
  test: {
    name: "web-browser",
    include: ["src/**/*.browser.test.tsx"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
