import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One page per window. Tauri loads them from the dev server (port 1420) or from dist/.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    rollupOptions: {
      input: {
        panel: resolve(import.meta.dirname, "panel.html"),
        reader: resolve(import.meta.dirname, "reader.html"),
        picker: resolve(import.meta.dirname, "picker.html"),
        settings: resolve(import.meta.dirname, "settings.html"),
        welcome: resolve(import.meta.dirname, "welcome.html"),
        report: resolve(import.meta.dirname, "report.html"),
      },
    },
  },
});
