import { describe, expect, it } from "vitest";
import { engineHeadline, engineTone } from "./voice";

const files = { state: "installing", step: "files", done: 312_400_000, total: 330_355_142, update: false } as const;

describe("the Voice tab's engine status", () => {
  it("is a headline in the panel's words", () => {
    expect(engineHeadline({ state: "ready", url: "u", key: "k" })).toBe("Ready");
    expect(engineHeadline(files)).toBe("Setting up the voice, 312 of 330 MB");
    expect(engineHeadline({ state: "installFailed", error: "x" })).toBe("Setup failed");
  });

  it("is green when ready, blue on its way, orange waiting for the internet, red stopped or failed", () => {
    expect(engineTone({ state: "ready", url: "u", key: "k" })).toBe("ok");
    expect(engineTone(files)).toBe("busy");
    expect(engineTone({ state: "starting" })).toBe("busy");
    expect(engineTone({ state: "waitingForInternet", update: false })).toBe("warn");
    expect(engineTone({ state: "stopped" })).toBe("problem");
    expect(engineTone({ state: "failed", error: "x" })).toBe("problem");
  });
});
