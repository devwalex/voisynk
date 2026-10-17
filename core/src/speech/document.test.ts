import { describe, expect, it } from "vitest";
import type { SpeechTiming } from "../timing/types";
import { createSpeechDocument } from "./document";
import type { SpeechDocument, SpeechEngine } from "./types";

/** What the fake engine reports for `text`: each space-separated token as a word, half a second apart. */
function timingOf(text: string): SpeechTiming {
  const tokens = text.split(/\s+/).filter(Boolean);
  return { text, words: tokens.map((token, i) => ({ text: token, start: i / 2, end: i / 2 + 0.4 })) };
}

/** A SpeechEngine whose requests wait until the test answers them, oldest first. */
function fakeEngine() {
  const pending: { text: string; settle(error?: Error): void }[] = [];
  const asked: string[] = [];
  const engine: SpeechEngine = {
    voices: async () => ["af_heart"],
    synthesize: ({ text }) => {
      asked.push(text);
      return new Promise((resolve, reject) => {
        pending.push({
          text,
          settle: (error) => (error ? reject(error) : resolve({ timing: timingOf(text), audio: `${asked.length}.wav` })),
        });
      });
    },
  };
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  return {
    engine,
    /** Every request's text, in order. */
    asked,
    /** Requests not answered yet. */
    pending,
    /** Answer the oldest pending request, then let the document react. */
    async answer(error?: Error): Promise<void> {
      const request = pending.shift();
      if (!request) throw new Error("no pending request");
      request.settle(error);
      await flush();
    },
    /** Answer requests until none is pending. */
    async answerAll(): Promise<void> {
      while (pending.length > 0) await this.answer();
    },
  };
}

/** `n` different sentences of exactly `length` characters each, including the space after them. */
function sentences(n: number, length: number): string {
  return Array.from({ length: n }, (_, i) => `S${String(i).padStart(3, "0")}${"w".repeat(length - 6)}. `).join("");
}

function count(document: SpeechDocument): () => number {
  let changes = 0;
  document.onChange(() => changes++);
  return () => changes;
}

describe("createSpeechDocument", () => {
  it("throws 'Nothing to read.' without asking the engine", () => {
    const fake = fakeEngine();
    expect(() => createSpeechDocument(fake.engine, " — … ", { voice: "af_heart" })).toThrow("Nothing to read.");
    expect(fake.asked).toEqual([]);
  });

  it("covers the text without its surrounding whitespace", () => {
    const document = createSpeechDocument(fakeEngine().engine, "  Hello there.\n", { voice: "af_heart" });
    expect(document.speakable.speakable.slice(document.textStart, document.textEnd)).toBe("Hello there.");
    expect(document.voice).toBe("af_heart");
  });

  it("asks for one piece at a time, in order, each run growing 100, 200, then 400 characters", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(40, 50), { voice: "af_heart" });
    expect(fake.pending.length).toBe(1);
    await fake.answer();
    expect(fake.pending.length).toBe(1);
    await fake.answerAll();
    expect(fake.asked.map((text) => text.length + 1)).toEqual([100, 200, 400, 400, 400, 400, 100]);
    expect(document.status()).toBe("done");
  });

  it("places each piece on the whole text, keeps pieces in order, and reports each change once", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, "One two. Three four. Five six.", { voice: "af_heart" });
    const changes = count(document);
    expect(document.pieces()).toEqual([]);
    const before = document.pieces();
    await fake.answer();
    expect(changes()).toBe(2); // the piece, then "done"
    expect(document.pieces()).not.toBe(before);
    const [piece] = document.pieces();
    expect(piece).toMatchObject({ start: 0, end: 30, audio: "1.wav", sentenceStarts: [0, 2, 4] });
    expect(piece.words[2]).toMatchObject({ text: "Three", spoken: { start: 9, end: 14 }, source: { start: 9, end: 14 } });
    expect(document.pieceAt(0)).toBe(piece);
    expect(document.pieceAt(29)).toBe(piece);
    expect(document.pieceAt(30)).toBeNull();
  });

  it("makes the text at need(offset) next, starting a new short run at that sentence", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.answer(); // [0, 100)
    expect(fake.pending[0].text.length + 1).toBe(200); // [100, 300) in flight
    document.need(1525); // inside the sentence at 1500
    await fake.answer(); // the in-flight piece is still kept
    expect(document.pieceAt(150)).not.toBeNull();
    expect(fake.pending.length).toBe(1);
    expect(text.indexOf(fake.pending[0].text)).toBe(1500);
    expect(fake.pending[0].text.length + 1).toBe(100);
    await fake.answer();
    expect(fake.pending[0].text.length + 1).toBe(200); // the new run grows
  });

  it("goes on past made pieces, then fills in the earliest gap at full size", async () => {
    const fake = fakeEngine();
    const text = sentences(20, 50); // 1,000 characters
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    document.need(500); // before anything is made: the first piece is already in flight
    await fake.answer(); // [0, 100)
    await fake.answer(); // [500, 600)
    await fake.answer(); // [600, 800)
    await fake.answer(); // [800, 1000)
    await fake.answer(); // the gap [100, 500), at 400
    expect(fake.asked.map((t) => [text.indexOf(t), t.length + 1])).toEqual([
      [0, 100],
      [500, 100],
      [600, 200],
      [800, 200],
      [100, 400],
    ]);
    expect(document.status()).toBe("done");
    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
      [0, 100],
      [100, 500],
      [500, 600],
      [600, 800],
      [800, 999], // the text ends before its trailing space
    ]);
  });

  it("does nothing for need() on made text, or outside the text", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    await fake.answer();
    document.need(50);
    document.need(-1);
    document.need(5000);
    await fake.answer();
    expect(fake.asked.map((t) => t.length + 1)).toEqual([100, 200, 200]); // the run went on: no new 100
  });

  it("never leaves text with nothing to say in front of a new run", async () => {
    const fake = fakeEngine();
    const text = "One two. — — Three four. Five six.";
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    document.need(text.indexOf("Three"));
    expect(fake.pending.length).toBe(1); // still the first piece
    await fake.answerAll();
    expect(document.status()).toBe("done");
  });

  it("stops on cancel: ignores the answer in flight and asks for nothing more", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    const changes = count(document);
    document.cancel();
    expect(document.status()).toBe("cancelled");
    expect(changes()).toBe(1);
    await fake.answer();
    expect(document.pieces()).toEqual([]);
    expect(fake.pending).toEqual([]);
    expect(changes()).toBe(1);
    document.cancel();
    expect(changes()).toBe(1);
  });

  it("stops at the first failure, keeping the made pieces and the message", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    await fake.answer();
    await fake.answer(new Error("Speech engine not reachable"));
    expect(document.status()).toBe("failed");
    expect(document.error()).toBe("Speech engine not reachable");
    expect(document.pieces().length).toBe(1);
    expect(fake.pending).toEqual([]);
    document.need(400);
    expect(fake.pending).toEqual([]);
  });

  it("fails when the engine's timings are for different text", async () => {
    const mismatched: SpeechEngine = {
      voices: async () => ["af_heart"],
      synthesize: async () => ({ timing: timingOf("Something else."), audio: "x.wav" }),
    };
    const document = createSpeechDocument(mismatched, "One two.", { voice: "af_heart" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.status()).toBe("failed");
    expect(document.error()).toMatch(/different text/);
  });
});
