import { describe, expect, it } from "vitest";
import { updateSummary } from "./updates";

describe("updateSummary", () => {
  it("offers Check now until a check runs, and while up to date", () => {
    expect(updateSummary({ state: "unknown" })).toEqual({ line: "Not checked yet", notes: null, problem: null, action: { label: "Check now", run: "check" } });
    expect(updateSummary({ state: "upToDate" })).toMatchObject({ line: "Voisynk is up to date", action: { run: "check" } });
    expect(updateSummary({ state: "checking" })).toMatchObject({ line: "Checking…", action: null });
  });

  it("shows a new version with its notes and Update and restart", () => {
    expect(updateSummary({ state: "available", version: "0.2.0", notes: "Faster starts.\n" })).toEqual({
      line: "Version 0.2.0 is available",
      notes: "Faster starts.",
      problem: null,
      action: { label: "Update and restart", run: "install" },
    });
    expect(updateSummary({ state: "available", version: "0.2.0", notes: "  " }).notes).toBeNull();
  });

  it("follows the download, then waits for the reading", () => {
    expect(updateSummary({ state: "downloading", version: "0.2.0", percent: null })).toMatchObject({ line: "Downloading 0.2.0…", action: null });
    expect(updateSummary({ state: "downloading", version: "0.2.0", percent: 40 }).line).toBe("Downloading 0.2.0… 40%");
    expect(updateSummary({ state: "preparing", version: "0.2.0" })).toMatchObject({ line: "Preparing the speech engine for 0.2.0…", action: null });
    expect(updateSummary({ state: "waitingForReading", version: "0.2.0" })).toMatchObject({
      line: "0.2.0 is installed: Voisynk restarts when the reading stops",
      action: null,
    });
  });

  it("retries what failed: the check, or the install", () => {
    expect(updateSummary({ state: "failed", error: "Couldn't reach the update server. Check your internet connection.", version: null })).toEqual({
      line: "Couldn't check for updates",
      notes: null,
      problem: "Couldn't reach the update server. Check your internet connection.",
      action: { label: "Retry", run: "check" },
    });
    expect(updateSummary({ state: "failed", error: "The update couldn't be verified.", version: "0.2.0" })).toMatchObject({
      line: "Couldn't update to 0.2.0",
      problem: "The update couldn't be verified.",
      action: { label: "Retry", run: "install" },
    });
  });
});
