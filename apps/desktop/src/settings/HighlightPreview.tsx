import type { HighlightSettings } from "../tauri";
import { bandStyle, wordStyle } from "./preview";

/** One line, "Voisynk reads each word aloud.", with "reads" highlighted as the settings say, changing as they do. */
export function HighlightPreview({ highlight }: { highlight: HighlightSettings }) {
  return (
    <p className="highlight-preview">
      <span style={bandStyle(highlight) ?? undefined}>
        Voisynk <span style={wordStyle(highlight) ?? undefined}>reads</span> each word aloud.
      </span>
    </p>
  );
}
