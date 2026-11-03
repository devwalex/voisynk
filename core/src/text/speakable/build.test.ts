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
      ">Reload", "x-ray", "and/or", "km/h", "Voisynk - a reading tool", "press Shift",
      "Washington, D.C.", "a Ph.D. in", "McDonald's", "he/she/they",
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

describe("toSpeakable: words that are also built-in object names", () => {
  it("never speaks JavaScript's own Object properties (\"the constructor\" once read \"function Object()…\")", () => {
    for (const name of Object.getOwnPropertyNames(Object.prototype)) {
      const spoken = toSpeakable(`the ${name} here`).speakable;
      expect(spoken, name).not.toMatch(/function|native code|\[object/);
      expect(toSpeakable(`my_${name}.ts`).speakable, `my_${name}.ts`).not.toMatch(/function|native code|\[object/);
      expect(toSpeakable(`MAX_${name.toUpperCase()}`).speakable, `MAX_${name}`).not.toMatch(/function|native code|\[object/);
    }
    for (const lang of ["constructor", "__proto__", "tostring"]) {
      const spoken = toSpeakable(`\`\`\`${lang}\nx\n\`\`\``, { format: "markdown" }).speakable;
      expect(spoken, lang).not.toMatch(/function|object|native code/i);
    }
    expect(toSpeakable("Replace the constructor here.").speakable).toBe("Replace the constructor here.");
  });
});

describe("toSpeakable: id", () => {
  const spoken = (source: string) => toSpeakable(source).speakable;

  it("reads id on its own as I D, and leaves words that only contain it alone", () => {
    expect(spoken("the user id is 5")).toBe("the user I D is 5");
    expect(spoken("Show your ID card.")).toBe("Show your I D card.");
    expect(spoken("A valid idea, with IDs.")).toBe("A valid idea, with IDs.");
    expect(spoken("user_id")).toBe("user I D");
  });
});

describe("toSpeakable: key symbols", () => {
  const spoken = (source: string) => toSpeakable(source).speakable;

  it("reads Mac key symbols as their names, apart from the key after them", () => {
    expect(spoken("Press ⇧⌘P to open it.")).toBe("Press Shift Command P to open it.");
    expect(spoken("⌥Space reads, ⌥⇧Space picks.")).toBe("Option Space reads, Option Shift Space picks.");
    expect(spoken("press ⌘C.")).toBe("press Command C.");
    expect(spoken("⌘ C")).toBe("Command C");
  });

  it("maps each name back to its symbol", () => {
    const st = toSpeakable("Press ⇧⌘P");
    expect(findViolation(st)).toBeNull();
    const at = st.speakable.indexOf("Command");
    const segment = st.segments.find((s) => s.spokenStart <= at && at < s.spokenEnd);
    expect(segment && [segment.sourceStart, segment.sourceEnd]).toEqual([7, 8]);
  });
});

describe("toSpeakable: bullets in plain text", () => {
  const spoken = (source: string) => toSpeakable(source).speakable;

  it("doesn't speak a list marker at the start of a line", () => {
    expect(spoken("• feat: add units\n• fix: the grid")).toBe(" feat: add units\n fix: the grid");
    expect(spoken("  ◦ nested\n- dash\n* star\n– en dash")).toBe("   nested\n dash\n star\n en dash");
  });

  it("turns a bullet in the middle of a line into a full stop, so each item is a sentence", () => {
    expect(spoken("Add units • Merge branch • Refactor")).toBe("Add units . Merge branch . Refactor");
  });

  it("turns a square or a middle dot between blanks into a full stop too", () => {
    expect(spoken("Home · About ▪ News ■ Sport □ More")).toBe("Home . About . News . Sport . More");
  });

  it("leaves a middle dot that isn't between blanks alone", () => {
    expect(spoken("e·mail and 5·3")).toBe("e·mail and 5·3");
  });

  it("drops the object replacement character Chrome copies where an image was", () => {
    const st = toSpeakable("\uFFFC Title\nSee \uFFFC here");
    expect(st.speakable).toBe(" Title\nSee  here");
    expect(findViolation(st)).toBeNull();
    const at = st.speakable.indexOf("Title");
    const segment = st.segments.find((s) => s.spokenStart <= at && at < s.spokenEnd);
    expect(segment && segment.sourceStart + (at - segment.spokenStart)).toBe(2);
  });

  it("leaves a dash inside a line alone, and markers not followed by a space", () => {
    expect(spoken("Voisynk - a reading tool")).toBe("Voisynk - a reading tool");
    expect(spoken("•bold and *emphasis*")).toBe("•bold and *emphasis*");
  });

  it("drops a Markdown-style star list in plain text too (a spoken * loses a word's timing)", () => {
    expect(spoken("Items:\n* first\n* second")).toBe("Items:\n first\n second");
  });

  it("maps the text after a marker back to the source", () => {
    const st = toSpeakable("• feat");
    expect(findViolation(st)).toBeNull();
    const at = st.speakable.indexOf("feat");
    const segment = st.segments.find((s) => s.spokenStart <= at && at < s.spokenEnd);
    expect(segment && segment.sourceStart + (at - segment.spokenStart)).toBe(2);
  });

  it("leaves a bullet glued to the word before it alone", () => {
    expect(spoken("Add• Merge")).toBe("Add• Merge");
  });

  it("treats non-breaking spaces like spaces around a mid-line bullet", () => {
    expect(spoken("Add units\u00a0•\u00a0Merge")).toBe("Add units\u00a0.\u00a0Merge");
  });

  it("doesn't speak a bullet before a line break or at the end of the text", () => {
    expect(spoken("end •")).toBe("end .");
    expect(spoken("a •\nb")).toBe("a .\nb");
    expect(spoken("•\nnext")).toBe("\nnext");
  });

  it("keeps a dash that follows inline Markdown instead of starting a line", () => {
    const md = (source: string) => toSpeakable(source, { format: "markdown" }).speakable;
    expect(md("`npm` - the package manager")).toBe("N P M - the package manager");
    expect(md("**Note** - read this")).toBe("Note - read this");
  });

  it("leaves code lines alone: a diff's minus stays", () => {
    const code = toSpeakable("```diff\n- old\n+ new\n```", { format: "markdown" }).speakable;
    expect(code).toContain("- old");
    expect(code).toContain("+ new");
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
