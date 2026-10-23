import { defineConfig } from "vite";

// The page talks to the local speech engine (adapters/speech/kokoro/server.py) through /api.
export default defineConfig({
  server: {
    proxy: {
      // changeOrigin: the engine only answers requests addressed to 127.0.0.1 or localhost (its own host).
      "/api": { target: process.env.VOISYNK_ENGINE_URL || "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
});
