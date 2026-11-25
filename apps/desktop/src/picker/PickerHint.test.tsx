import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PickerHint } from "./PickerHint";

describe("the picker's hint", () => {
  it("says what to do with Esc as a key, and to keep the page still on a softer second line", () => {
    const html = renderToStaticMarkup(<PickerHint />);
    expect(html).toContain("Drag a box around the text to read");
    expect(html).toContain("<kbd>Esc</kbd> to cancel");
    expect(html).toMatch(/class="picker-hint-note">.*Keep the page still while it&#x27;s read: the highlight stops if it scrolls or moves/);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2); // one icon a line
  });
});
