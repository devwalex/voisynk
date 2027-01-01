// What `npm run release` decides, kept apart from what it does so it can be tested (release-lib.test.mjs).

export const REPOSITORY = "devwalex/voisynk";

/** The notes for `version` in CHANGELOG.md: the text under its "## <version>" heading, or null if there's none. */
export function notesFor(changelog, version) {
  const lines = changelog.split("\n");
  const start = lines.findIndex((line) => line.trim() === `## ${version}` || line.startsWith(`## ${version} `));
  if (start < 0) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const notes = lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
  return notes || null;
}

/** latest.json, the feed every copy of Voisynk checks. `base`: where the archive is (GitHub's release, by default). */
export function feed({ version, notes, date, signature, base = `https://github.com/${REPOSITORY}/releases/download/v${version}` }) {
  return {
    version,
    notes,
    pub_date: date.toISOString(),
    platforms: { "darwin-aarch64": { signature, url: `${base}/Voisynk.app.tar.gz` } },
  };
}

/** A Sentry key (DSN) as Sentry shows it, "https://<key>@<host>/<project>": the shape report.rs's Dsn::parse reads. */
const SENTRY_KEY = /^https:\/\/[^@/\s]+@[^/\s]+\/\S+$/;

/** What stops a release, from what the script found (an empty list: go ahead). */
export function problems(found) {
  const tag = `v${found.version}`;
  const stops = [];
  if (found.branch !== "main") stops.push(`Run it on main (this is ${found.branch}).`);
  if (!found.clean) stops.push("Commit or remove the local changes first.");
  if (found.head !== found.originMain) stops.push("Main isn't level with GitHub's: pull (or push) first.");
  if (found.released) stops.push(`${tag} is released already: set a new version (npm run set-version) through a PR.`);
  // A tag without a published release is a release left partway, which a run finishes: from the tag's own commit only.
  else if (found.tagCommit && found.tagCommit !== found.head) {
    stops.push(
      `The tag ${tag} is at another commit (${found.tagCommit.slice(0, 7)}), not main's (${found.head.slice(0, 7)}): ` +
        `delete it (git push --delete origin ${tag}; git tag -d ${tag}) and any draft release for it, or release from that commit.`,
    );
  }
  if (found.notes === null) stops.push(`CHANGELOG.md has no "## ${found.version}" section.`);
  if (!found.identity.startsWith("Developer ID Application:")) {
    stops.push(`Set APPLE_SIGNING_IDENTITY to the Developer ID certificate ("Developer ID Application: …"): a release signed with "${found.identity}" won't open on other Macs (DEVELOPMENT.md: Making a release).`);
  } else if (!found.signingIdentity) stops.push(`No "${found.identity}" signing certificate in the keychain (DEVELOPMENT.md: Building Voisynk.app).`);
  if (!found.notarization) {
    stops.push("Set APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_PATH (the App Store Connect API key, its file in place): without them the release isn't notarized (DEVELOPMENT.md: Making a release).");
  }
  if (!SENTRY_KEY.test(found.sentryKey ?? "")) {
    stops.push('Set VOISYNK_SENTRY_DSN to the Sentry project\'s key ("https://…@…/…"): without it the release can\'t report problems (DEVELOPMENT.md: Making a release).');
  }
  if (!found.updateKey) stops.push("No update key at ~/.tauri/voisynk-updater.key (DEVELOPMENT.md: Making a release).");
  if (!found.updateKeyPassword) stops.push('No "voisynk-updater-key" password in the keychain (DEVELOPMENT.md: Making a release).');
  if (!found.githubToken) stops.push('No "voisynk-github-token" in the keychain (DEVELOPMENT.md: Making a release).');
  if (found.githubError) stops.push(`GitHub refused the token (${found.githubError}): make a new one (DEVELOPMENT.md: Making a release).`);
  return stops;
}

/** The key id (8 bytes, hex) in a minisign key's or signature's second line, base64 like the whole box. */
function keyId(box) {
  const line = Buffer.from(box, "base64").toString("utf8").split("\n")[1] ?? "";
  return Buffer.from(line, "base64").subarray(2, 10).toString("hex");
}

/**
 * What's wrong with the update archive's signature (`.sig`, base64), checked before publishing: every copy of Voisynk
 * checks it against the public key it was built with (`pubkey`, tauri.conf.json), and against the version the feed
 * announces (`requireSignedVersion`). An empty list: it will pass.
 */
export function signatureProblems(signature, pubkey, version) {
  const stops = [];
  const id = keyId(signature);
  if (id === "" || id !== keyId(pubkey)) {
    stops.push("The update archive isn't signed with the key in tauri.conf.json (is TAURI_SIGNING_PRIVATE_KEY set to another key?).");
  }
  const trusted = Buffer.from(signature, "base64").toString("utf8").split("\n")[2] ?? "";
  const signed = trusted.replace(/^trusted comment: /, "").split("\t").find((field) => field.startsWith("version:"))?.slice(8);
  if (signed !== version) stops.push(`The update archive's signature is for ${signed ?? "no version"}, not ${version}: an old archive?`);
  return stops;
}
