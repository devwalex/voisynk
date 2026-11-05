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

/** What stops a release, from what the script found (an empty list: go ahead). */
export function problems(found) {
  const tag = `v${found.version}`;
  const stops = [];
  if (found.branch !== "main") stops.push(`Run it on main (this is ${found.branch}).`);
  if (!found.clean) stops.push("Commit or remove the local changes first.");
  if (found.head !== found.originMain) stops.push("Main isn't level with GitHub's: pull (or push) first.");
  if (found.tagged && !found.draft) stops.push(`${tag} is released already: set a new version (npm run set-version) through a PR.`);
  if (found.notes === null) stops.push(`CHANGELOG.md has no "## ${found.version}" section.`);
  if (!found.signingIdentity) stops.push(`No "${found.identity}" signing certificate in the keychain (README: Building Voisynk.app).`);
  if (!found.updateKey) stops.push("No update key at ~/.tauri/voisynk-updater.key (README: Making a release).");
  if (!found.updateKeyPassword) stops.push('No "voisynk-updater-key" password in the keychain (README: Making a release).');
  if (!found.githubToken) stops.push('No "voisynk-github-token" in the keychain (README: Making a release).');
  return stops;
}
