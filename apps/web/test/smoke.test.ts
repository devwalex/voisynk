import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("the build", () => {
  it("writes the home page", () => {
    expect(existsSync(new URL("../dist/index.html", import.meta.url))).toBe(true);
  });
});
