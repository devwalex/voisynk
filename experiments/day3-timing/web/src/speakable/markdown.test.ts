import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { findViolation } from "./invariants";
import { toSourceRange } from "./map";
import type { SpeakableText } from "./types";

const INPUTS = new URL("../../../inputs/", import.meta.url);
const input = (name: string) => readFileSync(new URL(name, INPUTS), "utf8").trim();

function md(source: string): SpeakableText {
  const st = toSpeakable(source, { format: "markdown" });
  expect(findViolation(st)).toBeNull();
  return st;
}
const speak = (source: string) => md(source).speakable;

/** Source text highlighted while the first occurrence of `word` is spoken. */
function highlighted(st: SpeakableText, word: string): string {
  const at = st.speakable.indexOf(word);
  const range = toSourceRange(st, at, at + word.length);
  return range ? st.source.slice(range[0], range[1]) : "";
}

describe("headings", () => {
  it("announces ATX headings and maps the announcement to the hashes", () => {
    const st = md("## Install now");
    expect(st.speakable).toBe("Heading: Install now");
    expect(highlighted(st, "Heading:")).toBe("##");
  });

  it("speaks a setext heading as one piece over its text", () => {
    const st = md("Install now\n---\n\nNext.");
    expect(st.speakable).toBe("Heading: Install now\n\n\nNext.");
    expect(highlighted(st, "Heading:")).toBe("Install now");
  });
});

describe("inline formatting and links", () => {
  it("silences emphasis markers", () => {
    expect(speak("Run **npm install** and _wait_ ~~now~~.")).toBe("Run N P M install and wait now.");
  });

  it("reads link text and silences the URL and title", () => {
    expect(speak('See [the docs](https://x.com "Docs") and [the FAQ][faq].\n\n[faq]: https://x.com/faq')).toBe(
      "See the docs  and the FAQ.\n\n ", // whitespace around silent syntax is kept
    );
  });

  it("reads bare URLs with the URL detector", () => {
    expect(speak("Visit https://voisynk.dev today.")).toBe("Visit voisynk dot dev today.");
  });

  it("reads inline code without backticks", () => {
    expect(speak("Run `npm test` first.")).toBe("Run N P M test first.");
  });

  it("announces images with their alt text", () => {
    const st = md("![build diagram](a.png) and ![](b.png)");
    expect(st.speakable).toBe("Image: build diagram and Image.");
    expect(highlighted(st, "Image:")).toBe("![");
  });
});

describe("lists", () => {
  it("silences bullet markers", () => {
    expect(speak("- one\n- two")).toBe(" one\n two");
  });

  it("speaks ordered list numbers from the list start", () => {
    const st = md("3. one\n4. two");
    expect(st.speakable).toBe("3. one\n4. two");
    expect(highlighted(st, "4.")).toBe("4.");
  });

  it("numbers items by position even when the source repeats 1.", () => {
    expect(speak("1. one\n1. two\n1. three")).toBe("1. one\n2. two\n3. three");
  });

  it("announces task states and maps them to the boxes", () => {
    const st = md("- [x] tests\n- [ ] docs");
    expect(st.speakable).toBe(" Done: tests\n To do: docs");
    expect(highlighted(st, "To do:")).toBe("[ ]");
  });
});

describe("blocks", () => {
  it("announces quotes and silences later markers", () => {
    const st = md("> first line\n> second line");
    expect(st.speakable).toBe("Quote: first line\n second line");
    expect(highlighted(st, "Quote:")).toBe(">");
  });

  it("silences horizontal rules and HTML tags but reads text between inline tags", () => {
    expect(speak("Above\n\n---\n\nPress <kbd>Esc</kbd> now.")).toBe("Above\n\n\n\nPress Esc now.");
  });

  it("speaks fenced code blocks like plain text mode", () => {
    expect(speak("Run:\n\n```sh\n# go\nnpm start\n```")).toBe(
      "Run:\n\nShell code.\ncomment: go\nN P M start\nEnd of code.",
    );
  });

  it("speaks indented code with an announcement and no closing", () => {
    const st = md("Example:\n\n    x = 1\n    y = 2");
    expect(st.speakable).toBe("Example:\n\nCode. x equals 1\n    y equals 2");
    expect(highlighted(st, "Code.")).toBe("    ");
  });

  it("summarizes tables over the whole table", () => {
    const source = "| A | B |\n|---|---|\n| 1 | 2 |";
    const st = md(source);
    expect(st.speakable).toBe("Table, 2 rows, skipped.");
    expect(highlighted(st, "Table")).toBe(source);
  });
});

describe("nesting and modes", () => {
  it("composes rules inside each other", () => {
    expect(speak("> - read [the **docs**](https://x.com)")).toBe("Quote:  read the docs");
  });

  it("leaves text mode unchanged by default", () => {
    expect(toSpeakable("# Not a heading").speakable).toBe("# Not a heading");
  });

  it("reads Markdown-free prose the same in both modes", () => {
    for (const name of ["hello.txt", "long.txt"]) {
      expect(speak(input(name))).toBe(toSpeakable(input(name)).speakable);
    }
  });
});
