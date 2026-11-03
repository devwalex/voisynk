import { describe, expect, it } from "vitest";
import { DETECTORS } from "./detectors";

/** Run one detector at the start of `text`; returns the spoken words, or null if it doesn't apply. */
function run(name: string, text: string): string | null {
  const detector = DETECTORS.find((d) => d.name === name)!;
  detector.pattern.lastIndex = 0;
  const match = detector.pattern.exec(text);
  if (!match) return null;
  const pieces = detector.split(match[0], 0);
  return pieces.length ? pieces.map((p) => p.spoken).join(" ") : null;
}

/** The matched source text, so tests can check where a match ends. */
function matched(name: string, text: string): string | null {
  const detector = DETECTORS.find((d) => d.name === name)!;
  detector.pattern.lastIndex = 0;
  return detector.pattern.exec(text)?.[0] ?? null;
}

describe("detector order", () => {
  it("lists detectors in priority order", () => {
    expect(DETECTORS.map((d) => d.name)).toEqual([
      "url", "email", "ip", "path", "dotfile", "fileName", "version", "dottedName",
      "flag", "keyCombo", "keySymbol", "not", "identifier", "operator", "pronounced",
    ]);
  });
});

describe("url", () => {
  it("drops the scheme and www, and names dots and slashes", () => {
    expect(run("url", "https://www.github.com/voisynk/core")).toBe("github dot com slash voisynk slash core");
    expect(run("url", "https://github.com/voisynk/core/blob/main/README.md")).toBe(
      "github dot com slash voisynk slash core slash blob slash main slash read me dot M D",
    );
  });

  it("excludes trailing punctuation", () => {
    expect(matched("url", "https://x.com/a.")).toBe("https://x.com/a");
    expect(matched("url", "https://x.com),")).toBe("https://x.com");
    expect(matched("url", 'https://x.com"')).toBe("https://x.com");
    expect(matched("url", "https://x.com>")).toBe("https://x.com");
    expect(matched("url", "https://x.com`")).toBe("https://x.com");
  });
});

describe("email", () => {
  it("speaks @ as at", () => {
    expect(run("email", "dev@voisynk.io")).toBe("dev at voisynk dot I O");
  });
});

describe("ip", () => {
  it("speaks dots and the port", () => {
    expect(run("ip", "192.168.1.1")).toBe("192 dot 168 dot 1 dot 1");
    expect(run("ip", "127.0.0.1:8080")).toBe("127 dot 0 dot 0 dot 1 colon 8080");
  });

  it("rejects numbers above 255", () => {
    expect(run("ip", "999.1.1.1")).toBeNull();
  });

  it("leaves four-part versions with a tag to the version detector", () => {
    expect(run("ip", "1.2.3.4-beta")).toBeNull();
    expect(run("version", "1.2.3.4-beta")).toBe("1 point 2 point 3 point 4 beta");
  });
});

describe("path", () => {
  it("speaks slashes and the file name", () => {
    expect(run("path", "src/utils/fetch-user.ts")).toBe("source slash utils slash fetch user dot T S");
    expect(run("path", "docs/README.md")).toBe("docs slash read me dot M D");
    expect(run("path", "./a/b")).toBe("dot slash a slash b");
    expect(run("path", "components/ui/button")).toBe("components slash ui slash button");
    expect(run("path", ".github/workflows/ci.yml")).toBe("dot github slash workflows slash ci dot yaml");
    expect(run("path", "~/.bashrc")).toBe("slash dot bashrc");
  });

  it("leaves short prose slashes and dates alone", () => {
    expect(run("path", "and/or")).toBeNull();
    expect(run("path", "km/h")).toBeNull();
    expect(run("path", "10/08/2026")).toBeNull();
    expect(run("path", "he/she/they")).toBeNull();
    expect(run("path", "Mon/Wed/Fri")).toBeNull();
  });
});

describe("dotfile", () => {
  it("speaks a leading dot", () => {
    expect(run("dotfile", ".env")).toBe("dot env");
    expect(run("dotfile", ".env.local")).toBe("dot env dot local");
  });
});

describe("fileName", () => {
  it("speaks known extensions", () => {
    expect(run("fileName", "users.json")).toBe("users dot json");
    expect(run("fileName", "Node.js")).toBe("node dot J S");
  });

  it("does not include a sentence-ending full stop", () => {
    expect(matched("fileName", "users.json.")).toBe("users.json");
  });

  it("ignores unknown extensions", () => {
    expect(run("fileName", "e.g")).toBeNull();
    expect(run("fileName", "x.price")).toBeNull();
  });

  it("ignores dotted abbreviations that look like extensions", () => {
    expect(run("fileName", "D.C")).toBeNull();
    expect(run("fileName", "A.C")).toBeNull();
  });
});

describe("version", () => {
  it("speaks v as version and dots as point", () => {
    expect(run("version", "v2.3.1-beta")).toBe("version 2 point 3 point 1 beta");
    expect(run("version", "1.2.3")).toBe("1 point 2 point 3");
    expect(run("version", "1.0.0-rc.1")).toBe("1 point 0 point 0 R C dot 1");
  });

  it("leaves two-part numbers to the speech engine", () => {
    expect(run("version", "3.14")).toBeNull();
    expect(run("version", "1.5")).toBeNull();
  });
});

