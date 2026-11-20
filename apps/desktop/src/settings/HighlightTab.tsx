import type { HighlightStyle } from "../tauri";
import { Group, Row } from "../ui/Group";
import { Switch } from "../ui/Switch";
import { HighlightPreview } from "./HighlightPreview";
import type { HighlightTabProps } from "./tabs";

const STYLES: { value: HighlightStyle; label: string }[] = [
  { value: "fill", label: "Fill" },
  { value: "underline", label: "Underline" },
  { value: "outline", label: "Outline" },
];

/** The highlight drawn over the spoken word in the app the text came from. */
export function HighlightTab({ settings, saveHighlight, color, setColor }: HighlightTabProps) {
  const { highlight } = settings;
  const off = !highlight.enabled;
  return (
    <>
      <h2 className="group-title">In the app the text came from</h2>
      <Group>
        <Row label="Highlight the spoken word">
          <Switch label="Highlight the spoken word" checked={highlight.enabled} onChange={(enabled) => saveHighlight({ enabled })} />
        </Row>
        <Row label="Style">
          <select aria-label="Style" value={highlight.style} disabled={off} onChange={(e) => saveHighlight({ style: e.target.value as HighlightStyle })}>
            {STYLES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Colour">
          <input type="color" aria-label="Colour" value={color ?? highlight.color} disabled={off} onChange={(e) => setColor(e.target.value)} />
        </Row>
        <Row label="Show a band over the sentence">
          <Switch
            label="Show a band over the sentence"
            checked={highlight.sentenceBand}
            disabled={off}
            onChange={(sentenceBand) => saveHighlight({ sentenceBand })}
          />
        </Row>
      </Group>
      <h2 className="group-title">Preview</h2>
      <HighlightPreview highlight={{ ...highlight, color: color ?? highlight.color }} />
    </>
  );
}
