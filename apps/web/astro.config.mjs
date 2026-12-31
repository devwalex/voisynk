// The website, voisynk.app: a static site. Spec: docs/superpowers/specs/2026-12-29-website-design.md
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://voisynk.app",
  trailingSlash: "always",
  build: { format: "directory" },
  integrations: [sitemap()],
  // facts.ts reads the app's version from apps/desktop; let the dev server serve it
  vite: { server: { fs: { allow: ["../.."] } } },
});
