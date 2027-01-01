import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseChangelog } from "../src/lib/changelog";

const sample = `# Changelog

What's new in each version.

## 0.2.0 · 5 February 2027

- Faster first word.

## 0.1.10

## 0.1.2

- A fix.

## 0.1.0 · 5 January 2027

- Read any text aloud.
- Updates install themselves.
`;

describe("parseChangelog", () => {
  it("makes one release per version, newest first, skipping empty ones", () => {
    expect(parseChangelog(sample).map((r) => r.version)).toEqual(["0.2.0", "0.1.2", "0.1.0"]);
  });

  it("reads a date after the version, or none", () => {
    const [a, b, c] = parseChangelog(sample);
    expect(a.date).toBe("5 February 2027");
    expect(b.date).toBeNull();
    expect(c.date).toBe("5 January 2027");
  });

  it("keeps the section's Markdown, without the heading or the text above the first version", () => {
    const last = parseChangelog(sample).at(-1)!;
    expect(last.body).toBe("- Read any text aloud.\n- Updates install themselves.");
    expect(parseChangelog(sample).some((r) => r.body.includes("What's new"))).toBe(false);
  });

  it("orders by version number, not text", () => {
    const md = "## 0.1.9\n\n- a\n\n## 0.1.10\n\n- b\n";
    expect(parseChangelog(md).map((r) => r.version)).toEqual(["0.1.10", "0.1.9"]);
  });

  it("reads any text after the version as the date, like the release script", () => {
    const r = parseChangelog("## 0.1.1 - 6 Jan 2027\n\n- b\n\n## 0.1.0\n\n- a\n");
    expect(r.map((x) => x.version)).toEqual(["0.1.1", "0.1.0"]);
    expect(r[0].date).toBe("6 Jan 2027");
    expect(parseChangelog("## 0.1.2 — 7 Jan\n\n- c\n")[0].date).toBe("7 Jan");
  });

  it("reads CRLF files without stray carriage returns", () => {
    const r = parseChangelog("## 0.1.0 · 5 Jan\r\n\r\n- a\r\n- b\r\n");
    expect(r[0].body).toBe("- a\n- b");
    expect(r[0].date).toBe("5 Jan");
  });

  it("reads the repo's CHANGELOG.md", () => {
    const real = readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8");
    expect(parseChangelog(real).map((r) => r.version)).toContain("0.1.0");
  });
});
