import type { Code, Nodes, Parents } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { type CodeRegion, languageTag } from "./blocks";
import type { SpeakableBuilder } from "./builder";
import { speakCodeBlock } from "./code";
import { speakText } from "./markdownText";

const start = (node: Nodes) => node.position?.start.offset ?? 0;
const end = (node: Nodes) => node.position?.end.offset ?? 0;

/** Plain text of a node: the concatenated values of its text-like descendants. */
function plainText(node: Nodes): string {
  if ("value" in node && (node.type === "text" || node.type === "inlineCode")) return node.value;
  if ("children" in node) return node.children.map((child) => plainText(child as Nodes)).join("");
  return "";
}

/** Offset just past the "]" that closes the "[" at `open`, honouring escapes and nesting. */
function closingBracket(source: string, open: number, limit: number): number {
  let depth = 0;
  for (let i = open; i < limit; i++) {
    if (source[i] === "\\") i++;
    else if (source[i] === "[") depth++;
    else if (source[i] === "]" && --depth === 0) return i;
  }
  return limit;
}

/** A Markdown code node as a CodeRegion: fenced (open/close fence lines) or indented (no fences). */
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
  const closing = new RegExp(`^ {0,3}${fence[1][0] === "`" ? "`" : "~"}{${fence[1].length},}[ \\t]*\\r?$`);
  if (lastBreak >= firstLineEnd && closing.test(lastLine)) {
    return { kind: "code", start: s, end: e, lang, open: [s, openEnd], body: [openEnd, lastBreak + 1], close: [lastBreak + 1, e] };
  }
  // Unclosed fence: CommonMark runs it to the end of the document.
  return { kind: "code", start: s, end: e, lang, open: [s, openEnd], body: [openEnd, e], close: null };
}

/** Speak Markdown `source` into `builder`: syntax is silent, structure is announced. */
export function speakMarkdown(builder: SpeakableBuilder, source: string): void {
  const tree = fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  let cursor = 0;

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
  let quoteDepth = 0;
  const text = (from: number, to: number) => {
    gap(from);
    if (quoteDepth === 0) {
      speakText(builder, source, from, to);
      cursor = to;
      return;
    }
    // Inside a quote, a text node's later lines start with ">" markers that aren't part of its value.
    for (let lineStart = from; lineStart < to; ) {
      const newline = source.indexOf("\n", lineStart);
      const lineEnd = newline === -1 || newline >= to ? to : newline + 1;
      const prefix = lineStart === from ? 0 : /^[ \t]*(?:>[ \t]?)*/.exec(source.slice(lineStart, lineEnd))![0].length;
      gap(lineStart + prefix);
      speakText(builder, source, lineStart + prefix, lineEnd);
      cursor = lineStart = lineEnd;
    }
  };
  const children = (node: Parents) => {
    for (const child of node.children) visit(child as Nodes);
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
        const mark = source.indexOf(">", s);
        piece("Quote:", mark, mark + 1);
        quoteDepth++;
        children(node);
        quoteDepth--;
        return;
      }
      case "image":
      case "imageReference": {
        const altEnd = closingBracket(source, s + 1, e);
        if (node.alt) {
          piece("Image:", s, s + 2);
          text(s + 2, altEnd);
        } else {
          piece("Image.", s, s + 2);
        }
        return;
      }
      case "inlineCode": {
        let a = s;
        let b = e;
        while (a < b && source[a] === "`") a++;
        while (b > a && source[b - 1] === "`") b--;
        text(a, b);
        return;
      }
      case "code": {
        gap(s);
        speakCodeBlock(builder, source, codeRegion(source, node));
        cursor = e;
        return;
      }
      case "table":
        piece(`Table, ${node.children.length} ${node.children.length === 1 ? "row" : "rows"}, skipped.`, s, e);
        return;
      case "html":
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
