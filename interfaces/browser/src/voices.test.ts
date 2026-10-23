import { describe, expect, it } from "vitest";
import { voiceLabel } from "./voices";

describe("voiceLabel", () => {
  it("names US and UK, female and male voices", () => {
    expect(voiceLabel("af_heart")).toBe("Heart (US, female)");
    expect(voiceLabel("am_michael")).toBe("Michael (US, male)");
    expect(voiceLabel("bf_emma")).toBe("Emma (UK, female)");
    expect(voiceLabel("bm_george")).toBe("George (UK, male)");
  });

  it("returns other ids unchanged", () => {
    expect(voiceLabel("zf_xiaobei")).toBe("zf_xiaobei");
    expect(voiceLabel("custom")).toBe("custom");
  });
});
