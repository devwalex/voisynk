import {
  FILE_EXTENSIONS,
  OPERATOR_NAMES,
  PRONUNCIATIONS,
  speakPart,
  speakTechnical,
  splitName,
} from "./lexicon";
import type { Piece } from "./types";

export interface Detector {
  name: string;
  /** Sticky regex (flag "y"), tried at a word-start position. */
  pattern: RegExp;
  /** Turn the match at absolute offset `start` into pieces. Returning [] rejects the match. */
  split(match: string, start: number): Piece[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OPERATORS = Object.keys(OPERATOR_NAMES).sort((a, b) => b.length - a.length);

/** Words in PRONUNCIATIONS that are also ordinary prose words. */
const PROSE_WORDS = new Set(["id", "shift", "alt"]);

const url: Detector = {
  name: "url",
  // Last char may not be trailing punctuation, so "see https://x.com." keeps its full stop.
  pattern: /https?:\/\/\S*[^\s.,;:!?)\]]/y,
  split(match, start) {
    const scheme = /^https?:\/\/(?:www\.)?/.exec(match)![0];
    return speakTechnical(match.slice(scheme.length), start + scheme.length);
  },
};

const email: Detector = {
  name: "email",
  pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?![\w@])/y,
  split: speakTechnical,
};

const path: Detector = {
  name: "path",
  pattern: /(?:\.{1,2}\/|~\/|\/)?[\w-]+(?:\.[\w-]+)*(?:\/[\w-]+(?:\.[\w-]+)*)+(?![\w/])/y,
  split(match, start) {
    const segments = match.replace(/^(?:\.{1,2}|~)?\//, "").split("/");
    const anchored = /^(?:\.{1,2}\/|~\/|\/)/.test(match);
    const last = segments[segments.length - 1];
    const ext = last.includes(".") ? last.slice(last.lastIndexOf(".") + 1).toLowerCase() : "";
    if (segments.every((s) => /^\d+$/.test(s))) return []; // dates like 10/08/2026
    if (!anchored && segments.length < 3 && !FILE_EXTENSIONS.has(ext)) return []; // and/or, km/h
    return speakTechnical(match, start);
  },
};

const fileName: Detector = {
  name: "fileName",
  pattern: /[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+(?![\w])/y,
  split(match, start) {
    const ext = match.slice(match.lastIndexOf(".") + 1).toLowerCase();
    return FILE_EXTENSIONS.has(ext) ? speakTechnical(match, start) : [];
  },
};

const version: Detector = {
  name: "version",
  pattern: /v?\d+(?:\.\d+)+(?:-[A-Za-z0-9]+)?(?![\w.]?\w)/y,
  split(match, start) {
    const hasV = match.startsWith("v");
    const dash = match.indexOf("-");
    const numbers = (dash === -1 ? match : match.slice(0, dash)).slice(hasV ? 1 : 0);
    if (!hasV && numbers.split(".").length < 3) return []; // 3.14 stays prose
    const pieces: Piece[] = [];
    if (hasV) pieces.push({ sourceStart: start, sourceEnd: start + 1, spoken: "version" });
    for (const m of numbers.matchAll(/\d+|\./g)) {
      const at = start + (hasV ? 1 : 0) + m.index;
      pieces.push({ sourceStart: at, sourceEnd: at + m[0].length, spoken: m[0] === "." ? "point" : m[0] });
    }
    if (dash !== -1) pieces.push(...splitName(match.slice(dash + 1), start + dash + 1));
    return pieces;
  },
};

const dottedName: Detector = {
  name: "dottedName",
  pattern: /[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+(?![\w])/y,
  split(match, start) {
    if (match.split(".").every((part) => part.length === 1)) return []; // e.g., a.m., U.S.
    return speakTechnical(match, start);
  },
};

const flag: Detector = {
  name: "flag",
  pattern: /--?[A-Za-z][A-Za-z0-9-]*(?![\w])/y,
  split(match, start) {
    const dashes = match.startsWith("--") ? 2 : 1;
    const pieces: Piece[] = [];
    for (let i = 0; i < dashes; i++) {
      pieces.push({ sourceStart: start + i, sourceEnd: start + i + 1, spoken: "dash" });
    }
    return [...pieces, ...splitName(match.slice(dashes), start + dashes)];
  },
};

const keyCombo: Detector = {
  name: "keyCombo",
  pattern: /(?:ctrl|cmd|alt|shift|option|meta)(?:\+[A-Za-z0-9]+)+(?![\w])/iy,
  split(match, start) {
    const pieces: Piece[] = [];
    for (const m of match.matchAll(/[A-Za-z0-9]+/g)) {
      const at = start + m.index;
      pieces.push({ sourceStart: at, sourceEnd: at + m[0].length, spoken: speakPart(m[0]) });
    }
    return pieces;
  },
};

const identifier: Detector = {
  name: "identifier",
  pattern: /[A-Za-z_][A-Za-z0-9_]*(?![\w])/y,
  split(match, start) {
    const isCode = match.includes("_") || /[a-z][A-Z]/.test(match) || /[A-Z]{2,}[a-z]{2,}/.test(match);
    return isCode ? splitName(match, start) : [];
  },
};

const operator: Detector = {
  name: "operator",
  pattern: new RegExp(`(?<=\\s)(?:${OPERATORS.map(escape).join("|")})(?=\\s|$)`, "y"),
  split(match, start) {
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken: OPERATOR_NAMES[match] }];
  },
};

const pronounced: Detector = {
  name: "pronounced",
  pattern: /[A-Za-z]+(?![\w])/y,
  split(match, start) {
    const lower = match.toLowerCase();
    if (!PRONUNCIATIONS[lower] || PROSE_WORDS.has(lower)) return [];
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken: PRONUNCIATIONS[lower] }];
  },
};

/** In priority order: the first detector that returns pieces wins. */
export const DETECTORS: readonly Detector[] = [
  url,
  email,
  path,
  fileName,
  version,
  dottedName,
  flag,
  keyCombo,
  identifier,
  operator,
  pronounced,
];
