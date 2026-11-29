import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WelcomeStep } from "./WelcomeStep";

describe("WelcomeStep", () => {
  // A small SVG is inlined (a data: URL), a larger one a file: either way it's the logo.
  it("shows the logo, which the heading names, so it's hidden from VoiceOver", () => {
    const html = renderToStaticMarkup(<WelcomeStep />);
    expect(html).toMatch(/<img class="setup-hero" src="(data:image\/svg\+xml[^"]*|[^"]*voisynk-icon[^"]*\.svg)" alt="" width="64" height="64"\/>/);
    expect(html).toContain("Welcome to Voisynk");
  });
});
