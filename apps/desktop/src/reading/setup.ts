import type { EngineStatus } from "../tauri";

type Installing = Extract<EngineStatus, { state: "installing" }>;

/** Bytes in whole megabytes, counted as Finder counts them (1 MB is 1,000,000 bytes). */
function wholeMegabytes(bytes: number): number {
  return Math.round(bytes / 1_000_000);
}

/** Bytes as whole megabytes, such as "330 MB". */
export function megabytes(bytes: number): string {
  return `${wholeMegabytes(bytes)} MB`;
}

/** How far the download is, in whole percent; null while the environment installs (uv reports no count). */
export function setupPercent(engine: Installing): number | null {
  return engine.step === "files" && engine.total > 0 ? Math.floor((engine.done * 100) / engine.total) : null;
}

/** Setup's step in words. */
export function setupStep(engine: Installing): string {
  if (engine.step === "environment") return "Installing the speech engine…";
  return `Downloading the voice: ${wholeMegabytes(engine.done)} of ${megabytes(engine.total)}`;
}

/** What the Welcome window says about the voice; `keys` are the two shortcuts' labels (null until settings load). */
export function welcomeLine(engine: EngineStatus, keys: { read: string; pick: string } | null): string {
  switch (engine.state) {
    case "installing":
      return setupStep(engine);
    case "starting":
      // The first start after setup is slow: macOS checks the newly installed libraries as they load.
      return "Starting the voice. The first time takes about a minute…";
    case "ready":
      return keys ? `Ready: select text anywhere and press ${keys.read}, or press ${keys.pick} to pick text from the screen.` : "Ready.";
    case "stopped":
      return "The speech engine is stopped.";
    case "installFailed":
    case "failed":
      return engine.error;
  }
}

/** What Settings says the engine is doing. */
export function engineSummary(engine: EngineStatus): string {
  if (engine.state === "installing") return setupStep(engine);
  if (engine.state === "installFailed") return "setup failed";
  return engine.state;
}
