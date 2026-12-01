import type { Speech, SpeechEngine } from "@voisynk/core";

/**
 * A SpeechEngine backed by the local speech server (adapters/speech/kokoro/server.py) at `base`: either "/api" on
 * the page's own origin (e.g. through a dev proxy), or the engine's absolute address, like
 * "http://127.0.0.1:8787/api" (the engine must allow the page's origin; see its --allow-origin). The server answers
 * with root-relative /api/audio/... URLs, which are made absolute against an absolute `base`.
 * `options.unreachable` is the message when the engine doesn't answer; the default says how to start it by hand.
 * `options.key` is the engine's key, sent as `Authorization: Bearer <key>` with every call: the desktop app's engine
 * needs it; an engine started by hand doesn't. (Audio URLs are not signed: the engine serves them without it.)
 */
export function createHttpEngine(base = "/api", options: { unreachable?: string; key?: string } = {}): SpeechEngine {
  const { call, unexpected, absolute } = engineCaller(base, options);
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
      return { timing: { text: body.text, words: body.words as Speech["timing"]["words"] }, audio: absolute(body.audio) };
    },
  };
}

/** The speech cache's size, as the engine reports it: `bytes` and `limit` in bytes, `pieces` the number of pieces of speech kept. `lowDisk`: the disk is low, so new speech isn't kept. */
export interface CacheStats {
  bytes: number;
  pieces: number;
  limit: number;
  lowDisk: boolean;
}

/** What "Clear cache" deleted, and what it kept (used in the last hour, for readings in progress), in bytes. */
export interface CacheCleared {
  cleared: number;
  kept: number;
}

/** The engine's speech cache at `base` (as for createHttpEngine, `options.key` included): its size, and "Clear cache". */
export function createHttpCache(base = "/api", options: { unreachable?: string; key?: string } = {}) {
  const { call, unexpected } = engineCaller(base, options);
  const hasNumbers = (body: unknown, keys: string[]) =>
    keys.every((key) => typeof (body as Record<string, unknown> | null)?.[key] === "number");
  return {
    async stats(): Promise<CacheStats> {
      const body = await call("/cache");
      if (!hasNumbers(body, ["bytes", "pieces", "limit"]) || typeof (body as Record<string, unknown> | null)?.lowDisk !== "boolean") {
        throw unexpected("/cache");
      }
      return body as CacheStats;
    },
    async clear(): Promise<CacheCleared> {
      const body = await call("/cache/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!hasNumbers(body, ["cleared", "kept"])) throw unexpected("/cache/clear");
      return body as CacheCleared;
    },
  };
}

/** What every call to the engine at `base` shares: the call itself, its errors, and absolute URLs. */
function engineCaller(base: string, options: { unreachable?: string; key?: string }) {
  base = base.replace(/\/+$/, "");
  const unreachable =
    options.unreachable ?? `Speech engine not reachable at ${base}. Start it with: cd adapters/speech/kokoro && uv run server.py`;
  const unexpected = (path: string) => new Error(`The speech engine at ${base} gave an unexpected answer to ${path}.`);
  const absolute = (url: string) => (/^https?:\/\//i.test(base) ? new URL(url, base).href : url);

  /** The parsed JSON body; rejects with the server's error, or `unreachable` when there is no JSON answer. */
  async function call(path: string, init?: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      const headers = new Headers(init?.headers);
      if (options.key) headers.set("Authorization", `Bearer ${options.key}`);
      response = await fetch(`${base}${path}`, options.key ? { ...init, headers } : init);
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

  return { call, unexpected, absolute };
}
