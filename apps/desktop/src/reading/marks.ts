// How the panel marks the spoken word and its sentence: as the highlight in the app does (the Highlight settings' style
// and colour, at adapters/macos Layer.swift's sizes, as Settings' preview), so the two match. The panel always marks
// the word, even with the highlight in the app off; the band follows its switch.
import type { CSSProperties } from "react";
import type { HighlightSettings } from "../tauri";

/** A box in the text's own coordinates, so it scrolls with the text. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The settings' default, before they've loaded. */
export const DEFAULT_HIGHLIGHT: HighlightSettings = { enabled: true, style: "fill", color: "#ffe066", sentenceBand: true };

/** `range` of `text` without the spaces and line breaks at its ends. A word's range can take in the space before it;
 * at the start of a line, that space is at the end of the line above, and the word would be measured across both. */
export function trimmed(text: string, range: { start: number; end: number }): { start: number; end: number } {
  let { start, end } = range;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { start, end };
}

/** `rect` (on screen) in the coordinates of a text box at `origin` on screen, scrolled by `scroll`. */
export function inText(rect: Box, origin: { left: number; top: number }, scroll: { left: number; top: number }): Box {
  return { left: rect.left - origin.left + scroll.left, top: rect.top - origin.top + scroll.top, width: rect.width, height: rect.height };
}

/** The mark laid behind the word at `box`: a fill at 45 % of the colour, a 3 pt underline, or a 2 pt outline. */
export function wordMark(highlight: HighlightSettings, box: Box): CSSProperties {
  const { color } = highlight;
  switch (highlight.style) {
    case "fill":
      return { ...box, backgroundColor: `${color}73`, borderRadius: 3 };
    case "underline":
      return { ...box, top: box.top + box.height, height: 3, backgroundColor: color, borderRadius: 1.5 };
    case "outline":
      return { ...box, outline: `2px solid ${color}`, outlineOffset: 1, borderRadius: 4 };
  }
}

/** The band laid behind one line of the sentence at `box`, at 12 % of the colour; null when the band is off. */
export function sentenceMark(highlight: HighlightSettings, box: Box): CSSProperties | null {
  return highlight.sentenceBand ? { ...box, backgroundColor: `${highlight.color}1f` } : null;
}

/** `range` of the text node in `box` (its first child), as the page's Range, or null. Never throws. */
export function rangeIn(box: HTMLElement | null, range: { start: number; end: number } | null): Range | null {
  const node = box?.firstChild;
  if (!range || !(node instanceof Text) || range.end > node.length) return null;
  const dom = new Range();
  dom.setStart(node, range.start);
  dom.setEnd(node, range.end);
  return dom;
}

/** The boxes of `range`'s lines, without the empty ones a line break leaves. */
export function lines(range: Range | null): DOMRect[] {
  return range ? Array.from(range.getClientRects()).filter((rect) => rect.width > 0) : [];
}
