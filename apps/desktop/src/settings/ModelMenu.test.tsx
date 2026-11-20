import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModelMenu } from "./ModelMenu";
import { MODELS, modelLine } from "./models";

describe("the speech model menu", () => {
  it("is a closed pop-up showing the model in use", () => {
    const html = renderToStaticMarkup(<ModelMenu models={MODELS} value="kokoro" onChoose={() => {}} />);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain("Kokoro");
  });

  it("describes Kokoro, the only model for now", () => {
    expect(MODELS.map((model) => model.id)).toEqual(["kokoro"]);
    expect(modelLine(MODELS[0])).toBe("Natural-sounding English voices · 28 voices · 330 MB");
  });
});
