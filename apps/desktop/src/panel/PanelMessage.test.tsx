import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PanelNotice, PanelProblem } from "./PanelMessage";

describe("the panel's messages", () => {
  it("shows a notice with an icon", () => {
    const html = renderToStaticMarkup(<PanelNotice text="Nothing selected" />);
    expect(html).toContain('class="panel-notice"');
    expect(html).toContain("Nothing selected");
    expect(html).toContain('aria-hidden="true"');
  });

  it("shows a missing permission with a warning icon, Open Settings and the Report link", () => {
    const html = renderToStaticMarkup(
      <PanelProblem problem={{ kind: "permission", code: "accessibility", error: "Voisynk needs Accessibility.", problem: 4 }} />,
    );
    expect(html).toContain('class="panel-problem"');
    expect(html).toContain("Voisynk needs Accessibility.");
    expect(html).toMatch(/<button [^>]*class="button plain"[^>]*>Open Settings<\/button>/);
    expect(html).toMatch(/<button [^>]*class="button link"[^>]*>Report<\/button>/);
  });

  it("offers Report, but not Open Settings, for a failure that can be reported", () => {
    const html = renderToStaticMarkup(<PanelProblem problem={{ kind: "failed", error: "Couldn't read the screen.", problem: 7 }} />);
    expect(html).toMatch(/<button [^>]*class="button link"[^>]*>Report<\/button>/);
    expect(html).not.toContain("Open Settings");
  });

  it("offers no Open Settings for a failure, and no Report without a problem to report", () => {
    const html = renderToStaticMarkup(<PanelProblem problem={{ kind: "failed", error: "Couldn't read the screen.", problem: null }} />);
    expect(html).toContain("Couldn&#x27;t read the screen.");
    expect(html).not.toContain("Open Settings");
    expect(html).not.toContain("Report");
    expect(html).toContain('<div class="panel-problem-actions"></div>'); // truly empty, so the CSS hides it
  });
});
