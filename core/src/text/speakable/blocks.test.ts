import { describe, expect, it } from "vitest";
import { splitBlocks, type Region } from "./blocks";

/** Regions must cover the whole source in order, with no gaps or overlaps. */
function expectTiles(source: string, regions: Region[]) {
  let pos = 0;
  for (const region of regions) {
    expect(region.start).toBe(pos);
    expect(region.end).toBeGreaterThan(region.start);
    pos = region.end;
  }
  expect(pos).toBe(source.length);
}

const kinds = (source: string) => splitBlocks(source).map((r) => r.kind);

describe("splitBlocks", () => {
  it("returns one prose region for text without fences, and none for empty text", () => {
    expect(splitBlocks("Just prose.\nMore prose.")).toEqual([{ kind: "prose", start: 0, end: 23 }]);
    expect(splitBlocks("")).toEqual([]);
  });

  it("finds a fenced block with its language and fence ranges", () => {
    const source = "Intro:\n```ts\nconst a = 1;\n```\nOutro.";
    const regions = splitBlocks(source);
    expect(regions).toEqual([
      { kind: "prose", start: 0, end: 7 },
      { kind: "code", start: 7, end: 29, lang: "ts", open: [7, 12], body: [12, 26], close: [26, 29] },
      { kind: "prose", start: 29, end: 36 },
    ]);
    expectTiles(source, regions);
    expect(source.slice(7, 12)).toBe("```ts");
    expect(source.slice(26, 29)).toBe("```");
  });

  it("reads the language from the first word of the info string, lowercased", () => {
    const [block] = splitBlocks("```Python title=x\npass\n```");
    expect(block).toMatchObject({ kind: "code", lang: "python" });
    const [braced] = splitBlocks("```{python}\npass\n```");
    expect(braced).toMatchObject({ kind: "code", lang: "python" });
    const [plain] = splitBlocks("```\npass\n```");
    expect(plain).toMatchObject({ kind: "code", lang: null });
  });

  it("supports ~~~ fences and longer closing fences, but not shorter ones", () => {
    expect(kinds("~~~\ncode\n~~~")).toEqual(["code"]);
    expect(kinds("```\ncode\n`````")).toEqual(["code"]);
    expect(kinds("````\ncode\n```\nmore\n````")).toEqual(["code"]);
    expect(kinds("```\ncode\n~~~")).toEqual(["prose"]);
  });

  it("allows up to 3 spaces of indentation on fences, not 4", () => {
    expect(kinds("   ```\ncode\n   ```")).toEqual(["code"]);
    expect(kinds("    ```\ncode\n    ```")).toEqual(["prose"]);
  });

  it("leaves an unclosed fence as prose", () => {
    const source = "Before\n```ts\nconst a = 1;\nAfter";
    expect(splitBlocks(source)).toEqual([{ kind: "prose", start: 0, end: source.length }]);
  });

  it("does not treat inline triple backticks as a fence", () => {
    expect(kinds("```not a fence```\nprose")).toEqual(["prose"]);
  });

  it("finds two blocks with prose between them", () => {
    const source = "A\n```\nx\n```\nB\n```py\ny\n```\nC";
    const regions = splitBlocks(source);
    expect(regions.map((r) => r.kind)).toEqual(["prose", "code", "prose", "code", "prose"]);
    expectTiles(source, regions);
  });

  it("handles a block at the very start and end, and CRLF line breaks", () => {
    const source = "```\nx\n```";
    expect(splitBlocks(source)).toEqual([
      { kind: "code", start: 0, end: 9, lang: null, open: [0, 3], body: [3, 6], close: [6, 9] },
    ]);
    const crlf = "A\r\n```\r\nx\r\n```\r\nB";
    const regions = splitBlocks(crlf);
    expect(regions.map((r) => r.kind)).toEqual(["prose", "code", "prose"]);
    expectTiles(crlf, regions);
  });
});
