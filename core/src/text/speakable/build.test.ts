import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { identitySpeakable, toSpeakable } from "./build";
import { findViolation } from "./invariants";

const INPUTS = new URL("../../../fixtures/inputs/", import.meta.url);
const input = (name: string) => readFileSync(new URL(`${name}.txt`, INPUTS), "utf8").trim();
const speak = (text: string) => toSpeakable(text).speakable;

describe("toSpeakable", () => {
  it("builds verbatim and piece segments", () => {
    const st = toSpeakable("see users.json now");
    expect(st.speakable).toBe("see users dot json now");
    expect(st.segments).toEqual([
      { kind: "verbatim", sourceStart: 0, sourceEnd: 4, spokenStart: 0, spokenEnd: 4 },
      { kind: "piece", sourceStart: 4, sourceEnd: 9, spokenStart: 4, spokenEnd: 9 },
      { kind: "piece", sourceStart: 9, sourceEnd: 10, spokenStart: 10, spokenEnd: 13 },
      { kind: "piece", sourceStart: 10, sourceEnd: 14, spokenStart: 14, spokenEnd: 18 },
      { kind: "verbatim", sourceStart: 14, sourceEnd: 18, spokenStart: 18, spokenEnd: 22 },
    ]);
  });

  it("keeps a sentence-ending full stop as prose, without a space", () => {
    expect(speak("see users.json.")).toBe("see users dot json.");
  });

  it("separates pieces from glued text, except around brackets and quotes", () => {
    expect(speak("applyDiscount(total * 0.9);")).toBe("apply discount (total times 0.9);");
    expect(speak("run `npm install`")).toBe("run `N P M install`");
    expect(speak("Map<string, UserId>")).toBe("Map<string, user I D>");
    expect(speak("Render <MyComponent /> here")).toBe("Render <my component /> here");
    expect(speak("if done && !isLooping stop")).toBe("if done and not is looping stop");
  });

  it("leaves plain prose unchanged", () => {
    for (const name of ["hello", "messy", "long"]) {
      expect(speak(input(name))).toBe(input(name));
    }
  });

  it("leaves prose look-alikes unchanged", () => {
    for (const text of [
      "e.g.", "a.m.", "U.S.", "Dr. Smith", "in 2026.", "3.14", "1.5", "95%", "well-known",
      ">Reload", "x-ray", "and/or", "km/h", "Voisynk - a reading tool", "the ID card", "press Shift",
      "Washington, D.C.", "a Ph.D. in", "McDonald's", "he/she/they", "Items:\n* first\n* second",
      "Quote:\n> hello", "wait...then", "a PhD", "NaN", "Great! Thanks!", "Hi!there", "Wow!!",
    ]) {
      expect(speak(text)).toBe(text);
    }
  });

  it("speaks every line of code.txt as designed", () => {
    const lines = input("code").split("\n").filter(Boolean).map(speak);
    expect(lines).toEqual([
      "To install it, run `N P M install voisynk dash dash save dev` and then call `reader dot play ({ speed: 1.5 })` from your app.",
      "The function get user by I D takes a user I D and returns null if the record in users dot json is missing; see source slash utils slash fetch user dot T S line 42.",
      "Here is the loop that computes the total:",
      "const total equals items dot reduce ((sum, x) arrow sum plus x dot price, 0);",
      "if (total greater than or equal to 100) { apply discount (total times 0.9); }",
      "Docs live at github dot com slash voisynk slash core slash blob slash main slash read me dot M D, and bugs go to dev at voisynk dot I O. We tested version 2 point 3 point 1 beta on Node 24 with a 95% pass rate.",
      "Press control shift P, type >Reload, and the app restarts, usually in less than 2s (about 3x faster than before).",
    ]);
  });

  it("produces well-formed segments for every input", () => {
    for (const name of ["hello", "messy", "long", "code"]) {
      expect(findViolation(toSpeakable(input(name)))).toBeNull();
    }
  });
});

describe("identitySpeakable", () => {
  it("maps text onto itself", () => {
    const st = identitySpeakable("Hello there");
    expect(st.speakable).toBe("Hello there");
    expect(st.segments).toEqual([
      { kind: "verbatim", sourceStart: 0, sourceEnd: 11, spokenStart: 0, spokenEnd: 11 },
    ]);
    expect(findViolation(st)).toBeNull();
  });
});

describe("findViolation", () => {
  it("reports a verbatim segment whose text differs", () => {
    const st = identitySpeakable("abc");
    expect(findViolation({ ...st, speakable: "abd" })).toMatch(/verbatim text differs/);
  });

  it("reports source whitespace dropped from every segment", () => {
    const st = {
      source: "a b",
      speakable: "ab",
      segments: [
        { kind: "verbatim" as const, sourceStart: 0, sourceEnd: 1, spokenStart: 0, spokenEnd: 1 },
        { kind: "verbatim" as const, sourceStart: 2, sourceEnd: 3, spokenStart: 1, spokenEnd: 2 },
      ],
    };
    expect(findViolation(st)).toMatch(/dropped source whitespace/);
  });

  it("reports a double inserted space", () => {
    const st = {
      source: "a.b",
      speakable: "a  b",
      segments: [
        { kind: "piece" as const, sourceStart: 0, sourceEnd: 1, spokenStart: 0, spokenEnd: 1 },
        { kind: "piece" as const, sourceStart: 2, sourceEnd: 3, spokenStart: 3, spokenEnd: 4 },
      ],
    };
    expect(findViolation(st)).toMatch(/double space/);
  });

  it("reports uncovered spoken text", () => {
    expect(findViolation({ source: "a", speakable: "ab", segments: identitySpeakable("a").segments })).toMatch(
      /uncovered/,
    );
  });
});
