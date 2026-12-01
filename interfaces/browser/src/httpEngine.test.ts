import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpCache, createHttpEngine } from "./httpEngine";

/** Answer every fetch with `body` (as JSON) and `status`, recording the URLs asked for. */
function answer(body: unknown, status = 200, inits: (RequestInit | undefined)[] = []): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    asked.push(url);
    inits.push(init);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  return asked;
}

const SPEECH = { text: "Hi.", voice: "af_heart", sampleRate: 24000, audio: "/api/audio/abc.wav", words: [] };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createHttpEngine", () => {
  it("keeps root-relative audio URLs on the page's own origin", async () => {
    const asked = answer(SPEECH);
    const speech = await createHttpEngine("/api").synthesize({ text: "Hi.", voice: "af_heart" });
    expect(asked).toEqual(["/api/speech"]);
    expect(speech.audio).toBe("/api/audio/abc.wav");
  });

  it("calls an absolute base and makes the audio URL absolute against it", async () => {
    const asked = answer(SPEECH);
    const speech = await createHttpEngine("http://127.0.0.1:9000/api").synthesize({ text: "Hi.", voice: "af_heart" });
    expect(asked).toEqual(["http://127.0.0.1:9000/api/speech"]);
    expect(speech.audio).toBe("http://127.0.0.1:9000/api/audio/abc.wav");
  });

  it("ignores a trailing slash on the base", async () => {
    const asked = answer(SPEECH);
    const engine = createHttpEngine("http://127.0.0.1:9000/api/");
    const speech = await engine.synthesize({ text: "Hi.", voice: "af_heart" });
    expect(asked).toEqual(["http://127.0.0.1:9000/api/speech"]);
    expect(speech.audio).toBe("http://127.0.0.1:9000/api/audio/abc.wav");
    const voicesAsked = answer(["af_heart"]);
    await createHttpEngine("/api/").voices();
    expect(voicesAsked).toEqual(["/api/voices"]);
  });

  it("sends the request as JSON by POST", async () => {
    const inits: (RequestInit | undefined)[] = [];
    answer(SPEECH, 200, inits);
    const request = { text: "Hi.", voice: "af_heart" };
    await createHttpEngine("/api").synthesize(request);
    expect(inits[0]?.method).toBe("POST");
    expect(inits[0]?.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(inits[0]?.body as string)).toEqual(request);
  });

  it("says the engine isn't reachable when the answer isn't JSON", async () => {
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
    await expect(createHttpEngine("/api").voices()).rejects.toThrow("not reachable");
  });

  it("lists voices", async () => {
    answer(["af_heart", "bf_emma"]);
    await expect(createHttpEngine("/api").voices()).resolves.toEqual(["af_heart", "bf_emma"]);
  });

  it("passes the engine's error message on", async () => {
    answer({ error: "Unknown voice 'zz'." }, 400);
    await expect(createHttpEngine("/api").synthesize({ text: "Hi.", voice: "zz" })).rejects.toThrow("Unknown voice 'zz'.");
  });

  it("says the engine isn't reachable when the request fails", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(createHttpEngine("http://127.0.0.1:9000/api").voices()).rejects.toThrow(
      "Speech engine not reachable at http://127.0.0.1:9000/api",
    );
  });

  it("says the engine isn't reachable in the caller's words, when given", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const unreachable = "The speech engine isn't answering.";
    await expect(createHttpEngine("http://127.0.0.1:9000/api", { unreachable }).voices()).rejects.toThrow(
      new Error(unreachable),
    );
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
    await expect(createHttpEngine("/api", { unreachable }).synthesize({ text: "Hi.", voice: "af_heart" })).rejects.toThrow(
      new Error(unreachable),
    );
  });

  it("rejects an answer of the wrong shape", async () => {
    answer({ ...SPEECH, text: "Something else." });
    await expect(createHttpEngine("/api").synthesize({ text: "Hi.", voice: "af_heart" })).rejects.toThrow(
      "gave an unexpected answer to /speech",
    );
  });
});

