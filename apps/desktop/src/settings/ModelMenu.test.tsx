import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModelMenu } from "./ModelMenu";
import { MODELS, modelLine } from "./models";
import voiceList from "../../../../adapters/speech/kokoro/voices.txt?raw";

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
    expect(modelLine(MODELS[0])).toBe("Natural-sounding English voices · 6 voices · 330 MB");
  });

  it("counts the voices Voisynk offers: the engine's voices.txt", () => {
    const voices = voiceList.split("\n").filter((line) => line.replace(/#.*/, "").trim() !== "");
    expect(MODELS[0].voices).toBe(voices.length);
  });
});
