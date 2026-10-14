import { describe, expect, it } from "vitest";
import { SpeakableBuilder } from "./builder";
import { findViolation } from "./invariants";
import { toSourceRange } from "./map";
import { decodeEntity, speakText } from "./markdownText";

/** Speak the whole string as Markdown text. */
function speak(source: string) {
  const builder = new SpeakableBuilder(source);
  speakText(builder, source, 0, source.length);
  const st = builder.result();
  expect(findViolation(st)).toBeNull();
  return st;
}

describe("speakText", () => {
  it("reads plain text through the prose scanner", () => {
    expect(speak("see users.json now").speakable).toBe("see users dot json now");
  });

  it("silences the backslash of an escape and reads the character", () => {
    const st = speak("\\#1 and 5\\+3");
    expect(st.speakable).toBe("#1 and 5+3");
    expect(toSourceRange(st, 0, 1)).toEqual([1, 2]); // "#" highlights the escaped character
  });

  it("silences escaped emphasis and code markers entirely", () => {
    expect(speak("Written with \\*care\\* and \\_love\\_ \\~\\~ \\`x\\`").speakable).toBe(
      "Written with care and love  x",
    );
  });

  it("speaks entities as their decoded character", () => {
    const st = speak("AT&amp;T &copy; 2026 &#169; &#xA9;");
    expect(st.speakable).toBe("AT & T © 2026 © ©");
    const amp = st.speakable.indexOf("&");
    expect(toSourceRange(st, amp, amp + 1)).toEqual([2, 7]);
  });

  it("silences entities that decode to whitespace (known limitation: the words join)", () => {
    expect(speak("a&nbsp;b").speakable).toBe("ab");
  });

  it("leaves invalid entities and lone backslashes as text", () => {
    expect(speak("&notreal; and &#0; and a\\b").speakable).toBe("&notreal; and &#0; and a\\b");
  });

  it("reads a URL in a plain run", () => {
    expect(speak("visit https://voisynk.dev today").speakable).toBe("visit voisynk dot dev today");
  });
});

describe("decodeEntity", () => {
  it("decodes named, decimal and hex entities", () => {
    expect(decodeEntity("&amp;")).toBe("&");
    expect(decodeEntity("&#65;")).toBe("A");
    expect(decodeEntity("&#x41;")).toBe("A");
  });

  it("rejects unknown names and invalid code points", () => {
    expect(decodeEntity("&notreal;")).toBeNull();
    expect(decodeEntity("&#0;")).toBeNull();
    expect(decodeEntity("&#xD800;")).toBeNull();
  });
});
