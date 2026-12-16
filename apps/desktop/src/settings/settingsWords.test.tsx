import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PermissionsTab } from "./PermissionsTab";

describe("Settings' words", () => {
  it("says what each permission allows, with no line above them", () => {
    const html = renderToStaticMarkup(<PermissionsTab />);
    expect(html).toContain("Allows Voisynk to read text you select in other apps.");
    expect(html).toContain("Allows Voisynk to read text displayed anywhere on your screen.");
    expect(html).not.toContain("Voisynk needs these");
  });
});
