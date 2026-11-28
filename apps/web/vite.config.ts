import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite-plus";
import { guideThumbnails } from "./guide-thumbnails-plugin.ts";
import { gitArticleDates } from "#/guides/git-dates.ts";
import { ogFonts } from "./og-fonts-plugin.ts";
import { isAdsensePaused, isPullRequestPreview, parseGoogleTagsEnv } from "#/google-tags/env.ts";
import { prerenderedPages, robotsTxt } from "#/prerender-pages.ts";
import { localStateDir } from "./scripts/local-state-dir.ts";
import { readRakutenConfig } from "#/rakuten/config.ts";
import { tokyoToday } from "#/ui/dates.ts";

export default defineConfig(({ command, mode, isPreview }) => {
  // Only the `PUBLIC_` values reach the browser. They are plain text in `.env.development` and
  // `.env.production` at the root, so they are read without the dotenvx key, also by builds that do
  // not go through `pnpm build`. So is the Rakuten affiliate id, which only the Worker reads.
  const publicEnv = loadEnv(mode, "../..", ["PUBLIC_", "RAKUTEN_AFFILIATE_ID"]);
  // The Rakuten keys are the Worker's secrets, which dotenvx decrypts into the environment
  // (cloudflare.config.ts). A Preview's build is given the keys of an application of its own
  // instead (preview.yml). Without them, no item lookup, and the guides show no items.
  // `vite preview` is given its secrets by whoever runs it.
  if (!readRakutenConfig(process.env) && !isPreview) {
    console.warn(
      "Rakuten API settings are missing or encrypted: item lookup and the guides' items are off.",
    );
  }
  // Only the production build loads Google Analytics and AdSense, and it fails without their IDs.
  // The dev server and the unit tests get none.
  const googleTagIds = command === "build" ? parseGoogleTagsEnv(publicEnv) : undefined;
  // A pull request's Preview loads no Google Analytics, so that its visits, mostly crawlers', stay
  // out of production's figures.
  const measurementId = isPullRequestPreview(process.env) ? undefined : googleTagIds?.measurementId;
  // While AdSense is paused (PUBLIC_ADSENSE_PAUSED), no build loads it or renders an ad unit.
  const adsenseClientId = isAdsensePaused(publicEnv) ? undefined : googleTagIds?.adsenseClientId;
  const guideDates = gitArticleDates();
  return {
    plugins: [
      cloudflare({
        viteEnvironment: { name: "ssr" },
        // The local bindings' data: the event master's D1 among them. The E2E tests keep theirs
        // apart, made afresh each run (playwright.config.ts).
        persistState: { path: localStateDir(process.env) },
      }),
      tanstackStart({
        router: { routeFileIgnorePattern: "\\.test\\.", addExtensions: true },
        // Only the listed pages: `/share` is rendered on each request, for the figures in its query.
        prerender: {
          enabled: true,
          crawlLinks: false,
          autoStaticPathsDiscovery: false,
        },
        pages: prerenderedPages.map(({ path }) => ({
          path,
          prerender: { enabled: true },
        })),
      }),
      viteReact({ compiler: true }),
      ogFonts(),
      guideThumbnails(),
      {
        name: "robots-txt",
        applyToEnvironment: (environment) => environment.name === "client",
        generateBundle() {
          this.emitFile({
            type: "asset",
            fileName: "robots.txt",
            source: robotsTxt,
          });
        },
      },
    ],
    define: {
      // Today in the HTML rendered ahead of time, which the page starts from while it hydrates.
      "import.meta.env.BUILD_DATE": JSON.stringify(tokyoToday(new Date())),
      // The key the Worker keeps the top page under carries it: a page of an earlier build loads
      // scripts the new one no longer has.
      "import.meta.env.BUILD_ID": JSON.stringify(Date.now().toString(36)),
      "import.meta.env.RAKUTEN_AFFILIATE_ID": JSON.stringify(
        publicEnv.RAKUTEN_AFFILIATE_ID?.trim() || null,
      ),
      // The E2E build sends the item lookup to a stand-in for the API (e2e/fake-rakuten-api.ts).
      "import.meta.env.ITEM_LOOKUP_ENDPOINT": JSON.stringify(
        process.env.ITEM_LOOKUP_ENDPOINT || null,
      ),
      // The E2E build sends the guides' item searches nowhere, so that no test calls the API.
      "import.meta.env.GUIDE_ITEMS_ENDPOINT": JSON.stringify(
        process.env.GUIDE_ITEMS_ENDPOINT || null,
      ),
      // Without it, the inquiry form says it cannot take inquiries.
      "import.meta.env.TURNSTILE_SITE_KEY": JSON.stringify(
        publicEnv.PUBLIC_TURNSTILE_SITE_KEY?.trim() || null,
      ),
      // The days each guide was published and changed, from the git log.
      "import.meta.env.GUIDE_DATES": JSON.stringify(guideDates),
      "import.meta.env.GA_MEASUREMENT_ID": JSON.stringify(measurementId),
      "import.meta.env.ADSENSE_CLIENT_ID": JSON.stringify(adsenseClientId),
    },
    build: {
      // Yamada UI and Emotion put the shared chunk just over Vite's 500 kB default; splitting them
      // out only moves the warning to a 600 kB Yamada UI chunk. The pages are served from the device
      // cache after the first visit, so the size is accepted rather than reported on every build.
      chunkSizeWarningLimit: 600,
    },
  };
});
