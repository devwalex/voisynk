import type { Code, Nodes, Parents } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { type CodeRegion, languageTag } from "./blocks";
import type { SpeakableBuilder } from "./builder";
import { speakCodeBlock } from "./code";
import { speakText } from "./markdownText";
import { scanProse } from "./scan";

const start = (node: Nodes) => node.position?.start.offset ?? 0;
const end = (node: Nodes) => node.position?.end.offset ?? 0;

/** Container prefix at the start of a line inside a quote: indentation and ">" markers. */
const QUOTE_PREFIX = /^[ \t]*(?:>[ \t]?)*/;
const quotePrefix = (line: string) => QUOTE_PREFIX.exec(line)![0].length;

/** YAML front matter at the very start of the document. */
const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** GitHub alerts: "> [!NOTE]" at the start of a quote. */
const ALERT = /^\[!(note|tip|important|warning|caution)\]/i;

/** Inline or block HTML tags after which the next word starts a new word. */
const BREAK_TAG = /^<\/?(?:br|p|div|hr|li|tr|td|th|h[1-6]|details|summary|ul|ol|table|blockquote|section)\b/i;
/** Parts of an HTML node: comments, tags, or text between them. */
const HTML_PART = /<!--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|[^<]+|</g;

/** Plain text of a node: the concatenated values of its text-like descendants and image alts. */
function plainText(node: Nodes): string {
  if ("value" in node && (node.type === "text" || node.type === "inlineCode")) return node.value;
  if (node.type === "image" || node.type === "imageReference") return node.alt ?? "";
  if ("children" in node) return node.children.map((child) => plainText(child as Nodes)).join("");
  return "";
}

/** Offset of the "]" that closes the "[" at `open`, honouring escapes and nesting. */
function closingBracket(source: string, open: number, limit: number): number {
  let depth = 0;
  for (let i = open; i < limit; i++) {
    if (source[i] === "\\") i++;
    else if (source[i] === "[") depth++;
    else if (source[i] === "]" && --depth === 0) return i;
  }
  return limit;
}

/**
 * A Markdown code node as a CodeRegion: fenced (open/close fence lines) or indented (no fences).
 * Inside containers (quotes, list items) lines carry prefixes, which are stripped before the
 * closing fence is recognised.
 */
