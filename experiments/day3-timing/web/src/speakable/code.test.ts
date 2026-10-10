import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { findComment, languageName, lineCount, MAX_READ_LINES } from "./code";
import { findViolation } from "./invariants";
import { toSourceRange } from "./map";

const speak = (source: string) => {
  const st = toSpeakable(source);
  expect(findViolation(st)).toBeNull();
  return st.speakable;
};

describe("reading a short block", () => {
  it("announces the language, reads each line, and closes", () => {
    const source = [
      "```ts",
      "// sum prices",
      "const total = items.reduce((sum, x) => sum + x.price, 0);",
      "```",
    ].join("\n");
    expect(speak(source)).toBe(
      [
        "TypeScript code.",
        "comment sum prices",
        "const total equals items dot reduce ((sum, x) arrow sum plus x dot price, 0);",
        "End of code.",
      ].join("\n"),
    );
  });

  it("reads a trailing comment after the code on the same line", () => {
    expect(speak("```py\nretries = 3  # try a few times\n```")).toBe(
      "Python code.\nretries equals 3  comment try a few times\nEnd of code.",
    );
  });

  it("says Code when there is no language", () => {
    expect(speak("```\nport: 3000\n```")).toBe("Code.\nport: 3000\nEnd of code.");
    expect(speak("```text\nhello\n```")).toBe("Code.\nhello\nEnd of code.");
  });

  it("keeps blank lines and indentation silent", () => {
    expect(speak("```js\nif (a) {\n\n  run();\n}\n```")).toBe("JavaScript code.\nif (a) {\n\n  run();\n}\nEnd of code.");
  });

  it("highlights the fence lines while the announcement and closing are spoken", () => {
    const source = "```ts\nx\n```";
    const st = toSpeakable(source);
    const announce = st.speakable.indexOf("TypeScript code.");
    expect(toSourceRange(st, announce, announce + 10)).toEqual([0, 5]);
    const close = st.speakable.indexOf("End of code.");
    expect(toSourceRange(st, close, close + 3)).toEqual([8, 11]);
  });

  it("leaves prose around a block unchanged", () => {
    expect(speak("See users.json:\n```\nx\n```\nDone.")).toBe("See users dot json:\nCode.\nx\nEnd of code.\nDone.");
  });
});

describe("summarizing a long block", () => {
  const longBlock = (lines: number, lang = "python") =>
    ["```" + lang, ...Array.from({ length: lines }, (_, i) => `x${i} = ${i}`), "```"].join("\n");

  it("reads up to MAX_READ_LINES lines", () => {
    expect(MAX_READ_LINES).toBe(8);
    expect(speak(longBlock(8))).toMatch(/^Python code\.\nx0 equals 0/);
  });

  it("summarizes longer blocks and maps the summary to the whole block", () => {
    const source = "Intro\n" + longBlock(9) + "\nOutro";
    const st = toSpeakable(source);
    expect(findViolation(st)).toBeNull();
    expect(st.speakable).toBe("Intro\nPython code block, 9 lines, skipped.\nOutro");
    const summary = st.speakable.indexOf("Python");
    const blockStart = source.indexOf("```");
    const blockEnd = source.lastIndexOf("```") + 3;
    expect(toSourceRange(st, summary, summary + 6)).toEqual([blockStart, blockEnd]);
  });

  it("does not count blank lines", () => {
    const source = "```\n" + Array.from({ length: 8 }, (_, i) => `line${i}`).join("\n\n") + "\n```";
    expect(speak(source)).toMatch(/^Code\.\nline0/);
  });

  it("says Code block when there is no language", () => {
    expect(speak(longBlock(9, ""))).toBe("Code block, 9 lines, skipped.");
  });
});

describe("findComment", () => {
  it("finds // and # comments", () => {
    expect(findComment("x = 1 // note")).toEqual({ at: 6, marker: 2 });
    expect(findComment("# install once")).toEqual({ at: 0, marker: 1 });
    expect(findComment("x = 1 #")).toEqual({ at: 6, marker: 1 });
  });

  it("ignores #include, shebangs, a#b, and URLs", () => {
    expect(findComment("#include <stdio.h>")).toBeNull();
    expect(findComment("#!/bin/sh")).toBeNull();
    expect(findComment("a#b")).toBeNull();
    expect(findComment('fetch("https://x.com")')).toBeNull();
  });
});

describe("languageName and lineCount", () => {
  it("names common languages and falls back to speakPart", () => {
    expect(languageName("ts")).toBe("TypeScript");
    expect(languageName("bash")).toBe("Shell");
    expect(languageName("cpp")).toBe("C plus plus");
    expect(languageName("html")).toBe("H T M L");
    expect(languageName("zig")).toBe("zig");
    expect(languageName("plaintext")).toBeNull();
    expect(languageName(null)).toBeNull();
  });

  it("uses the singular for one line", () => {
    expect(lineCount(1)).toBe("1 line");
    expect(lineCount(12)).toBe("12 lines");
  });
});
