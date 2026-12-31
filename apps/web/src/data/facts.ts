// Every fact the website shows, in one place (spec §3). The version comes from the app itself,
// so a release changes nothing here; change the rest when the app changes.
import tauri from "../../../desktop/src-tauri/tauri.conf.json";

const releases = "https://github.com/devwalex/voisynk/releases/latest/download";

export const facts = {
  version: tauri.version as string,
  site: "https://voisynk.app",
  repo: "https://github.com/devwalex/voisynk",
  issues: "https://github.com/devwalex/voisynk/issues",
  download: `${releases}/Voisynk.dmg`,
  uninstallCommand: `curl -fsSL ${releases}/uninstall.sh | bash`,
  downloadSize: "about 32 MB",
  voiceSize: "about 600 MB",
  // the same download as a number, for the drawings that count it (Steps.astro's part-filled bar); keep it in step with voiceSize
  voiceMB: 600,
  // The speech model alone, as Settings → Voice shows it (apps/desktop/src/settings/models.ts); voiceSize is the whole first download, the model plus what it runs on.
  modelSize: "330 MB",
  freeSpace: "about 1.5 GB",
  macos: "macOS 15.2 or later",
  chip: "Apple Silicon (M1 or later)",
  voices: ["Heart", "Bella", "Nicole", "Michael", "Emma", "George"],
  speeds: ["0.75×", "1×", "1.25×", "1.5×", "2×"],
  // the default shortcuts, as accelerators, the same as the app's DEFAULT_SHORTCUTS (apps/desktop/src/settings/accelerator.ts);
  // src/lib/shortcut.ts writes them out as the pages show them
  shortcuts: { read: "Alt+Space", pick: "Alt+Shift+Space" },
  film: { id: "CEkwEDZzNCo", watch: "https://youtu.be/CEkwEDZzNCo" },
} as const;
