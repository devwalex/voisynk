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
        "comment: sum prices",
        "const total equals items dot reduce ((sum, x) arrow sum plus x dot price, 0);",
        "End of code.",
      ].join("\n"),
    );
  });

  it("reads a trailing comment after the code on the same line", () => {
    expect(speak("```py\nretries = 3  # try a few times\n```")).toBe(
      "Python code.\nretries equals 3  comment: try a few times\nEnd of code.",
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

describe("language-aware comments", () => {
  it("does not treat // as a comment in Python or shell", () => {
    expect(speak("```python\nmid = (lo + hi) // 2\n```")).not.toMatch(/comment/);
    expect(speak("```sh\necho ${PATH//:/ }\n```")).not.toMatch(/comment/);
  });

  it("does not treat # as a comment in JavaScript, or $# as one in shell", () => {
    expect(speak("```js\nconst x = a # b\n```")).not.toMatch(/comment/);
    expect(speak("```sh\necho $#\n```")).not.toMatch(/comment/);
  });

  it("has no line comments in HTML or CSS", () => {
    expect(speak('```html\n<a href="//x.com">x</a>\n```')).not.toMatch(/comment/);
    expect(speak("```css\na { color: #fff; }\n```")).not.toMatch(/comment/);
  });

  it("still finds the right markers per language", () => {
    expect(speak("```py\n# note\n```")).toBe("Python code.\ncomment: note\nEnd of code.");
    expect(speak("```go\nx := 1 // note\n```")).toMatch(/comment: note/);
  });

  it("puts a space before a comment glued to code", () => {
    expect(speak("```js\nfoo();// note\n```")).toBe("JavaScript code.\nfoo(); comment: note\nEnd of code.");
  });

  it("keeps a URL whole when a comment follows it", () => {
    expect(speak("```python\nsee https://example.com/# section\n```")).toBe(
      "Python code.\nsee example dot com slash comment: section\nEnd of code.",
    );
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

  it("summarizes a short block that is very wide", () => {
    const source = "```js\n" + "var a=1;".repeat(100) + "\n```";
    expect(speak(source)).toBe("JavaScript code block, 1 line, skipped.");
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
    expect(languageName("c#")).toBe("C sharp");
    expect(languageName("php")).toBe("P H P");
    expect(languageName("123")).toBeNull();
    expect(languageName("plaintext")).toBeNull();
    expect(languageName(null)).toBeNull();
  });

  it("uses the singular for one line", () => {
    expect(lineCount(1)).toBe("1 line");
    expect(lineCount(12)).toBe("12 lines");
  });
});
