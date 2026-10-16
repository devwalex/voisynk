import type { Speech, SpeechEngine } from "@voisynk/core";

/**
 * A SpeechEngine backed by the local speech server (adapters/speech/kokoro/server.py) at `base`.
 * Moves to interfaces/ with the desktop app.
 */
export function createHttpEngine(base = "/api"): SpeechEngine {
  const unreachable = `Speech engine not reachable at ${base}. Start it with: cd adapters/speech/kokoro && uv run server.py`;

  /** The parsed JSON body; rejects with the server's error, or `unreachable` when there is no JSON answer. */
  async function call(path: string, init?: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, init);
    } catch {
      throw new Error(unreachable);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      // Not JSON, e.g. the dev proxy's error page when the engine is down.
      throw new Error(unreachable);
    }
    if (!response.ok) {
      const message = (body as { error?: unknown } | null)?.error;
      throw new Error(typeof message === "string" ? message : `HTTP ${response.status}`);
    }
    return body;
  }

  return {
    async voices() {
      return (await call("/voices")) as string[];
    },
    async synthesize(request): Promise<Speech> {
      const body = (await call("/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      })) as { text: string; audio: string; words: Speech["timing"]["words"] };
      return { timing: { text: body.text, words: body.words }, audio: body.audio };
    },
  };
}
