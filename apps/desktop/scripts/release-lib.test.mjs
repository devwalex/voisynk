import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { feed, notesFor, problems, signatureProblems } from "./release-lib.mjs";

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
    released: false,
    tagCommit: null,
    notes: "- x",
    identity: "Developer ID Application: Test (ABCDE12345)",
    signingIdentity: true,
    notarization: true,
    sentryKey: "https://abc123@o1.ingest.sentry.io/456",
    updateKey: true,
    updateKeyPassword: true,
    githubToken: true,
    githubError: null,
  };

  it("lets a release go ahead when everything is in place", () => {
    expect(problems(ready)).toEqual([]);
  });

  it("says what stops it, each in its own words", () => {
    expect(problems({ ...ready, branch: "feature/x" })).toEqual(["Run it on main (this is feature/x)."]);
    expect(problems({ ...ready, clean: false })).toEqual(["Commit or remove the local changes first."]);
    expect(problems({ ...ready, originMain: "def" })).toEqual(["Main isn't level with GitHub's: pull (or push) first."]);
    expect(problems({ ...ready, released: true })).toEqual(["v0.2.0 is released already: set a new version (npm run set-version) through a PR."]);
    expect(problems({ ...ready, tagCommit: "0123456789abcdef" })).toEqual([
      "The tag v0.2.0 is at another commit (0123456), not main's (abc): delete it (git push --delete origin v0.2.0; git tag -d v0.2.0) and any draft release for it, or release from that commit.",
    ]);
    expect(problems({ ...ready, notes: null })).toEqual(['CHANGELOG.md has no "## 0.2.0" section.']);
    expect(problems({ ...ready, signingIdentity: false })).toEqual([
      'No "Developer ID Application: Test (ABCDE12345)" signing certificate in the keychain (DEVELOPMENT.md: Building Voisynk.app).',
    ]);
    expect(problems({ ...ready, identity: "Voisynk Local" })).toEqual([
      'Set APPLE_SIGNING_IDENTITY to the Developer ID certificate ("Developer ID Application: …"): a release signed with "Voisynk Local" won\'t open on other Macs (DEVELOPMENT.md: Making a release).',
    ]);
    expect(problems({ ...ready, notarization: false })).toEqual([
      "Set APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_PATH (the App Store Connect API key, its file in place): without them the release isn't notarized (DEVELOPMENT.md: Making a release).",
    ]);
    expect(problems({ ...ready, updateKey: false })).toEqual(["No update key at ~/.tauri/voisynk-updater.key (DEVELOPMENT.md: Making a release)."]);
    expect(problems({ ...ready, updateKeyPassword: false })).toEqual(['No "voisynk-updater-key" password in the keychain (DEVELOPMENT.md: Making a release).']);
    expect(problems({ ...ready, githubToken: false })).toEqual(['No "voisynk-github-token" in the keychain (DEVELOPMENT.md: Making a release).']);
    expect(problems({ ...ready, githubError: "401 Bad credentials" })).toEqual([
      "GitHub refused the token (401 Bad credentials): make a new one (DEVELOPMENT.md: Making a release).",
    ]);
  });

  it("won't publish without the Sentry key, or with something that isn't one", () => {
    const stop = 'Set VOISYNK_SENTRY_DSN to the Sentry project\'s key ("https://…@…/…"): without it the release can\'t report problems (DEVELOPMENT.md: Making a release).';
    for (const sentryKey of [null, "", "https://o1.ingest.sentry.io/456", "abc123@o1.ingest.sentry.io/456", "https://abc123@o1.ingest.sentry.io/"]) {
      expect(problems({ ...ready, sentryKey })).toEqual([stop]);
    }
    expect(problems({ ...ready, sentryKey: "https://abc123@sentry.example.com/sentry/7" })).toEqual([]);
  });

  it("finishes a release left partway: its tag at main's commit, and no published release yet", () => {
    expect(problems({ ...ready, tagCommit: "abc" })).toEqual([]);
  });
});

// The throwaway key the prototype was built with, and the signature it made for 0.1.0's archive (both public).
const PUBKEY =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDg3MTkzMDExNzYwNjQxRUQKUldUdFFRWjJFVEFaaHo0QTR2Yzk5S1FpRGpsNHJERHRLa2cxV1VWc3VNY0hoMnk1Mk4xMUw4WjIK";
const SIGNATURE =
  "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUdFFRWjJFVEFaaDEzekllRlVidFdUREE2NDlWQ0ErQzNpZHRJWHVpdzhoQ3lVZmdDMXU4Vk1xb0ZNWERrWFQ0TFgzdTZVZHkzUlBpU3hvR2JrUFlYQXIwWjkvZzNINkFrPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzkzOTA3NTM0CWZpbGU6Vm9pc3luay5hcHAudGFyLmd6CXZlcnNpb246MC4xLjAKRXJPK0xrbmdKSTY1UEYzL2g4b0tSYys0bXZYLzAyc2t0T3NESkI4SkhSUFBycU1wL0Y3SWwvK0ZPU2FuZWcvanYwMEhLb0owTnZYQlg5c3NRdklxQ1E9PQo=";
/** Another key's public half: the same text, with a different key id. */
const OTHER_PUBKEY = Buffer.from(
  "untrusted comment: minisign public key: 1122334455667788\n" +
    Buffer.concat([Buffer.from("Ed"), Buffer.from("1122334455667788", "hex"), Buffer.alloc(32)]).toString("base64") +
    "\n",
).toString("base64");

describe("signatureProblems", () => {
  it("accepts the archive signed by the app's key for this version", () => {
    expect(signatureProblems(SIGNATURE, PUBKEY, "0.1.0")).toEqual([]);
  });

  it("refuses one signed by another key: every copy would refuse it", () => {
    expect(signatureProblems(SIGNATURE, OTHER_PUBKEY, "0.1.0")).toEqual([
      "The update archive isn't signed with the key in tauri.conf.json (is TAURI_SIGNING_PRIVATE_KEY set to another key?).",
    ]);
  });

  it("refuses one signed for another version: an old archive", () => {
    expect(signatureProblems(SIGNATURE, PUBKEY, "0.2.0")).toEqual(["The update archive's signature is for 0.1.0, not 0.2.0: an old archive?"]);
  });

  it("refuses what isn't a signature", () => {
    expect(signatureProblems("not base64 at all", PUBKEY, "0.1.0")).toHaveLength(2);
  });
});

describe("the uninstall script", () => {
  it("rides in the app and is uploaded with each release", () => {
    const here = import.meta.dirname;
    const release = readFileSync(`${here}/release.mjs`, "utf8");
    expect(release).toContain('join(app, "Contents/Resources/uninstall.sh")');
    expect(release).toMatch(/\["uninstall\.sh", uninstall, "text\/x-shellscript"\]/);
    const bundle = JSON.parse(readFileSync(`${here}/../src-tauri/tauri.bundle.json`, "utf8"));
    expect(bundle.bundle.resources["resources/uninstall.sh"]).toBe("uninstall.sh");
  });
});
