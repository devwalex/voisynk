import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Settings } from "../tauri";
import { PermissionsTab } from "./PermissionsTab";
import { VoiceTab } from "./VoiceTab";

describe("Settings' words", () => {
  it("says what each permission allows, with no line above them", () => {
    const html = renderToStaticMarkup(<PermissionsTab />);
    expect(html).toContain("Allows Voisynk to read text you select in other apps.");
    expect(html).toContain("Allows Voisynk to read text displayed anywhere on your screen.");
    expect(html).not.toContain("Voisynk needs these");
  });

  it("has no cache row and no 'Runs on' on the Voice tab", () => {
    // The tab reads only the engine; settings is unused here.
    const html = renderToStaticMarkup(
      <VoiceTab settings={{} as Settings} save={() => {}} engine={{ state: "ready", url: "http://x", key: "k" }} />,
    );
    expect(html).toContain("Speech engine");
    for (const gone of ["Saved speech", "Clear cache", "Runs on"]) expect(html).not.toContain(gone);
  });
});
