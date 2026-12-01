import { describe, expect, it } from "vitest";
import { engineActions, reportFor, settingsActions, STARTING_AGAIN, startingAgain, statusLine, UNREACHABLE } from "./statusLine";

const ready = { state: "ready", url: "http://127.0.0.1:9000", key: "k" } as const;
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
    expect(settingsActions({ state: "ready", url: "u", key: "k" })).toEqual(["restart", "log"]);
    expect(settingsActions({ state: "installFailed", error: "x" })).toEqual(["retry", "log"]);
    expect(settingsActions({ state: "failed", error: "x" })).toEqual(["restart", "repair", "log"]);
  });

  it("offers only the log while setting up: a restart would cancel it", () => {
    expect(settingsActions({ state: "installing", step: "files", done: 1, total: 2, update: false })).toEqual(["log"]);
  });
});

describe("Report", () => {
  it("is offered for an engine failure that was logged as a problem, and not for one that wasn't", () => {
    const failed = { state: "failed", error: "The speech engine stopped unexpectedly.", problem: 3 } as const;
    expect(engineActions({ ...fine, engine: failed })).toEqual(["restart", "repair", "report"]);
    expect(reportFor({ ...fine, engine: failed })).toBe(3);
    const setup = { state: "installFailed", error: "Couldn't set up the speech engine. Try again.", problem: 2 } as const;
    expect(engineActions({ ...fine, engine: setup })).toEqual(["retry", "report"]);
    const offline = { state: "installFailed", error: "Couldn't download the voice. Check your internet connection.", problem: null } as const;
    expect(engineActions({ ...fine, engine: offline })).toEqual(["retry"]);
    expect(reportFor({ ...fine, engine: offline })).toBeNull();
    expect(settingsActions(failed)).toEqual(["restart", "repair", "log", "report"]);
    expect(settingsActions(setup)).toEqual(["retry", "log", "report"]);
    expect(settingsActions(offline)).toEqual(["retry", "log"]);
  });

  it("is offered for the reading's failure while the line shows it", () => {
    const problem = { shown: "The speech engine couldn't read this. Try again.", problem: 7 };
    expect(engineActions({ ...fine, state: { error: problem.shown }, problem })).toEqual(["report"]);
    expect(reportFor({ ...fine, error: "Couldn't get the voices. Try again.", problem: { shown: "Couldn't get the voices. Try again.", problem: 8 } })).toBe(8);
    // Another line now, or a problem that can't be reported (a build without the Sentry key).
    expect(reportFor({ ...fine, error: "Nothing to read.", problem })).toBeNull();
    expect(reportFor({ ...fine, problem })).toBeNull();
    expect(reportFor({ ...fine, state: { error: problem.shown }, problem: { ...problem, problem: null } })).toBeNull();
    // The engine's state comes first, as on the line.
    expect(reportFor({ ...fine, engine: { state: "stopped" }, state: { error: problem.shown }, problem })).toBeNull();
  });
});

describe("while the voice starts again (by itself, or after Restart)", () => {
  const starting = { state: "starting" } as const;

  it("says so in place of the old run's failure, without Restart or Report", () => {
    for (const seen of [
      { engine: starting, error: null, state: { error: UNREACHABLE } },
      { engine: starting, error: UNREACHABLE, state: { error: null } },
      { engine: starting, error: null, state: { error: "Couldn't play the speech. Try again." } },
    ]) {
      expect(startingAgain(seen)).toBe(true);
      expect(statusLine(seen, false)).toBe(STARTING_AGAIN);
      expect(engineActions({ ...seen, problem: { shown: seen.error ?? seen.state.error!, problem: 7 } })).toEqual([]);
      expect(reportFor({ ...seen, problem: { shown: seen.error ?? seen.state.error!, problem: 7 } })).toBeNull();
    }
  });

  it("keeps a problem with the text, which a restart doesn't change", () => {
    const seen = { engine: starting, error: "Nothing to read.", state: { error: null } };
    expect(startingAgain(seen)).toBe(false);
    expect(statusLine(seen, false)).toBe("Nothing to read.");
  });

  it("isn't said when nothing failed: the first start", () => {
    const seen = { engine: starting, error: null, state: { error: null } };
    expect(startingAgain(seen)).toBe(false);
    expect(statusLine(seen, false)).toBeNull();
  });

  it("isn't said once the voice is ready: what fails then is true", () => {
    const seen = { engine: ready, error: null, state: { error: UNREACHABLE } };
    expect(startingAgain(seen)).toBe(false);
    expect(statusLine(seen, false)).toBe(UNREACHABLE);
    expect(engineActions(seen)).toEqual(["restart"]);
  });
});
