import { describe, expect, it } from "vitest";
import { offersRestart, statusLine, UNREACHABLE } from "./statusLine";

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

  it("else nothing", () => {
    expect(statusLine(fine, false)).toBeNull();
    expect(statusLine({ ...fine, engine: { state: "starting" } }, false)).toBeNull();
  });
});

describe("offersRestart", () => {
  it("offers a restart when the engine is down", () => {
    expect(offersRestart({ ...fine, engine: { state: "stopped" } })).toBe(true);
    expect(offersRestart({ ...fine, engine: { state: "failed", error: "The engine quit." } })).toBe(true);
  });

  it("offers a restart when the engine is up but not answering", () => {
    expect(UNREACHABLE).toBe("The speech engine isn't answering. Restart it below.");
    expect(offersRestart({ ...fine, error: UNREACHABLE })).toBe(true);
    expect(offersRestart({ ...fine, state: { error: UNREACHABLE } })).toBe(true);
  });

  it("not for other problems, or none", () => {
    expect(offersRestart({ ...fine, error: "Nothing to read." })).toBe(false);
    expect(offersRestart({ ...fine, state: { error: "Playback failed." } })).toBe(false);
    expect(offersRestart(fine)).toBe(false);
    expect(offersRestart({ ...fine, engine: { state: "starting" } })).toBe(false);
  });
});
