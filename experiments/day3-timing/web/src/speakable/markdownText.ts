import { decodeNamedCharacterReference } from "decode-named-character-reference";
import type { SpeakableBuilder } from "./builder";
import { scanProse } from "./scan";

/** Characters a backslash can escape in CommonMark (ASCII punctuation). */
const ESCAPABLE = /[!-/:-@[-`{-~]/;
/** Escaped characters that are only decoration when read aloud. */
const SILENT_ESCAPES = /[*_~`]/;
const ENTITY =/&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/y;

/** Decode an entity like "&amp;", "&#169;" or "&#x1F600;", or null if it isn't a valid one. */
export function decodeEntity(entity: string): string | null {
  const body = entity.slice(1, -1);
  if (body.startsWith("#")) {
    const hex = body[1] === "x" || body[1] === "X";
    const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
    return String.fromCodePoint(code);
  }
  const named = decodeNamedCharacterReference(body);
  return named === false ? null : named;
}

/**
 * Speak Markdown text source[from, to), whose source can differ from its value:
 * a backslash escape's "\" is silent; an entity is spoken as its decoded character (silent when
 * that is whitespace); everything else is scanned as prose.
 */
export function speakText(builder: SpeakableBuilder, source: string, from: number, to: number): void {
  let runStart = from;
  const flush = (end: number) => {
    if (end > runStart) scanProse(builder, source, runStart, end);
  };

  let i = from;
  while (i < to) {
    if (source[i] === "\\" && i + 1 < to && ESCAPABLE.test(source[i + 1])) {
      flush(i);
      // Escaped emphasis and code markers ("\*care\*") are decoration: silent. Any other escaped
      // character is read as plain text.
      runStart = SILENT_ESCAPES.test(source[i + 1]) ? i + 2 : i + 1;
      i += 2;
      continue;
    }
    if (source[i] === "&") {
      ENTITY.lastIndex = i;
      const match = ENTITY.exec(source);
      const decoded = match && i + match[0].length <= to ? decodeEntity(match[0]) : null;
      if (match && decoded !== null) {
        flush(i);
        const end = i + match[0].length;
        if (decoded.trim()) builder.addPiece(decoded, i, end);
        runStart = i = end;
        continue;
      }
    }
    i++;
  }
  flush(to);
}
