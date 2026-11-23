import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EngineActions } from "../reading/EngineActions";
import { ReportButton } from "./ReportButton";

/** A shared plain button saying `text`, whatever other attributes it has. */
const plain = (text: string) => new RegExp(`<button [^>]*class="button plain"[^>]*>${text}</button>`);

describe("Report and the engine's buttons", () => {
  it("are the shared plain buttons", () => {
    expect(renderToStaticMarkup(<ReportButton problem={2} />)).toMatch(plain("Report"));
    const html = renderToStaticMarkup(<EngineActions actions={["restart", "log", "report"]} problem={2} />);
    expect(html).toMatch(plain("Restart engine"));
    expect(html).toMatch(plain("Show log"));
    expect(html).toMatch(plain("Report"));
    expect(html.match(/<button /g)).toHaveLength(3);
  });

  it("shows no Report without a problem", () => {
    expect(renderToStaticMarkup(<ReportButton problem={null} />)).toBe("");
  });
});
