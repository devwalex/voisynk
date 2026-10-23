import type { CodeRegion } from "./blocks";
import type { SpeakableBuilder } from "./builder";
import { lookup, speakPart } from "./lexicon";
import { scanProse } from "./scan";

/** Blocks with more non-blank lines than this are summarized instead of read. */
export const MAX_READ_LINES = 8;
/** Blocks with more non-whitespace characters than this (minified code, data) are summarized too. */
export const MAX_READ_CHARS = 600;

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  ts: "TypeScript", tsx: "TypeScript", typescript: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", javascript: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", python: "Python",
  sh: "Shell", bash: "Shell", zsh: "Shell", shell: "Shell", console: "Shell",
  json: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML",
  html: "H T M L", css: "C S S", sql: "S Q L",
  rust: "Rust", rs: "Rust", go: "Go", java: "Java", c: "C", cpp: "C plus plus", "c++": "C plus plus",
  ruby: "Ruby", rb: "Ruby", diff: "diff",
  cs: "C sharp", csharp: "C sharp", "c#": "C sharp", kotlin: "Kotlin", kt: "Kotlin", swift: "Swift",
  php: "P H P", md: "Markdown", markdown: "Markdown", xml: "X M L", dockerfile: "Dockerfile",
};

/** Which line-comment markers a language uses. */
export interface CommentMarkers {
  slash: boolean;
  hash: boolean;
}

const HASH_COMMENTS = new Set([
  "py", "python", "sh", "bash", "zsh", "shell", "console", "yaml", "yml", "toml", "rb", "ruby", "r",
  "perl", "make", "makefile", "dockerfile",
]);
const SLASH_COMMENTS = new Set([
  "ts", "tsx", "typescript", "js", "jsx", "javascript", "mjs", "cjs", "go", "rust", "rs", "java", "c",
  "cpp", "c++", "cs", "csharp", "c#", "swift", "kotlin", "kt", "php", "scss", "jsonc",
]);
const NO_COMMENTS = new Set(["css", "html", "xml", "json", "md", "markdown", "diff", "text", "txt", "plaintext"]);

/** Comment markers for a fence language; both when the language is unknown or missing. */
export function commentMarkers(lang: string | null): CommentMarkers {
  if (lang && HASH_COMMENTS.has(lang)) return { slash: false, hash: true };
  if (lang && SLASH_COMMENTS.has(lang)) return { slash: true, hash: false };
  if (lang && NO_COMMENTS.has(lang)) return { slash: false, hash: false };
  return { slash: true, hash: true };
}

/** Tags that mean "no particular language". */
const NO_LANGUAGE = new Set(["text", "txt", "plaintext"]);

/** Spoken name of a fence's language tag, or null when there is none. */
export function languageName(lang: string | null): string | null {
  if (!lang || NO_LANGUAGE.has(lang) || !/[a-z]/.test(lang)) return null;
  return lookup(LANGUAGE_NAMES, lang) ?? speakPart(lang);
}

/** "1 line", "12 lines". */
export function lineCount(n: number): string {
  return `${n} ${n === 1 ? "line" : "lines"}`;
}

/**
 * Where a comment starts in `line`, and its marker length, or null.
 * `//` (not after ":", so URLs survive) or `#` followed by a space, a tab, or the line end
 * (not after "$", so shell's `$#` survives), limited to the markers the language uses.
 */
export function findComment(
  line: string,
  markers: CommentMarkers = { slash: true, hash: true },
): { at: number; marker: number } | null {
  for (let i = 0; i < line.length; i++) {
    if (markers.slash && line.startsWith("//", i) && line[i - 1] !== ":") return { at: i, marker: 2 };
    const hashEnds = i + 1 === line.length || line[i + 1] === " " || line[i + 1] === "\t";
    if (markers.hash && line[i] === "#" && line[i - 1] !== "$" && hashEnds) return { at: i, marker: 1 };
  }
  return null;
}

/** Speak one non-blank code line, source[start, end): code part, then "comment:" and its text. */
function speakLine(
  builder: SpeakableBuilder,
  source: string,
  start: number,
  end: number,
  markers: CommentMarkers,
): void {
  const comment = findComment(source.slice(start, end), markers);
  if (!comment) {
    scanProse(builder, source, start, end, { bullets: false });
    return;
  }
  const at = start + comment.at;
  scanProse(builder, source, start, at, { bullets: false });
  builder.addPiece("comment:", at, at + comment.marker, at > start);
  scanProse(builder, source, at + comment.marker, end, { bullets: false });
}

/** Keep the whitespace of source[start, end) and silence everything else (a container prefix). */
function silencePrefix(builder: SpeakableBuilder, source: string, start: number, end: number): void {
  for (const run of source.slice(start, end).matchAll(/\s+/g)) {
    builder.addVerbatim(start + run.index, start + run.index + run[0].length);
  }
}

/**
 * Read a short block line by line with an announcement, or summarize a long one.
 * `linePrefix` gives the length of a container prefix to silence on each line (e.g. "> " in a
 * Markdown quote); it defaults to none.
 */
export function speakCodeBlock(
  builder: SpeakableBuilder,
  source: string,
  region: CodeRegion,
  linePrefix: (line: string) => number = () => 0,
): void {
  const [bodyStart, bodyEnd] = region.body;
  const parts = source.slice(bodyStart, bodyEnd).split("\n");
  const contents = parts.map((part) => part.slice(linePrefix(part)));
  const nonBlank = contents.filter((content) => content.trim()).length;
  const visibleChars = contents.join("").replace(/\s/g, "").length;
  const name = languageName(region.lang);
  const label = name ? `${name} code` : "Code";

  if (nonBlank > MAX_READ_LINES || visibleChars > MAX_READ_CHARS) {
    builder.addPiece(`${label} block, ${lineCount(nonBlank)}, skipped.`, region.start, region.end);
    return;
  }

  const markers = commentMarkers(region.lang);
  builder.addPiece(`${label}.`, ...region.open);
  let pos = bodyStart;
  parts.forEach((part, index) => {
    const lineEnd = pos + part.length;
    const textEnd = part.endsWith("\r") ? lineEnd - 1 : lineEnd;
    const contentStart = Math.min(pos + linePrefix(part), textEnd);
    silencePrefix(builder, source, pos, contentStart);
    if (contents[index].trim()) speakLine(builder, source, contentStart, textEnd, markers);
    else builder.addVerbatim(contentStart, textEnd);
    builder.addVerbatim(textEnd, index < parts.length - 1 ? lineEnd + 1 : lineEnd); // "\r" and "\n"
    pos = lineEnd + 1;
  });
  if (region.close) builder.addPiece("End of code.", ...region.close);
}
