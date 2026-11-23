import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShortcutField, ShortcutFields } from "./ShortcutFields";

const field = (recording: boolean) =>
  renderToStaticMarkup(
    <ShortcutField label="Read selection" keys="Alt+Space" recording={recording} onStart={() => {}} onStop={() => {}} />,
  );

describe("the shortcut recorder", () => {
  it("shows the keys as key caps with a pencil, and says how to change them on hover", () => {
    const html = field(false);
    expect(html).toContain('title="Click to change"');
    expect(html).toContain("<kbd>⌥</kbd><kbd>Space</kbd>");
    expect(html).toContain('aria-label="Read selection shortcut, ⌥Space. Press to change"');
    expect(html).toContain('class="shortcut-field"');
  });

  it("says Press keys… and Esc while recording", () => {
    const html = field(true);
    expect(html).toContain('class="shortcut-field recording"');
    expect(html).toContain("Press keys…");
    expect(html).toContain("<kbd>Esc</kbd>");
    expect(html).toContain('aria-pressed="true"');
  });

  it("offers ↺ beside a changed shortcut, and says when another app has one, under the group", () => {
    const html = renderToStaticMarkup(
      <ShortcutFields
        shortcuts={{ readSelection: "Control+Alt+R", pickFromScreen: "Alt+Shift+Space" }}
        unavailable={["pickFromScreen"]}
        onChange={() => {}}
        hint
      />,
    );
    expect(html).toContain('title="Back to ⌥Space"');
    expect(html.match(/shortcut-reset/g)).toHaveLength(1);
    expect(html).toContain("⌥⇧Space is used by another app. Click it and choose another shortcut.");
    expect(html).toContain("Click a shortcut, then press the new keys. Esc cancels.");
    expect(html).toContain("Reads the text you selected");
    expect(html).toContain("Drag a box around text on the screen");
  });
});
