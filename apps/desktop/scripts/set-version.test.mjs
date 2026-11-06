import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setVersion } from "./set-version.mjs";

const root = resolve(import.meta.dirname, "../../..");
const FILES = [
  "apps/desktop/src-tauri/tauri.conf.json",
  "apps/desktop/package.json",
  "apps/desktop/src-tauri/Cargo.toml",
  "apps/desktop/src-tauri/Cargo.lock",
  "package-lock.json",
];

describe("setVersion", () => {
  let copy = "";
  afterEach(() => rmSync(copy, { recursive: true, force: true }));

  function copyOfTheRepository() {
    copy = mkdtempSync(join(tmpdir(), "voisynk-version-"));
    for (const file of FILES) cpSync(join(root, file), join(copy, file), { recursive: true });
    return copy;
  }

  it("changes the app's version in each file and nothing else", () => {
    const dir = copyOfTheRepository();
    const before = Object.fromEntries(FILES.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
    expect(setVersion(dir, "9.8.7")).toEqual(FILES);
    for (const file of FILES) {
      const after = readFileSync(join(dir, file), "utf8");
      const changed = after.split("\n").filter((line, i) => line !== before[file].split("\n")[i]);
      expect(changed, file).toHaveLength(1);
      expect(changed[0], file).toContain("9.8.7");
    }
    expect(JSON.parse(readFileSync(join(dir, "apps/desktop/src-tauri/tauri.conf.json"), "utf8")).version).toBe("9.8.7");
  });

  it("refuses what isn't a version, and a file without it, changing nothing", () => {
    const dir = copyOfTheRepository();
    expect(() => setVersion(dir, "v1.2")).toThrow("isn't a version");
    const conf = join(dir, "apps/desktop/src-tauri/tauri.conf.json");
    writeFileSync(join(dir, "apps/desktop/src-tauri/Cargo.lock"), "nothing here");
    const before = readFileSync(conf, "utf8");
    expect(() => setVersion(dir, "9.8.7")).toThrow("Couldn't find the version in apps/desktop/src-tauri/Cargo.lock");
    expect(readFileSync(conf, "utf8")).toBe(before);
  });
});
