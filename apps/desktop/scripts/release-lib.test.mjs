import { describe, expect, it } from "vitest";
import { feed, notesFor, problems } from "./release-lib.mjs";

const CHANGELOG = `# Changelog

## 0.2.0 — 2026-11-20

- Updates install themselves.
- Faster first reading.

## 0.1.0

- The first release.
`;

describe("notesFor", () => {
  it("takes the version's section, up to the next one", () => {
    expect(notesFor(CHANGELOG, "0.2.0")).toBe("- Updates install themselves.\n- Faster first reading.");
    expect(notesFor(CHANGELOG, "0.1.0")).toBe("- The first release.");
  });

  it("is null without a section, or with an empty one", () => {
    expect(notesFor(CHANGELOG, "0.3.0")).toBeNull();
    expect(notesFor(CHANGELOG, "0.2")).toBeNull();
    expect(notesFor("## 0.4.0\n\n## 0.3.0\n- x", "0.4.0")).toBeNull();
  });
});

describe("feed", () => {
  const date = new Date("2026-11-20T10:00:00Z");

  it("points at the archive on the version's GitHub release", () => {
    expect(feed({ version: "0.2.0", notes: "- x", date, signature: "c2ln" })).toEqual({
      version: "0.2.0",
      notes: "- x",
      pub_date: "2026-11-20T10:00:00.000Z",
      platforms: {
        "darwin-aarch64": { signature: "c2ln", url: "https://github.com/devwalex/voisynk/releases/download/v0.2.0/Voisynk.app.tar.gz" },
      },
    });
  });

  it("can point at a test server instead", () => {
    const local = feed({ version: "0.1.1", notes: "", date, signature: "c2ln", base: "http://127.0.0.1:8765" });
    expect(local.platforms["darwin-aarch64"].url).toBe("http://127.0.0.1:8765/Voisynk.app.tar.gz");
  });
});

describe("problems", () => {
  const ready = {
    branch: "main",
    clean: true,
    head: "abc",
    originMain: "abc",
    version: "0.2.0",
    tagged: false,
    draft: false,
    notes: "- x",
    identity: "Voisynk Local",
    signingIdentity: true,
    updateKey: true,
    updateKeyPassword: true,
    githubToken: true,
  };

  it("lets a release go ahead when everything is in place", () => {
    expect(problems(ready)).toEqual([]);
  });

  it("says what stops it, each in its own words", () => {
    expect(problems({ ...ready, branch: "feature/x" })).toEqual(["Run it on main (this is feature/x)."]);
    expect(problems({ ...ready, clean: false })).toEqual(["Commit or remove the local changes first."]);
    expect(problems({ ...ready, originMain: "def" })).toEqual(["Main isn't level with GitHub's: pull (or push) first."]);
    expect(problems({ ...ready, tagged: true })).toEqual(["v0.2.0 is released already: set a new version (npm run set-version) through a PR."]);
    expect(problems({ ...ready, notes: null })).toEqual(['CHANGELOG.md has no "## 0.2.0" section.']);
    expect(problems({ ...ready, signingIdentity: false })).toEqual(['No "Voisynk Local" signing certificate in the keychain (README: Building Voisynk.app).']);
    expect(problems({ ...ready, updateKey: false })).toEqual(["No update key at ~/.tauri/voisynk-updater.key (README: Making a release)."]);
    expect(problems({ ...ready, updateKeyPassword: false })).toEqual(['No "voisynk-updater-key" password in the keychain (README: Making a release).']);
    expect(problems({ ...ready, githubToken: false })).toEqual(['No "voisynk-github-token" in the keychain (README: Making a release).']);
  });

  it("finishes a release whose draft is waiting, even though its tag exists", () => {
    expect(problems({ ...ready, tagged: true, draft: true })).toEqual([]);
  });
});
