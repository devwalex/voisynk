import { describe, expect, it } from "vitest";
import { engineSummary, megabytes, setupCount, setupPercent, setupStep, welcomeLine } from "./setup";

const environment = { state: "installing", step: "environment", done: 0, total: 0, update: false } as const;
const files = { state: "installing", step: "files", done: 312_400_000, total: 330_355_142, update: false } as const;
const keys = { read: "⌥Space", pick: "⌥⇧Space" };

describe("setup progress", () => {
  it("counts megabytes as Finder does", () => {
    expect(megabytes(330_355_142)).toBe("330 MB");
    expect(megabytes(0)).toBe("0 MB");
  });

  it("has a percentage only while the files download", () => {
    expect(setupPercent(environment)).toBeNull();
    expect(setupPercent(files)).toBe(94);
    expect(setupPercent({ ...files, done: 0, total: 0 })).toBeNull();
  });

  it("counts the download, once it has begun", () => {
    expect(setupCount(environment)).toBeNull();
    expect(setupCount(files)).toBe("312 of 330 MB");
  });

  it("names the step", () => {
    expect(setupStep(environment)).toBe("Installing the speech engine…");
    expect(setupStep(files)).toBe("Downloading the voice: 312 of 330 MB");
  });
});

describe("welcomeLine", () => {
  it("follows setup's step without its count, then the first start", () => {
    expect(welcomeLine(environment, keys)).toBe("Installing the speech engine…");
    expect(welcomeLine(files, keys)).toBe("Downloading the voice…");
    expect(welcomeLine({ ...files, done: 1_000_000 }, keys)).toBe("Downloading the voice…");
    expect(welcomeLine({ state: "starting" }, keys)).toBe("Starting the voice. The first time takes about a minute…");
  });

  it("says how to start reading once the voice is ready", () => {
    expect(welcomeLine({ state: "ready", url: "http://127.0.0.1:1" }, keys)).toBe(
      "Ready: select text anywhere and press ⌥Space, or press ⌥⇧Space to pick text from the screen.",
    );
    expect(welcomeLine({ state: "ready", url: "http://127.0.0.1:1" }, null)).toBe("Ready.");
  });

  it("shows a problem as it is", () => {
    expect(welcomeLine({ state: "installFailed", error: "Couldn't reach huggingface.co: check your internet connection." }, keys)).toBe(
      "Couldn't reach huggingface.co: check your internet connection.",
    );
    expect(welcomeLine({ state: "failed", error: "The engine quit." }, keys)).toBe("The engine quit.");
    expect(welcomeLine({ state: "stopped" }, keys)).toBe("The speech engine is stopped.");
  });
});

describe("engineSummary", () => {
  it("says what the engine is doing, for Settings", () => {
    expect(engineSummary(files)).toBe("setting up the voice, 312 of 330 MB");
    expect(engineSummary({ ...files, update: true })).toBe("updating the voice, 312 of 330 MB");
    expect(engineSummary(environment)).toBe("setting up the speech engine…");
    expect(engineSummary({ ...environment, update: true })).toBe("updating the speech engine…");
    expect(engineSummary({ state: "installFailed", error: "x" })).toBe("setup failed");
    expect(engineSummary({ state: "ready", url: "u" })).toBe("ready");
    expect(engineSummary({ state: "starting" })).toBe("starting");
  });
});
