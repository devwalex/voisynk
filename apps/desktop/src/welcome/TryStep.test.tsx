import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EngineStatus } from "../tauri";
import { DEFAULT_HIGHLIGHT } from "../reading/marks";
import { TryStep } from "./TryStep";
import { NO_MARKS, SAMPLE } from "./tryIt";

const ready = { state: "ready" } as EngineStatus;

describe("TryStep", () => {
  it("asks for the shortcut when it works", () => {
    const html = renderToStaticMarkup(<TryStep engine={ready} shortcut="Alt+Space" taken={false} readings={0} highlight={DEFAULT_HIGHLIGHT} marks={NO_MARKS} />);
    expect(html).toContain("then press");
    expect(html).toContain("<kbd>⌥</kbd><kbd>Space</kbd>");
  });

  it("says another app has the keys, and doesn't ask for them", () => {
    const html = renderToStaticMarkup(<TryStep engine={ready} shortcut="Alt+Space" taken readings={0} highlight={DEFAULT_HIGHLIGHT} marks={NO_MARKS} />);
    expect(html).toContain("⌥Space is used by another app. Go back to choose another shortcut.");
    expect(html).not.toContain("then press");
  });

  it("shows the sentence as the text its marks are measured in: its first child", () => {
    const html = renderToStaticMarkup(<TryStep engine={ready} shortcut="Alt+Space" taken={false} readings={0} highlight={DEFAULT_HIGHLIGHT} marks={NO_MARKS} />);
    expect(html).toContain(`<p class="setup-sample">${SAMPLE}</p>`);
  });
});