describe("createHttpCache", () => {
  const STATS = { bytes: 205_922_812, pieces: 473, limit: 500_000_000, lowDisk: false };

  it("asks the engine for the cache's size", async () => {
    const asked = answer(STATS);
    await expect(createHttpCache("http://127.0.0.1:9000/api/").stats()).resolves.toEqual(STATS);
    expect(asked).toEqual(["http://127.0.0.1:9000/api/cache"]);
  });

  it("clears the cache with an empty JSON object by POST", async () => {
    const inits: (RequestInit | undefined)[] = [];
    const asked = answer({ cleared: 203_000_000, kept: 2_000_000 }, 200, inits);
    await expect(createHttpCache("/api").clear()).resolves.toEqual({ cleared: 203_000_000, kept: 2_000_000 });
    expect(asked).toEqual(["/api/cache/clear"]);
    expect(inits[0]).toEqual({ method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  });

  it("passes the engine's error message on", async () => {
    answer({ error: "Couldn't clear the speech cache: Permission denied" }, 500);
    await expect(createHttpCache("/api").clear()).rejects.toThrow("Couldn't clear the speech cache: Permission denied");
  });

  it("says the engine isn't reachable in the caller's words", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const unreachable = "The speech engine isn't answering.";
    await expect(createHttpCache("/api", { unreachable }).stats()).rejects.toThrow(new Error(unreachable));
  });

  it("rejects an answer of the wrong shape", async () => {
    answer({ ...STATS, lowDisk: "no" });
    await expect(createHttpCache("/api").stats()).rejects.toThrow("gave an unexpected answer to /cache");
    answer({ cleared: 1 });
    await expect(createHttpCache("/api").clear()).rejects.toThrow("gave an unexpected answer to /cache/clear");
  });
});

describe("the engine's key", () => {
  const headerOf = (init: RequestInit | undefined, name: string) => new Headers(init?.headers).get(name);

  it("is sent as a bearer token with voices and speech, keeping the JSON content type", async () => {
    const inits: (RequestInit | undefined)[] = [];
    answer(["af_heart"], 200, inits);
    const engine = createHttpEngine("http://127.0.0.1:9/api", { key: "abc" });
    await engine.voices();
    expect(headerOf(inits[0], "Authorization")).toBe("Bearer abc");
    answer(SPEECH, 200, inits);
    const speech = await engine.synthesize({ text: "Hi.", voice: "af_heart" });
    expect(headerOf(inits[1], "Authorization")).toBe("Bearer abc");
    expect(headerOf(inits[1], "Content-Type")).toBe("application/json");
    expect(speech.audio).toBe("http://127.0.0.1:9/api/audio/abc.wav");
  });

  it("is sent with the cache's stats and clear", async () => {
    const inits: (RequestInit | undefined)[] = [];
    const cache = createHttpCache("http://127.0.0.1:9/api", { key: "abc" });
    answer({ bytes: 1, pieces: 1, limit: 2, lowDisk: false }, 200, inits);
    await cache.stats();
    answer({ cleared: 1, kept: 0 }, 200, inits);
    await cache.clear();
    expect(headerOf(inits[0], "Authorization")).toBe("Bearer abc");
    expect(headerOf(inits[1], "Authorization")).toBe("Bearer abc");
    expect(headerOf(inits[1], "Content-Type")).toBe("application/json");
  });

  it("is not sent as a header when there is no key", async () => {
    const inits: (RequestInit | undefined)[] = [];
    answer(SPEECH, 200, inits);
    await createHttpEngine("/api").synthesize({ text: "Hi.", voice: "af_heart" });
    answer({ bytes: 1, pieces: 1, limit: 2, lowDisk: false }, 200, inits);
    await createHttpCache("/api").stats();
    for (const init of inits) expect(headerOf(init, "Authorization")).toBeNull();
  });
});
