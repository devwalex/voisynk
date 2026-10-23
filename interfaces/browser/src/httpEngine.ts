import type { Speech, SpeechEngine } from "@voisynk/core";

/**
 * A SpeechEngine backed by the local speech server (adapters/speech/kokoro/server.py) at `base`: either "/api" on
 * the page's own origin (e.g. through a dev proxy), or the engine's absolute address, like
 * "http://127.0.0.1:8787/api" (the engine must allow the page's origin; see its --allow-origin). The server answers
 * with root-relative /api/audio/... URLs, which are made absolute against an absolute `base`.
 * `options.unreachable` is the message when the engine doesn't answer; the default says how to start it by hand.
 */
export function createHttpEngine(base = "/api", options: { unreachable?: string } = {}): SpeechEngine {
  base = base.replace(/\/+$/, "");
  const unreachable =
    options.unreachable ?? `Speech engine not reachable at ${base}. Start it with: cd adapters/speech/kokoro && uv run server.py`;
  const unexpected = (path: string) => new Error(`The speech engine at ${base} gave an unexpected answer to ${path}.`);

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
      const body = await call("/voices");
      if (!Array.isArray(body) || !body.every((voice) => typeof voice === "string")) throw unexpected("/voices");
      return body;
    },
    async synthesize(request): Promise<Speech> {
      const body = (await call("/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      })) as { text?: unknown; audio?: unknown; words?: unknown } | null;
      // Fail here, readably, rather than deep in the Reader: e.g. another program answering on the engine's port.
      if (typeof body?.audio !== "string" || !Array.isArray(body.words) || body.text !== request.text) {
        throw unexpected("/speech");
      }
      const audio = /^https?:\/\//i.test(base) ? new URL(body.audio, base).href : body.audio;
      return { timing: { text: body.text, words: body.words as Speech["timing"]["words"] }, audio };
    },
  };
}
