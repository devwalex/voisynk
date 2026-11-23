import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EngineActions } from "../reading/EngineActions";
import { ReportButton } from "./ReportButton";

describe("Report and the engine's buttons", () => {
  it("are the shared plain buttons", () => {
    expect(renderToStaticMarkup(<ReportButton problem={2} />)).toBe('<button type="button" class="button plain">Report</button>');
    const html = renderToStaticMarkup(<EngineActions actions={["restart", "log", "report"]} problem={2} />);
    expect(html).toBe(
      '<button type="button" class="button plain">Restart engine</button>' +
        '<button type="button" class="button plain">Show log</button>' +
        '<button type="button" class="button plain">Report</button>',
    );
  });

  it("shows no Report without a problem", () => {
    expect(renderToStaticMarkup(<ReportButton problem={null} />)).toBe("");
  });
});
