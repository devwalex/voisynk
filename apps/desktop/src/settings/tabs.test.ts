import { describe, expect, it } from "vitest";
import { asTab, TABS, tabTitle } from "./tabs";

describe("Settings' tabs", () => {
  it("are General, Highlight, Voice, Permissions and Updates", () => {
    expect(TABS.map((tab) => tab.label)).toEqual(["General", "Highlight", "Voice", "Permissions", "Updates"]);
    expect(tabTitle("voice")).toBe("Voice");
  });

  it("open at the tab Rust names (\"show-tab\"), and ignore anything else", () => {
    expect(asTab("permissions")).toBe("permissions");
    expect(asTab("updates")).toBe("updates");
    expect(asTab("reader")).toBeNull();
    expect(asTab(3)).toBeNull();
  });
});
