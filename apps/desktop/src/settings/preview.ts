// The Highlight tab's preview: the spoken word and its sentence drawn as the helper draws them over the app's text
// (adapters/macos Layer.swift): a fill at 45 % of the colour, a 3 pt underline, or a 2 pt outline; the band at 12 %.
import type { CSSProperties } from "react";
import type { HighlightSettings } from "../tauri";

/** The word's style, or null when the highlight is off. */
export function wordStyle(highlight: HighlightSettings): CSSProperties | null {
  if (!highlight.enabled) return null;
  switch (highlight.style) {
    case "fill":
      return { backgroundColor: `${highlight.color}73`, borderRadius: 3 };
    case "underline":
      return { textDecorationLine: "underline", textDecorationColor: highlight.color, textDecorationThickness: 3, textUnderlineOffset: 3 };
    case "outline":
      return { outline: `2px solid ${highlight.color}`, outlineOffset: 1, borderRadius: 4 };
  }
}

/** The sentence band's style, or null when there's no band. */
export function bandStyle(highlight: HighlightSettings): CSSProperties | null {
  return highlight.enabled && highlight.sentenceBand ? { backgroundColor: `${highlight.color}1f` } : null;
}
