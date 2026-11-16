import { describe, expect, it } from "vitest";
import { focusWatch } from "./focus";

describe("the picker losing focus", () => {
  it("cancels the pick once the picker has had focus", () => {
    const watch = focusWatch();
    watch.focused();
    expect(watch.blurred()).toBe(true);
  });

  it("doesn't cancel when the picker never had focus, as macOS may not give it as the picker appears", () => {
    const watch = focusWatch();
    expect(watch.blurred()).toBe(false);
    watch.focused();
    expect(watch.blurred()).toBe(true);
  });

  it("cancels once per focus", () => {
    const watch = focusWatch();
    watch.focused();
    expect(watch.blurred()).toBe(true);
    expect(watch.blurred()).toBe(false);
  });

  it("starts again once the picker has answered or hidden", () => {
    const watch = focusWatch();
    watch.focused();
    watch.ended();
    expect(watch.blurred()).toBe(false);
    watch.focused();
    expect(watch.blurred()).toBe(true);
  });
});
