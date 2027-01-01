// The website, voisynk.app: a static site. Spec: docs/superpowers/specs/2026-12-29-website-design.md
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://voisynk.app",
  // "ignore", not "always": with "always", the preview server answered /help or /nope with its own bare error instead of
  // the site's 404 page. Links and canonical addresses still end in a slash; Cloudflare Pages redirects /help to /help/.
  trailingSlash: "ignore",
  build: { format: "directory" },
  integrations: [sitemap()],
  // facts.ts reads the app's version from apps/desktop; let the dev server serve it
  vite: {
    server: { fs: { allow: ["../.."] } },
    // real browser targets for the CSS minifier, so prefixed pairs like -webkit-backdrop-filter survive
    build: { cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4"] },
  },
});
