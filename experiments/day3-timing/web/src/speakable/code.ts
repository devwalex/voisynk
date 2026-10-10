import type { CodeRegion } from "./blocks";
import type { SpeakableBuilder } from "./builder";
import { speakPart } from "./lexicon";
import { scanProse } from "./scan";

/** Blocks with more non-blank lines than this are summarized instead of read. */
export const MAX_READ_LINES = 8;

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  ts: "TypeScript", tsx: "TypeScript", typescript: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", javascript: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", python: "Python",
  sh: "Shell", bash: "Shell", zsh: "Shell", shell: "Shell", console: "Shell",
  json: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML",
  html: "H T M L", css: "C S S", sql: "S Q L",
  rust: "Rust", rs: "Rust", go: "Go", java: "Java", c: "C", cpp: "C plus plus", "c++": "C plus plus",
  ruby: "Ruby", rb: "Ruby", diff: "diff",
};

/** Tags that mean "no particular language". */
const NO_LANGUAGE = new Set(["text", "txt", "plaintext"]);

/** Spoken name of a fence's language tag, or null when there is none. */
export function languageName(lang: string | null): string | null {
  if (!lang || NO_LANGUAGE.has(lang)) return null;
  return LANGUAGE_NAMES[lang] ?? speakPart(lang);
}

/** "1 line", "12 lines". */
export function lineCount(n: number): string {
  return `${n} ${n === 1 ? "line" : "lines"}`;
}

/**
 * Where a comment starts in `line`, and its marker length, or null.
 * `//` (not after ":", so URLs survive) or `#` followed by a space, a tab, or the line end.
 */
export function findComment(line: string): { at: number; marker: number } | null {
  for (let i = 0; i < line.length; i++) {
    if (line.startsWith("//", i) && line[i - 1] !== ":") return { at: i, marker: 2 };
    if (line[i] === "#" && (i + 1 === line.length || line[i + 1] === " " || line[i + 1] === "\t")) {
      return { at: i, marker: 1 };
    }
  }
  return null;
}

/** Speak one non-blank code line, source[start, end): code part, then "comment" and its text. */
function speakLine(builder: SpeakableBuilder, source: string, start: number, end: number): void {
  const comment = findComment(source.slice(start, end));
  if (!comment) {
    scanProse(builder, source, start, end);
    return;
  }
  const at = start + comment.at;
  scanProse(builder, source, start, at);
  builder.addPiece("comment", at, at + comment.marker);
  scanProse(builder, source, at + comment.marker, end);
}

/** Read a short block line by line with an announcement, or summarize a long one. */
export function speakCodeBlock(builder: SpeakableBuilder, source: string, region: CodeRegion): void {
  const [bodyStart, bodyEnd] = region.body;
  const parts = source.slice(bodyStart, bodyEnd).split("\n");
  const nonBlank = parts.filter((part) => part.trim()).length;
  const name = languageName(region.lang);
  const label = name ? `${name} code` : "Code";

  if (nonBlank > MAX_READ_LINES) {
    builder.addPiece(`${label} block, ${lineCount(nonBlank)}, skipped.`, region.start, region.end);
    return;
  }

  builder.addPiece(`${label}.`, ...region.open);
  let pos = bodyStart;
  parts.forEach((part, index) => {
    const lineEnd = pos + part.length;
    const textEnd = part.endsWith("\r") ? lineEnd - 1 : lineEnd;
    if (part.trim()) speakLine(builder, source, pos, textEnd);
    else builder.addVerbatim(pos, textEnd);
    builder.addVerbatim(textEnd, index < parts.length - 1 ? lineEnd + 1 : lineEnd); // "\r" and "\n"
    pos = lineEnd + 1;
  });
  builder.addPiece("End of code.", ...region.close);
}
