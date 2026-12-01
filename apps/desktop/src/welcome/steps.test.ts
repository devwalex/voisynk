import { describe, expect, it } from "vitest";
import { footer, STEPS, stepCount, voiceStrip } from "./steps";

const environment = { state: "installing", step: "environment", done: 0, total: 0, update: false } as const;
const files = { state: "installing", step: "files", done: 312_400_000, total: 330_355_142, update: false } as const;
const ready = { state: "ready", url: "http://127.0.0.1:1", key: "k" } as const;

describe("the steps", () => {
  it("are Welcome, Permissions, Panel, Shortcuts and Try it", () => {
    expect(STEPS).toEqual(["welcome", "permissions", "panel", "shortcuts", "try"]);
    expect(stepCount(1)).toBe("Step 2 of 5");
  });

  it("offer Back after the first, and Continue until the last", () => {
    expect(footer(0, { state: "starting" })).toEqual({ back: false, forward: "Continue" });
    expect(footer(1, { state: "starting" })).toEqual({ back: true, forward: "Continue" });
    expect(footer(2, ready)).toEqual({ back: true, forward: "Continue" });
    expect(footer(3, ready)).toEqual({ back: true, forward: "Continue" });
  });

  it("end with Finish while the voice isn't ready, and Done once it is", () => {
    expect(footer(4, files)).toEqual({ back: true, forward: "Finish" });
    expect(footer(4, { state: "failed", error: "x" })).toEqual({ back: true, forward: "Finish" });
    expect(footer(4, ready)).toEqual({ back: true, forward: "Done" });
  });
});

describe("voiceStrip", () => {
  it("counts the download, with its bar", () => {
    expect(voiceStrip(files)).toEqual({ kind: "busy", line: "Downloading the voice", count: "312 of 330 MB", done: 312_400_000, total: 330_355_142 });
  });

  it("turns while there's nothing to count", () => {
    expect(voiceStrip(environment)).toEqual({ kind: "busy", line: "Installing the speech engine…", count: null, done: null, total: null });
    expect(voiceStrip({ state: "starting" })).toEqual({
      kind: "busy",
      line: "Starting the voice. The first time takes about a minute…",
      count: null,
      done: null,
      total: null,
    });
  });

  it("says the voice is ready", () => {
    expect(voiceStrip(ready)).toEqual({ kind: "ready", line: "Voice ready" });
  });

  it("warns while it waits for the internet, and says a problem as it is", () => {
    expect(voiceStrip({ state: "waitingForInternet", update: false })).toEqual({
      kind: "warn",
      line: "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.",
    });
    expect(voiceStrip({ state: "installFailed", error: "Couldn't download the voice." })).toEqual({ kind: "problem", line: "Couldn't download the voice." });
    expect(voiceStrip({ state: "failed", error: "The engine quit." })).toEqual({ kind: "problem", line: "The engine quit." });
    expect(voiceStrip({ state: "stopped" })).toEqual({ kind: "problem", line: "The speech engine is stopped." });
  });
});
