import { describe, expect, it } from "vitest";
import { nextTab } from "./tabs";

const IDS = ["general", "highlight", "voice"] as const;

describe("the tab bar's keys", () => {
  it("move with ← and →, round at either end", () => {
    expect(nextTab(IDS, "general", "ArrowRight")).toBe("highlight");
    expect(nextTab(IDS, "voice", "ArrowRight")).toBe("general");
    expect(nextTab(IDS, "general", "ArrowLeft")).toBe("voice");
  });

  it("go to the first and last with Home and End", () => {
    expect(nextTab(IDS, "highlight", "Home")).toBe("general");
    expect(nextTab(IDS, "highlight", "End")).toBe("voice");
  });

  it("leave other keys alone", () => {
    expect(nextTab(IDS, "general", "ArrowDown")).toBeNull();
    expect(nextTab(IDS, "general", "Enter")).toBeNull();
  });
});
