import { describe, expect, it } from "vitest";
import { engineActions, settingsActions, statusLine, UNREACHABLE } from "./statusLine";

const ready = { state: "ready", url: "http://127.0.0.1:9000" } as const;
const fine = { engine: ready, error: null, state: { error: null } };

describe("statusLine", () => {
  it("puts a stopped or failed engine first", () => {
    const everything = { error: "Nothing to read.", state: { error: "Playback failed." } };
    expect(statusLine({ ...everything, engine: { state: "stopped" } }, true)).toBe("The speech engine is stopped.");
    expect(statusLine({ ...everything, engine: { state: "failed", error: "The engine quit." } }, true)).toBe("The engine quit.");
  });

  it("then a problem with the text, then the Reader's", () => {
    expect(statusLine({ ...fine, error: "Nothing to read.", state: { error: "Playback failed." } }, true)).toBe("Nothing to read.");
    expect(statusLine({ ...fine, state: { error: "Playback failed." } }, true)).toBe("Playback failed.");
  });

  it("then a word on a slow wait, depending on whether the engine is still starting", () => {
    expect(statusLine({ ...fine, engine: { state: "starting" } }, true)).toBe("Getting the voice ready…");
    expect(statusLine(fine, true)).toBe("Almost ready…");
  });

  it("says setup is under way, before anything else, without its changing percentage", () => {
    const everything = { error: "Nothing to read.", state: { error: "Playback failed." } };
    const files = { state: "installing", step: "files", done: 45, total: 100, update: false } as const;
    expect(statusLine({ ...everything, engine: files }, false)).toBe("Voisynk is still setting up the voice…");
    expect(statusLine({ ...everything, engine: { ...files, done: 90 } }, false)).toBe("Voisynk is still setting up the voice…");
    expect(statusLine({ ...everything, engine: { ...files, update: true } }, false)).toBe("Updating the voice…");
    const environment = { state: "installing", step: "environment", done: 0, total: 0, update: false } as const;
    expect(statusLine({ ...everything, engine: environment }, false)).toBe("Voisynk is still setting up the voice…");
    expect(statusLine({ ...everything, engine: { state: "installFailed", error: "Couldn't download the voice. Check your internet connection." } }, false)).toBe(
      "Couldn't download the voice. Check your internet connection.",
    );
    expect(statusLine({ ...everything, engine: { state: "waitingForInternet", update: true } }, false)).toBe(
      "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online.",
    );
    expect(statusLine({ ...everything, engine: { state: "waitingForInternet", update: false } }, false)).toBe(
      "Voisynk needs the internet to set up the speech engine. It finishes by itself when you're online.",
    );
  });

  it("else nothing", () => {
    expect(statusLine(fine, false)).toBeNull();
    expect(statusLine({ ...fine, engine: { state: "starting" } }, false)).toBeNull();
  });
});

describe("engineActions", () => {
  it("offers Retry when setup failed", () => {
    expect(engineActions({ ...fine, engine: { state: "installFailed", error: "x" } })).toEqual(["retry"]);
  });

  it("offers Retry while waiting for the internet, though setup runs again by itself (Settings adds the log)", () => {
    expect(engineActions({ ...fine, engine: { state: "waitingForInternet", update: true } })).toEqual(["retry"]);
    expect(settingsActions({ state: "waitingForInternet", update: true })).toEqual(["retry", "log"]);
  });

  it("offers a restart and Repair when the engine failed", () => {
    expect(engineActions({ ...fine, engine: { state: "failed", error: "The engine quit." } })).toEqual(["restart", "repair"]);
  });

  it("offers a restart when the engine is stopped, or up but not answering", () => {
    expect(engineActions({ ...fine, engine: { state: "stopped" } })).toEqual(["restart"]);
    expect(UNREACHABLE).toBe("The speech engine isn't answering. Restart it below.");
    expect(engineActions({ ...fine, error: UNREACHABLE })).toEqual(["restart"]);
    expect(engineActions({ ...fine, state: { error: UNREACHABLE } })).toEqual(["restart"]);
  });

  it("nothing for other problems, or none", () => {
    expect(engineActions({ ...fine, error: "Nothing to read." })).toEqual([]);
    expect(engineActions({ ...fine, state: { error: "Playback failed." } })).toEqual([]);
    expect(engineActions(fine)).toEqual([]);
    expect(engineActions({ ...fine, engine: { state: "starting" } })).toEqual([]);
    expect(engineActions({ ...fine, engine: { state: "installing", step: "files", done: 1, total: 2, update: false } })).toEqual([]);
  });
});

describe("settingsActions", () => {
  it("always offers a restart (or Retry) and the log; Repair when the engine failed", () => {
    expect(settingsActions({ state: "ready", url: "u" })).toEqual(["restart", "log"]);
    expect(settingsActions({ state: "installFailed", error: "x" })).toEqual(["retry", "log"]);
    expect(settingsActions({ state: "failed", error: "x" })).toEqual(["restart", "repair", "log"]);
  });

  it("offers only the log while setting up: a restart would cancel it", () => {
    expect(settingsActions({ state: "installing", step: "files", done: 1, total: 2, update: false })).toEqual(["log"]);
  });
});
