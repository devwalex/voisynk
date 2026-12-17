import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Settings } from "../tauri";
import { GeneralTab } from "./GeneralTab";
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

  it("says Launch at Startup, in the user's words", () => {
    const settings = {
      shortcuts: { readSelection: "Alt+Space", pickFromScreen: "Alt+Shift+Space" },
      unavailable: [],
      autoplay: true,
      panelPosition: "bottom-right",
      launchAtLogin: false,
    } as unknown as Settings;
    const html = renderToStaticMarkup(<GeneralTab settings={settings} save={() => {}} />);
    expect(html).toContain("Launch at Startup");
    expect(html).toContain('aria-label="Launch at Startup"');
    expect(html).toContain("Automatically opens Voisynk when you start your Mac.");
    expect(html).not.toContain("Launch at login");
  });
});
