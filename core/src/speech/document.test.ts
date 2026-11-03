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
      const audio = `${asked.length}.wav`;
      return new Promise((resolve, reject) => {
        pending.push({ text, settle: (error) => (error ? reject(error) : resolve({ timing: timingOf(text), audio })) });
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
    /** Let the document start: it asks for its first piece once the current task is done. */
    started: flush,
    /** Answer the oldest pending request, then let the document react. */
    async answer(error?: Error): Promise<void> {
      await flush();
      const request = pending.shift();
      if (!request) throw new Error("no pending request");
      request.settle(error);
      await flush();
    },
    /** Answer requests until none is pending. */
    async answerAll(): Promise<void> {
      await flush();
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

  it("asks for one piece at a time, in order, each run growing 100, 200, then 250 characters", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(40, 50), { voice: "af_heart" });
    expect(fake.pending.length).toBe(0); // it starts once the current task is done
    await fake.started();
    expect(fake.pending.length).toBe(1);
    await fake.answer();
    expect(fake.pending.length).toBe(1);
    await fake.answerAll();
    expect(fake.asked.map((text) => text.length + 1)).toEqual([100, 200, 250, 250, 250, 250, 250, 250, 200]);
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
    await fake.started();
    document.need(500); // before anything is made: the first piece is already in flight
    await fake.answer(); // [0, 100)
    await fake.answer(); // [500, 600)
    await fake.answer(); // [600, 800)
    await fake.answer(); // [800, 1000)
    await fake.answer(); // the gap [100, 500), at 250
    await fake.answer();
    expect(fake.asked.map((t) => [text.indexOf(t), t.length + 1])).toEqual([
      [0, 100],
      [500, 100],
      [600, 200],
      [800, 200],
      [100, 250],
      [350, 150],
    ]);
    expect(document.status()).toBe("done");
    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
      [0, 100],
      [100, 350],
      [350, 500],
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
    document.need(document.textEnd);
    document.need(5000);
    await fake.answer();
    expect(fake.asked.map((t) => t.length + 1)).toEqual([100, 200, 200]); // the run went on: no new 100
  });

  it("never leaves text with nothing to say in front of a new run", async () => {
    const fake = fakeEngine();
    const text = "One two. — — Three four. Five six.";
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.started();
    document.need(text.indexOf("Three"));
    expect(fake.pending.length).toBe(1); // still the first piece
    await fake.answerAll();
    expect(document.status()).toBe("done");
  });

  it("never sends text with nothing to say, even when need() lands just past the piece in flight", async () => {
    const fake = fakeEngine();
    const text = `${sentences(2, 49)}\n— —\n${sentences(4, 50)}`;
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    document.need(text.indexOf("— —") + 6); // just after the "— —" line, while the first piece is in flight
    await fake.answerAll();
    expect(document.status()).toBe("done");
    expect(fake.asked.filter((t) => !/[\p{L}\p{N}]/u.test(t))).toEqual([]);
  });

  it("starts where a need() made straight after creating it says", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    document.need(1525); // e.g. reader.replace() keeping the place in a new voice
    await fake.started();
    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([1500, 100]);
  });

  it("asks for nothing when cancelled before it starts", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    document.cancel();
    await fake.started();
    expect(fake.asked).toEqual([]);
  });

  it("never starts a run on a stretch with nothing to say before a made piece", async () => {
    const fake = fakeEngine();
    const text = `${sentences(2, 49)}Mid sentence here.\n---\n${sentences(4, 50)}`;
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.started(); // [0, 98) in flight
    document.need(text.indexOf("S000", 120)); // the second block is made on its own
    await fake.answer();
    await fake.answer();
    document.need(text.indexOf("---") + 1); // inside the "---" line, right before that made piece
    await fake.answerAll();
    expect(document.status()).toBe("done");
    expect(fake.asked.filter((t) => !/[\p{L}\p{N}]/u.test(t))).toEqual([]);
  });

  it("does nothing for need() inside the piece in flight: the run keeps growing", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.answer(); // [0, 100); [100, 300) in flight
    document.need(150);
    await fake.answer();
    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([300, 250]);
  });

  it("keeps filling gaps at full size after a short gap piece", async () => {
    const fake = fakeEngine();
    const text = sentences(40, 50); // 2,000 characters
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.started();
    document.need(250);
    await fake.answer(); // [0, 100)
    await fake.answer(); // [250, 350)
    document.need(1100);
    await fake.answer(); // [350, 550), then the new run starts
    await fake.answerAll();
    const asked = fake.asked.map((t) => [text.indexOf(t), t.length + 1]);
    expect(asked).toContainEqual([100, 150]); // a gap piece cut short by the made piece after it
    expect(asked).toContainEqual([550, 250]); // the next gap still gets full-size pieces
    expect(document.status()).toBe("done");
  });

  it("remakes the text from a made piece on: drops it and the pieces after it, keeps the ones before", async () => {
    const fake = fakeEngine();
    const text = sentences(10, 50); // 500 characters
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    await fake.answerAll();
    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
      [0, 100],
      [100, 300],
      [300, 499],
    ]);
    const changes = count(document);
    expect(document.remake(150)).toBe(true);
    expect(changes()).toBe(1);
    expect(document.status()).toBe("making");
    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([[0, 100]]);
    await fake.started();
    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([100, 100]); // a short run
    await fake.answerAll();
    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
      [0, 100],
      [100, 200],
      [200, 400],
      [400, 499],
    ]);
    expect(document.status()).toBe("done");
  });

  it("doesn't remake where no piece is made, or once it has failed or been cancelled", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    await fake.answer(); // [0, 100); [100, 300) in flight
    expect(document.remake(150)).toBe(false);
    document.cancel();
    expect(document.remake(50)).toBe(false);
    expect(document.pieces()).toHaveLength(1);
    const failing = createSpeechDocument(fake.engine, "One. Two.", { voice: "af_heart" });
    await fake.answer(); // the cancelled document's piece in flight
    await fake.answer(new Error("Engine down"));
    expect(failing.status()).toBe("failed");
    expect(failing.remake(0)).toBe(false);
  });

  it("lets a listener call need(), cancel() or unsubscribe while it's being notified", async () => {
    const fake = fakeEngine();
    const text = sentences(10, 50);
    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
    const stop = document.onChange(() => {
      document.need(400);
      stop();
    });
    const later: string[] = [];
    document.onChange(() => later.push(document.status()));
    await fake.answer(); // [0, 100); the listener asks for 400 while [100, 300) is next
    expect(text.indexOf(fake.pending[0].text)).toBe(400);
    document.onChange(() => document.cancel());
    await fake.answer();
    expect(document.status()).toBe("cancelled");
    expect(fake.pending).toEqual([]);
    expect(later.at(-1)).toBe("cancelled");
  });

  it("keeps making pieces when a listener throws, and reports the error", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    const reported: unknown[] = [];
    const report = (reason: unknown) => reported.push(reason);
    process.on("unhandledRejection", report);
    try {
      document.onChange(() => {
        throw new Error("listener broke");
      });
      const seen: number[] = [];
      document.onChange(() => seen.push(document.pieces().length));
      await fake.answerAll();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(document.status()).toBe("done");
      expect(seen.at(-1)).toBe(document.pieces().length);
      expect(reported.length).toBeGreaterThan(0);
      expect((reported[0] as Error).message).toBe("listener broke");
    } finally {
      process.off("unhandledRejection", report);
    }
  });

  it("stops on cancel: ignores the answer in flight and asks for nothing more", async () => {
    const fake = fakeEngine();
    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
    await fake.started();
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
