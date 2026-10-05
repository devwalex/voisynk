import { defineConfig } from "vite";

// Generated wav/json files live in ../out and are served from the site root,
// e.g. /hello.json and /hello.wav.
export default defineConfig({
  publicDir: "../out",
});
