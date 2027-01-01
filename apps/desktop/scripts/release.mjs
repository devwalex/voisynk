// npm run release (from apps/desktop): builds Voisynk, signs its update, and publishes it as the newest GitHub
// release, which every copy of Voisynk then offers. Run it on main once the version's PR is merged (DEVELOPMENT.md: Making a
// release). What it decides is in release-lib.mjs.
//
// npm run release -- --local http://127.0.0.1:8765: a test release on this Mac, nothing published. The app built
// checks that address for updates, and the folder printed at the end holds what to serve there.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { feed, notesFor, problems, REPOSITORY, signatureProblems } from "./release-lib.mjs";

const desktop = resolve(import.meta.dirname, "..");
const root = resolve(desktop, "../..");
const bundle = join(desktop, "src-tauri/target/aarch64-apple-darwin/release/bundle");
const API = `https://api.github.com/repos/${REPOSITORY}`;
const UPLOADS = `https://uploads.github.com/repos/${REPOSITORY}`;

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

/** A keychain password (security's generic passwords), or null. */
function keychain(service) {
  try {
    return execFileSync("security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

function stop(lines) {
  for (const line of [lines].flat()) console.error(line);
  process.exit(1);
}

async function github(token, method, url, body, type = "application/json") {
  const response = await fetch(url.startsWith("https://") ? url : `${API}${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body === undefined ? {} : { "Content-Type": type }),
    },
    body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`GitHub: ${method} ${url}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
}

const local = process.argv.includes("--local") ? process.argv[process.argv.indexOf("--local") + 1] : null;
if (process.argv.includes("--local") && !/^http:\/\/127\.0\.0\.1:\d+$/.test(local ?? "")) stop("--local takes an address like http://127.0.0.1:8765");
const conf = JSON.parse(readFileSync(join(desktop, "src-tauri/tauri.conf.json"), "utf8"));
const version = conf.version;
const updateKey = existsSync(join(homedir(), ".tauri/voisynk-updater.key")) || Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY);
const tag = `v${version}`;
const identity = process.env.APPLE_SIGNING_IDENTITY || "Voisynk Local";
const changelog = existsSync(join(root, "CHANGELOG.md")) ? readFileSync(join(root, "CHANGELOG.md"), "utf8") : "";
const notes = notesFor(changelog, version);
const token = local ? null : keychain("voisynk-github-token");

// 1. Checks, before building anything.
let draft = null;
if (local && !updateKey) stop("No update key at ~/.tauri/voisynk-updater.key (DEVELOPMENT.md: Making a release).");
if (!local) {
  try {
    git("fetch", "--quiet", "--tags", "origin", "main");
  } catch (err) {
    stop(["Couldn't fetch main and the tags from GitHub (a local tag that differs from GitHub's?):", String(err.stderr ?? err).trim()]);
  }
  let released = false;
  let githubError = null;
  if (token) {
    try {
      // Only a published release counts as released; a draft is one left partway, which this run finishes.
      const releases = await github(token, "GET", "/releases?per_page=100");
      released = releases.some((release) => release.tag_name === tag && !release.draft);
      draft = releases.find((release) => release.tag_name === tag && release.draft) ?? null;
    } catch (err) {
      githubError = err instanceof Error ? err.message : String(err);
    }
  }
  let tagCommit = null;
  try {
    tagCommit = git("rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`) || null;
  } catch {
    // no such tag
  }
  const signing = execFileSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" });
  const found = {
    branch: git("rev-parse", "--abbrev-ref", "HEAD"),
    clean: git("status", "--porcelain") === "",
    head: git("rev-parse", "HEAD"),
    originMain: git("rev-parse", "origin/main"),
    version,
    released,
    tagCommit,
    notes,
    identity,
    signingIdentity: signing.includes(`"${identity}"`),
    // notarization's App Store Connect key: only whether it's there (its file is never opened here)
    notarization: Boolean(process.env.APPLE_API_ISSUER && process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_PATH && existsSync(process.env.APPLE_API_KEY_PATH)),
    sentryKey: process.env.VOISYNK_SENTRY_DSN ?? null,
    updateKey,
    updateKeyPassword: keychain("voisynk-updater-key") !== null,
    githubToken: token !== null,
    githubError,
  };
  const stops = problems(found);
  if (stops.length) stop([`Can't release ${version}:`, ...stops.map((line) => `  - ${line}`)]);
}

// 2. Build: the app, its update archive and signature, and the disk image.
const feedAddress = local ? `${local}/latest.json` : null;
// Waited for without blocking: a blocking wait of the build's ten minutes or so keeps Node from closing the connection
// the checks left open to GitHub, and the first request after it (creating the release) goes out on that dead
// connection and fails as "fetch failed".
const built = await new Promise((done) => {
  const child = spawn(join(desktop, "scripts/package.sh"), {
    cwd: desktop,
    stdio: "inherit",
    env: { ...process.env, APPLE_SIGNING_IDENTITY: identity, ...(feedAddress ? { VOISYNK_UPDATE_FEED: feedAddress } : {}) },
  });
  child.once("error", () => done(1));
  child.once("close", (status) => done(status));
});
if (built !== 0) stop("The build failed (above).");
const app = join(bundle, "macos/Voisynk.app");
const archive = join(bundle, "macos/Voisynk.app.tar.gz");
const dmg = join(bundle, `dmg/Voisynk_${version}_aarch64.dmg`);
const uninstall = join(app, "Contents/Resources/uninstall.sh"); // the copy inside the built app: what users get is what is uploaded

// 3. The feed.
const latest = feed({
  version,
  notes: notes ?? "",
  date: new Date(),
  signature: readFileSync(`${archive}.sig`, "utf8").trim(),
  ...(local ? { base: local } : {}),
});
const feedFile = join(bundle, "latest.json");
writeFileSync(feedFile, `${JSON.stringify(latest, null, 2)}\n`);

// 4. Check the build before anything leaves this Mac: every copy will check the signature the same way.
const signed = signatureProblems(latest.platforms["darwin-aarch64"].signature, conf.plugins.updater.pubkey, version);
if (signed.length) stop(signed);
if (!existsSync(uninstall)) stop(`The built app has no uninstall script (${uninstall}).`);
const verified = spawnSync("codesign", ["--verify", "--strict", "--deep", app], { stdio: "inherit" });
if (verified.status !== 0) stop("The app's code signature doesn't verify (above).");
const appVersion = execFileSync("plutil", ["-extract", "CFBundleShortVersionString", "raw", join(app, "Contents/Info.plist")], { encoding: "utf8" }).trim();
if (appVersion !== version || latest.version !== version) stop(`Versions disagree: the app ${appVersion}, latest.json ${latest.version}, the tag ${tag}.`);

if (local) {
  const folder = join(bundle, "local-release");
  mkdirSync(folder, { recursive: true });
  copyFileSync(archive, join(folder, "Voisynk.app.tar.gz"));
  copyFileSync(feedFile, join(folder, "latest.json"));
  console.log(`\nA test release of ${version}, checking ${feedAddress}. To offer it as an update, serve its folder:`);
  console.log(`  python3 -m http.server ${new URL(local).port} --bind 127.0.0.1 --directory '${folder}'`);
  console.log(`The app: ${app}`);
  process.exit(0);
}

// 5. Publish: the tag, a draft release with the four files, then the release itself. Until the last step, every
// copy still sees the previous release; a run that stops before it leaves the tag and the draft for the next run.
try {
  if (git("tag", "--list", tag) === "") git("tag", tag, "HEAD");
  if (git("ls-remote", "--tags", "origin", `refs/tags/${tag}`) === "") git("push", "--quiet", "origin", tag);
  const release = draft ?? (await github(token, "POST", "/releases", { tag_name: tag, name: `Voisynk ${version}`, body: notes, draft: true }));
  for (const [name, file, type] of [
    ["Voisynk.dmg", dmg, "application/x-apple-diskimage"],
    ["Voisynk.app.tar.gz", archive, "application/gzip"],
    ["latest.json", feedFile, "application/json"],
    ["uninstall.sh", uninstall, "text/x-shellscript"],
  ]) {
    const old = release.assets?.find((asset) => asset.name === name);
    if (old) await github(token, "DELETE", `/releases/assets/${old.id}`); // half-uploaded by an earlier run
    console.log(`── Uploading ${name}`);
    await github(token, "POST", `${UPLOADS}/releases/${release.id}/assets?name=${name}`, readFileSync(file), type);
  }
  const published = await github(token, "PATCH", `/releases/${release.id}`, { draft: false, make_latest: "true" });
  console.log(`\nVoisynk ${version} is out: ${published.html_url}`);
} catch (err) {
  stop([
    `Publishing stopped: ${err instanceof Error ? err.message : err}${err?.cause ? ` (${err.cause.code ?? err.cause.message ?? err.cause})` : ""}`,
    `Nothing is published yet. The tag ${tag} and the draft release, if they were made, are left: run npm run release again to finish.`,
  ]);
}
