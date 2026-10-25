import { defineConfig } from "vite";

// The page talks to the local speech engine (adapters/speech/kokoro/server.py) through /api.
export default defineConfig({
  server: {
    proxy: {
      "/api": {
        target: process.env.VOISYNK_ENGINE_URL || "http://127.0.0.1:8787",
        // changeOrigin: the engine only answers requests addressed to 127.0.0.1 or localhost (its own host).
        changeOrigin: true,
        // Browsers send Origin on every POST, even to their own origin; through the proxy the engine sees a plain client.
        configure: (proxy) => proxy.on("proxyReq", (req) => req.removeHeader("origin")),
      },
    },
  },
});
