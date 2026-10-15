import { describe, expect, it } from "vitest";
import { prepareSpeech } from "./prepare";
import type { Speech, SpeechEngine, SpeechRequest } from "./types";

/** An engine that "speaks" by splitting on spaces (word i from i to i + 0.5 s) and records each request. */
function fakeEngine(override?: (request: SpeechRequest) => Speech) {
  const requests: SpeechRequest[] = [];
  const engine: SpeechEngine = {
    voices: async () => ["af_heart"],
    synthesize: async (request) => {
      requests.push(request);
      if (override) return override(request);
      const words = request.text
        .split(/\s+/)
        .filter(Boolean)
        .map((text, i) => ({ text, start: i, end: i + 0.5 }));
      return { timing: { text: request.text.trim(), words }, audio: `/api/audio/${requests.length}.wav` };
    },
  };
  return { engine, requests };
}

describe("prepareSpeech", () => {
  it("sends the speakable text, not the source, in the chosen voice", async () => {
    const { engine, requests } = fakeEngine();
    await prepareSpeech(engine, "Open users.json now.", { voice: "bf_emma" });
    expect(requests).toEqual([{ text: "Open users dot json now.", voice: "bf_emma" }]);
  });

  it("applies the Markdown format", async () => {
    const { engine, requests } = fakeEngine();
    await prepareSpeech(engine, "# Title\n\nSome **bold** text.", { voice: "af_heart", format: "markdown" });
    expect(requests[0].text).not.toContain("#");
    expect(requests[0].text).not.toContain("*");
  });

  it("builds the timeline from the engine's timing and passes the audio through", async () => {
    const { engine } = fakeEngine();
    const { timeline, audio } = await prepareSpeech(engine, "Open users.json now.", { voice: "af_heart" });
    expect(audio).toBe("/api/audio/1.wav");
    expect(timeline.speakable.source).toBe("Open users.json now.");
    // "users", "dot", "json" each map to their own piece of "users.json" in the source.
    expect(timeline.words.map((w) => w.source)).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 10 },
      { start: 10, end: 11 },
      { start: 11, end: 15 },
      { start: 16, end: 19 },
    ]);
  });

  it("rejects text with nothing to read, without calling the engine", async () => {
    const { engine, requests } = fakeEngine();
    await expect(prepareSpeech(engine, "  \n ", { voice: "af_heart" })).rejects.toThrow("Nothing to read.");
    expect(requests).toEqual([]);
  });

  it("passes an engine failure through", async () => {
    const engine: SpeechEngine = {
      voices: async () => [],
      synthesize: async () => {
        throw new Error("Speech engine not reachable at /api.");
      },
    };
    await expect(prepareSpeech(engine, "Hello.", { voice: "af_heart" })).rejects.toThrow(
      "Speech engine not reachable at /api.",
    );
  });

  it("rejects timing for different text", async () => {
    const { engine } = fakeEngine(() => ({ timing: { text: "Something else.", words: [] }, audio: "/x.wav" }));
    await expect(prepareSpeech(engine, "Hello.", { voice: "af_heart" })).rejects.toThrow(
      "Speech timing was generated from different text than this speakable text.",
    );
  });
});
