import { describe as group, expect, it } from "vitest";
import shared from "../../../../adapters/speech/kokoro/tests/describe_examples.json?raw";
import { describe } from "./describe";

// The same list the engine's test_describe.py reads: the engine and the app describe a text alike.
const examples = (JSON.parse(shared) as { examples: { text: string; repeat?: number; about: string }[] }).examples;

group("describe", () => {
  it("describes each shared example as the engine does", () => {
    expect(examples.length).toBeGreaterThan(10);
    for (const example of examples) {
      expect(describe(example.text.repeat(example.repeat ?? 1)), example.text.slice(0, 40)).toBe(example.about);
    }
  });

  it("describes a long text without spaces quickly", () => {
    // Chinese, Japanese and Thai have no spaces between words, and every reading's header is described.
    const started = performance.now();
    describe("日本語".repeat(34_000));
    describe(`${"a".repeat(50_000)}@${"b".repeat(50_000)}`);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("never holds a word of the text", () => {
    const about = describe("Quorvel bramishes the tindlewort at Plaxmouth");
    for (const word of ["Quorvel", "bramishes", "tindlewort", "Plaxmouth"]) expect(about).not.toContain(word);
  });
});