describe("dottedName", () => {
  it("speaks member access", () => {
    expect(run("dottedName", "reader.play")).toBe("reader dot play");
    expect(run("dottedName", "x.price")).toBe("x dot price");
  });

  it("leaves single-letter abbreviations alone", () => {
    expect(run("dottedName", "e.g")).toBeNull();
    expect(run("dottedName", "U.S")).toBeNull();
    expect(run("dottedName", "Ph.D")).toBeNull();
    expect(run("dottedName", "M.Sc")).toBeNull();
  });
});

describe("flag", () => {
  it("speaks each leading dash", () => {
    expect(run("flag", "--save-dev")).toBe("dash dash save dev");
    expect(run("flag", "-v")).toBe("dash v");
  });
});

describe("keyCombo", () => {
  it("speaks modifiers and keys", () => {
    expect(run("keyCombo", "Ctrl+Shift+P")).toBe("control shift P");
  });

  it("needs a modifier first", () => {
    expect(run("keyCombo", "a+b")).toBeNull();
  });
});

describe("not", () => {
  it("speaks a unary ! as not", () => {
    expect(run("not", "!isLooping")).toBe("not");
    expect(run("not", "!(a && b)")).toBe("not");
  });

  it("leaves != and a lone ! alone", () => {
    expect(run("not", "!= b")).toBeNull();
    expect(run("not", "! ")).toBeNull();
  });
});

describe("identifier", () => {
  it("splits code-style names", () => {
    expect(run("identifier", "getUserById")).toBe("get user by I D");
    expect(run("identifier", "user_id")).toBe("user I D");
    expect(run("identifier", "HTTPServer")).toBe("H T T P server");
  });

  it("leaves ordinary words alone", () => {
    expect(run("identifier", "Voisynk")).toBeNull();
    expect(run("identifier", "NASA")).toBeNull();
    expect(run("identifier", "IDs")).toBeNull();
    expect(run("identifier", "McDonald")).toBeNull();
    expect(run("identifier", "DiCaprio")).toBeNull();
    expect(run("identifier", "PhD")).toBeNull();
    expect(run("identifier", "NaN")).toBeNull();
    expect(run("identifier", "iPad")).toBeNull();
  });

  it("still splits short camelCase code and code names that look like surnames", () => {
    expect(run("identifier", "getX")).toBe("get x");
    expect(run("identifier", "byId")).toBe("by I D");
    expect(run("identifier", "OAuth")).toBe("o auth");
  });
});

describe("operator", () => {
  /** Operators need a space before them, so test at offset `i` inside a sentence. */
  const at = (text: string, i: number) => {
    const detector = DETECTORS.find((d) => d.name === "operator")!;
    detector.pattern.lastIndex = i;
    const m = detector.pattern.exec(text);
    return m ? detector.split(m[0], i)[0].spoken : null;
  };

  it("names operators that stand between spaces", () => {
    expect(at("x => y", 2)).toBe("arrow");
    expect(at("a >= 1", 2)).toBe("greater than or equal to");
    expect(at("a === b", 2)).toBe("strictly equals");
    expect(at("in < 2s", 3)).toBe("less than");
    expect(at("type >Reload", 5)).toBeNull();
    expect(at("tool - a", 5)).toBeNull();
  });

  it("names operators between backticked operands", () => {
    expect(at("Set `count` = `limit`", 12)).toBe("equals");
    expect(at("`a` > `b`", 4)).toBe("greater than");
    expect(at("x = .5", 2)).toBe("equals");
  });

  it("ignores list, quote and divider markers", () => {
    expect(at("Items:\n* first", 7)).toBeNull();
    expect(at("Quote:\n> hello", 7)).toBeNull();
    expect(at("* * *", 2)).toBeNull();
  });
});

describe("keySymbol", () => {
  it("names each Mac key symbol in a run", () => {
    expect(run("keySymbol", "⇧⌘P")).toBe("Shift Command");
    expect(run("keySymbol", "⌥⌃")).toBe("Option Control");
    expect(run("keySymbol", "↩⌫⇥⎋")).toBe("Return Delete Tab Escape");
    expect(run("keySymbol", "+")).toBeNull();
  });
});

describe("pronounced", () => {
  it("respells known bare words", () => {
    expect(run("pronounced", "npm")).toBe("N P M");
    expect(run("pronounced", "src")).toBe("source");
  });

  it("leaves ordinary words in the lexicon alone", () => {
    expect(run("pronounced", "Shift")).toBeNull();
    expect(run("pronounced", "Alt")).toBeNull();
  });

  it("spells out id as a word, in any case (Kokoro says it like \"hid\")", () => {
    expect(run("pronounced", "id")).toBe("I D");
    expect(run("pronounced", "ID")).toBe("I D");
    expect(run("pronounced", "Id")).toBe("I D");
    expect(run("pronounced", "idea")).toBeNull();
    expect(run("pronounced", "IDs")).toBeNull();
  });
});
