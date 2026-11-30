#!/usr/bin/env node
// Writes THIRD_PARTY_NOTICES.txt, the licences of what Voisynk.app ships: uv, the front-end packages bundled into the
// app's pages (apps/desktop's dependencies and theirs, found in node_modules as Node finds them; Voisynk's own packages
// are under LICENSE), and the Rust crates (cargo-about's output). package.sh runs it at each build.
// Usage: node scripts/notices.mjs <cargo-about output> <uv version> <out>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [rustFile, uvVersion, out] = process.argv.slice(2);
if (!rustFile || !uvVersion || !out) {
  console.error("Usage: node scripts/notices.mjs <cargo-about output> <uv version> <out>");
  process.exit(1);
}

/** The package.json of `name` as Node would find it from `dir`, or null. */
function find(name, dir) {
  for (let at = dir; ; at = path.dirname(at)) {
    const file = path.join(at, "node_modules", name, "package.json");
    if (fs.existsSync(file)) return fs.realpathSync(file);
    if (path.dirname(at) === at) return null;
  }
}

/** The licence a package.json states, in words. */
function licenceOf(pkg) {
  return typeof pkg.license === "string" ? pkg.license : (pkg.license?.type ?? pkg.licenses?.map((l) => l.type ?? l).join(" OR ") ?? "see below");
}

/** Every package `packageJson` depends on, and theirs, by "name@version": its folder and licence. */
function dependencies(packageJson, found = new Map()) {
  const own = JSON.parse(fs.readFileSync(packageJson, "utf8"));
  for (const name of Object.keys(own.dependencies ?? {})) {
    const file = find(name, path.dirname(packageJson));
    if (!file) throw new Error(`${name} isn't installed: run npm install`);
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    const key = `${pkg.name}@${pkg.version}`;
    if (found.has(key)) continue;
    found.set(key, { name: pkg.name, version: pkg.version, licence: licenceOf(pkg), dir: path.dirname(file) });
    dependencies(file, found);
  }
  for (const name of Object.keys(own.peerDependencies ?? {})) {
    if (own.peerDependenciesMeta?.[name]?.optional) continue;
    const file = find(name, path.dirname(packageJson));
    if (!file) continue;
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    const key = `${pkg.name}@${pkg.version}`;
    if (found.has(key)) continue;
    found.set(key, { name: pkg.name, version: pkg.version, licence: licenceOf(pkg), dir: path.dirname(file) });
    dependencies(file, found);
  }
  return found;
}

const packages = [...dependencies(path.join(desktop, "package.json")).values()]
  .filter((pkg) => !pkg.name.startsWith("@voisynk/"))
  .sort((a, b) => a.name.localeCompare(b.name));
const missing = [];
const front = packages.map((pkg) => {
  const files = fs.readdirSync(pkg.dir).filter((file) => /^(licen[cs]e|copying)/i.test(file) && !/\.spdx$/i.test(file) && fs.statSync(path.join(pkg.dir, file)).isFile()).sort();
  if (files.length === 0) missing.push(`${pkg.name}@${pkg.version}`);
  const texts = files.map((file) => fs.readFileSync(path.join(pkg.dir, file), "utf8").trim()).join("\n\n");
  return `---- ${pkg.name} ${pkg.version} (${pkg.licence})\n\n${texts}\n`;
});
if (missing.length > 0) {
  console.error(`No licence file in: ${missing.join(", ")}. Add its licence to the notices by hand before shipping.`);
  process.exit(1);
}

const uv = fs.readFileSync(path.join(desktop, "notices", "uv-LICENSE-MIT"), "utf8").trim();
const rust = fs.readFileSync(rustFile, "utf8").trim();
const notices = [
  "Voisynk includes the open-source software below, each under its own licence, given here in full.",
  "Voisynk itself is under the MIT licence (LICENSE in its source). The voice engine that setup downloads isn't part of",
  "the app: each of its packages comes with its own licence.",
  "",
  `==== uv ${uvVersion} (MIT OR Apache-2.0, used under MIT), the installer the app runs (https://github.com/astral-sh/uv)`,
  "",
  uv,
  "",
  "==== The app's pages: front-end packages",
  "",
  ...front,
  "==== The app: Rust crates",
  "",
  rust,
  "",
].join("\n");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, notices);
console.log(`${out}: uv, ${front.length} front-end packages and the Rust crates`);
