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

/** How much of the download is done, such as "312 of 330 MB"; null while the environment installs. */
export function setupCount(engine: Installing): string | null {
  return engine.step === "files" ? `${wholeMegabytes(engine.done)} of ${megabytes(engine.total)}` : null;
}

/** Setup's step in words, with the count when there is one. */
export function setupStep(engine: Installing): string {
  const count = setupCount(engine);
  return count === null ? "Installing the speech engine…" : `Downloading the voice: ${count}`;
}

/** What the Welcome window says about the voice, without the changing count (a screen reader reads this line out each time it
 * changes); `keys` are the two shortcuts' labels (null until settings load). */
export function welcomeLine(engine: EngineStatus, keys: { read: string; pick: string } | null): string {
  switch (engine.state) {
    case "installing":
      return engine.step === "environment" ? "Installing the speech engine…" : "Downloading the voice…";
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

/** What Settings says the engine is doing, in the panel's words. */
export function engineSummary(engine: EngineStatus): string {
  if (engine.state === "installing") {
    const doing = engine.update ? "updating" : "setting up";
    const count = setupCount(engine);
    return count === null ? `${doing} the speech engine…` : `${doing} the voice, ${count}`;
  }
  if (engine.state === "installFailed") return "setup failed";
  return engine.state;
}