function codeRegion(source: string, node: Code): CodeRegion {
  const s = start(node);
  const e = end(node);
  const newline = source.indexOf("\n", s);
  const firstLineEnd = newline === -1 || newline > e ? e : newline;
  const firstLine = source.slice(s, firstLineEnd);
  const lang = languageTag(node.lang ?? "");

  const fence = /^ {0,3}(`{3,}|~{3,})/.exec(firstLine);
  if (!fence) {
    // Indented code: announce on the first line's indentation; there is no closing line.
    const indent = /^(?: {4}|\t)/.exec(firstLine)?.[0].length ?? 0;
    return { kind: "code", start: s, end: e, lang: null, open: [s, s + indent], body: [s + indent, e], close: null };
  }

  const openEnd = firstLine.endsWith("\r") ? firstLineEnd - 1 : firstLineEnd;
  const lastBreak = source.lastIndexOf("\n", e - 1);
  const lastLine = lastBreak >= firstLineEnd ? source.slice(lastBreak + 1, e) : "";
  const fenceChar = fence[1][0] === "`" ? "`" : "~";
  const closing = new RegExp(`^${fenceChar}{${fence[1].length},}[ \\t]*\\r?$`);
  if (lastBreak >= firstLineEnd && closing.test(lastLine.slice(quotePrefix(lastLine)))) {
    return { kind: "code", start: s, end: e, lang, open: [s, openEnd], body: [openEnd, lastBreak + 1], close: [lastBreak + 1, e] };
  }
  // Unclosed fence: CommonMark runs it to the end of the container or document.
  return { kind: "code", start: s, end: e, lang, open: [s, openEnd], body: [openEnd, e], close: null };
}

/** Speak Markdown `source` into `builder`: syntax is silent, structure is announced. */
export function speakMarkdown(builder: SpeakableBuilder, source: string): void {
  // Parse with front matter blanked to spaces: offsets stay the same, and the gap rule then
  // silences the original front matter characters.
  const frontMatter = FRONT_MATTER.exec(source)?.[0] ?? "";
  const parsed = frontMatter.replace(/[^\r\n]/g, " ") + source.slice(frontMatter.length);
  const tree = fromMarkdown(parsed, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  let cursor = 0;
  let quoteDepth = 0;

  /** Source up to `to` that no rule claimed: whitespace is kept, everything else is silent. */
  const gap = (to: number) => {
    if (to <= cursor) return;
    for (const run of source.slice(cursor, to).matchAll(/\s+/g)) {
      builder.addVerbatim(cursor + run.index, cursor + run.index + run[0].length);
    }
    cursor = to;
  };
  const piece = (spoken: string, from: number, to: number) => {
    gap(from);
    builder.addPiece(spoken, from, to);
    cursor = to;
  };
  /**
   * Speak source[from, to) as text. Inside a quote, later lines' ">" prefixes are silent.
   * `literal` (inline code) skips escape and entity handling.
   */
  const text = (from: number, to: number, literal = false) => {
    from = Math.max(from, cursor);
    gap(from);
    const speak = literal ? scanProse : speakText;
    for (let lineStart = from; lineStart < to; ) {
      const newline = quoteDepth === 0 ? -1 : source.indexOf("\n", lineStart);
      const lineEnd = newline === -1 || newline >= to ? to : newline + 1;
      const prefix = lineStart === from ? 0 : quotePrefix(source.slice(lineStart, lineEnd));
      gap(lineStart + prefix);
      speak(builder, source, lineStart + prefix, lineEnd);
      cursor = lineStart = lineEnd;
    }
  };
  /** Alt text of an image: emphasis and code markers are silent, the rest is text. */
  const altText = (from: number, to: number) => {
    for (const part of source.slice(from, to).matchAll(/[*_~`]+|[^*_~`]+/g)) {
      if (!/^[*_~`]/.test(part[0])) text(from + part.index, from + part.index + part[0].length);
    }
  };
  const children = (node: Parents) => {
    for (const child of node.children) visit(child as Nodes);
  };
  /** Start a new word after an element that ends right before more text ("[a](x)[b](y)"). */
  const separateIfGlued = (at: number) => {
    if (/[\p{L}\p{N}[!]/u.test(source[at] ?? "")) builder.separateNext();
  };
  /** Ordered-list number of each list item, keyed by node. */
  const numbers = new Map<Nodes, number>();

  function visit(node: Nodes): void {
    const s = start(node);
    const e = end(node);
    switch (node.type) {
      case "text":
        text(s, e);
        return;
      case "heading": {
        const atx = /^ {0,3}(#{1,6})/.exec(source.slice(s, e));
        if (atx) {
          const hashes = s + atx[0].length - atx[1].length;
          piece("Heading:", hashes, hashes + atx[1].length);
          children(node);
        } else {
          // Setext: the underline follows the text, so speak the whole heading as one piece.
          const lineEnd = source.lastIndexOf("\n", e - 1);
          piece(`Heading: ${plainText(node).trim()}`, s, lineEnd > s ? lineEnd : e);
        }
        return;
      }
      case "list":
        if (node.ordered) node.children.forEach((item, index) => numbers.set(item, (node.start ?? 1) + index));
        children(node);
        return;
      case "listItem": {
        const number = numbers.get(node);
        const marker = /^\d{1,9}[.)]/.exec(source.slice(s, e));
        if (number !== undefined && marker) piece(`${number}.`, s, s + marker[0].length);
        if (node.checked !== null && node.checked !== undefined) {
          const box = source.indexOf("[", Math.max(cursor, s));
          piece(node.checked ? "Done:" : "To do:", box, box + 3);
        }
        children(node);
        return;
      }
      case "blockquote": {
        const first = node.children[0];
        const firstText = first?.type === "paragraph" ? first.children[0] : undefined;
        const alert = firstText?.type === "text" ? ALERT.exec(source.slice(start(firstText), end(firstText))) : null;
        if (alert && firstText) {
          const type = alert[1].toLowerCase();
          piece(`${type[0].toUpperCase()}${type.slice(1)}:`, start(firstText), start(firstText) + alert[0].length);
        } else {
          const mark = source.indexOf(">", s);
          piece("Quote:", mark, mark + 1);
        }
        quoteDepth++;
        children(node);
        quoteDepth--;
        return;
      }
      case "link":
      case "linkReference":
        children(node);
        separateIfGlued(e);
        return;
      case "image":
      case "imageReference": {
        const altEnd = closingBracket(source, s + 1, e);
        if (node.alt) {
          piece("Image:", s, s + 2);
          altText(s + 2, altEnd);
        } else {
          piece("Image.", s, s + 2);
        }
        separateIfGlued(e);
        return;
      }
      case "inlineCode": {
        let a = s;
        let b = e;
        while (a < b && source[a] === "`") a++;
        while (b > a && source[b - 1] === "`") b--;
        text(a, b, true);
        return;
      }
      case "code": {
        gap(s);
        speakCodeBlock(builder, source, codeRegion(source, node), quoteDepth > 0 ? quotePrefix : undefined);
        cursor = e;
        return;
      }
      case "table":
        piece(`Table, ${node.children.length} ${node.children.length === 1 ? "row" : "rows"}, skipped.`, s, e);
        return;
      case "html":
        // Tags and comments are silent; text between them (e.g. "<h1>My Project</h1>") is read.
        for (const part of source.slice(s, e).matchAll(HTML_PART)) {
          const from = s + part.index;
          const to = from + part[0].length;
          if (part[0].startsWith("<!--") || /^<\/?[A-Za-z]/.test(part[0])) {
            if (BREAK_TAG.test(part[0])) {
              gap(to);
              builder.separateNext();
            }
          } else if (part[0].trim()) {
            text(from, to);
          }
        }
        return;
      case "thematicBreak":
      case "definition":
      case "footnoteReference":
      case "break":
        return; // silent; any whitespace inside is kept by the next gap
      default:
        if ("children" in node) children(node);
    }
  }

  visit(tree);
  gap(source.length);
}
