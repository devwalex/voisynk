import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { facts } from "../src/data/facts";
import { hero, heroSpoken } from "../src/data/hero";
import { fieldLabel, menuLabel, spoken } from "../src/lib/shortcut";

const tauri = JSON.parse(readFileSync(new URL("../../desktop/src-tauri/tauri.conf.json", import.meta.url), "utf8"));

describe("facts", () => {
  it("takes the version from the app", () => {
    expect(facts.version).toBe(tauri.version);
  });

  it("downloads the disk image npm run release uploads", () => {
    expect(facts.download).toBe("https://github.com/devwalex/voisynk/releases/latest/download/Voisynk.dmg");
  });

  it("gives the same uninstall command as the README", () => {
    const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
    expect(readme).toContain(facts.uninstallCommand);
  });

  it("names the six voices and five speeds", () => {
    expect(facts.voices).toEqual(["Heart", "Bella", "Nicole", "Michael", "Emma", "George"]);
    expect(facts.speeds).toEqual(["0.75×", "1×", "1.25×", "1.5×", "2×"]);
  });

  it("gives the voice download as a number that matches its words", () => {
    expect(facts.voiceSize).toContain(`${facts.voiceMB} MB`);
  });

  it("has the app's default shortcuts", () => {
    const app = readFileSync(new URL("../../desktop/src/settings/accelerator.ts", import.meta.url), "utf8");
    const defaults = app.match(/DEFAULT_SHORTCUTS[^=]*=\s*\{\s*readSelection:\s*"([^"]+)",\s*pickFromScreen:\s*"([^"]+)"/);
    expect(defaults?.slice(1)).toEqual([facts.shortcuts.read, facts.shortcuts.pick]);
  });
});

describe("shortcuts written out", () => {
  it("writes them as the menu, a Settings field and a sentence show them", () => {
    expect(menuLabel("Alt+Shift+Space")).toBe("⌥⇧Space");
    expect(fieldLabel("Alt+Space")).toBe("⌥ Space");
    expect(spoken("Alt+Shift+Space")).toBe("Option ⌥ + Shift ⇧ + Space");
    expect(spoken("Alt+Space", false)).toBe("Option ⌥ Space");
  });
});

describe("the hero", () => {
  it("speaks the headline, then the line under it", () => {
    expect(heroSpoken).toBe(`${hero.line1} ${hero.line2} ${hero.sub}`);
    expect(hero.line1).toBe("Your eyes and ears");
    expect(hero.line2).toBe("on the same line.");
  });
});
