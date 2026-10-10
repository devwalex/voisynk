/** Text outside fenced code blocks. */
export interface ProseRegion {
  kind: "prose";
  start: number;
  /** Exclusive. */
  end: number;
}

/** A fenced code block, from its opening fence line through its closing fence line. */
export interface CodeRegion {
  kind: "code";
  start: number;
  /** Exclusive. */
  end: number;
  /** First word of the info string, lowercased; null when absent. */
  lang: string | null;
  /** The opening fence line, without its line break. */
  open: [number, number];
  /** Everything between the fence lines, including the line break after `open`. */
  body: [number, number];
  /** The closing fence line, without its line break; null when there is none (indented code). */
  close: [number, number] | null;
}

export type Region = ProseRegion | CodeRegion;

interface Line {
  start: number;
  /** Exclusive; excludes "\n" and a trailing "\r". */
  end: number;
  text: string;
}

const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/** First word of a fence's info string, lowercased, without braces or backticks ("{python}" → "python"). */
export function languageTag(info: string): string | null {
  const word = info.trim().split(/\s+/)[0].toLowerCase().replace(/[{}`]/g, "").replace(/^\./, "");
  return word || null;
}

function splitLines(source: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (;;) {
    const newline = source.indexOf("\n", start);
    const lineBreak = newline === -1 ? source.length : newline;
    const end = lineBreak > start && source[lineBreak - 1] === "\r" ? lineBreak - 1 : lineBreak;
    lines.push({ start, end, text: source.slice(start, end) });
    if (newline === -1) return lines;
    start = newline + 1;
  }
}

/** Index of the line that closes `fence`, searching from line `from`, or -1. */
function findClose(lines: Line[], from: number, fence: string): number {
  for (let j = from; j < lines.length; j++) {
    const close = CLOSE_FENCE.exec(lines[j].text);
    if (close && close[1][0] === fence[0] && close[1].length >= fence.length) return j;
  }
  return -1;
}

/**
 * Split `source` into prose and fenced code regions that tile it in order.
 * An unclosed fence is not a block: it stays prose.
 */
export function splitBlocks(source: string): Region[] {
  const regions: Region[] = [];
  const lines = splitLines(source);
  let proseStart = 0;

  for (let i = 0; i < lines.length; i++) {
    const open = OPEN_FENCE.exec(lines[i].text);
    if (!open) continue;
    const [, fence, info] = open;
    if (fence[0] === "`" && info.includes("`")) continue; // not a fence: inline code like ```x```
    const closeAt = findClose(lines, i + 1, fence);
    if (closeAt === -1) continue; // unclosed: stays prose

    const openLine = lines[i];
    const closeLine = lines[closeAt];
    if (openLine.start > proseStart) regions.push({ kind: "prose", start: proseStart, end: openLine.start });
    regions.push({
      kind: "code",
      start: openLine.start,
      end: closeLine.end,
      lang: languageTag(info),
      open: [openLine.start, openLine.end],
      body: [openLine.end, closeLine.start],
      close: [closeLine.start, closeLine.end],
    });
    proseStart = closeLine.end;
    i = closeAt;
  }

  if (source.length > proseStart) regions.push({ kind: "prose", start: proseStart, end: source.length });
  return regions;
}
