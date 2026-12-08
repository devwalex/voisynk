import { describe, expect, it } from "vitest";
import { NOTICE_MS, noticeLasts, notice, waiting } from "./notice";

describe("the panel's notices", () => {
  it("shows a notice for 2 s, then the panel may go away", () => {
    expect(noticeLasts(notice("Nothing selected"))).toBe(NOTICE_MS);
    expect(NOTICE_MS).toBe(2000);
  });

  it("keeps a wait on show until something replaces it", () => {
    expect(noticeLasts(waiting("Getting ready to read the screen (first time only)…"))).toBeNull();
  });

  it("has nothing to time without a notice", () => {
    expect(noticeLasts(null)).toBeNull();
  });

  it("keeps the words of each", () => {
    expect(notice("Nothing selected").text).toBe("Nothing selected");
    expect(waiting("Getting ready").text).toBe("Getting ready");
  });
});
