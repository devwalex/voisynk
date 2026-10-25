import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpEngine } from "./httpEngine";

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
