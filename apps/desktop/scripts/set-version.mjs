// npm run set-version -- 0.2.0 (from apps/desktop): sets Voisynk's version everywhere it lives, for a release's PR.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Each file holding the version (from the repository's root), and the text around it. */
const PLACES = [
  ["apps/desktop/src-tauri/tauri.conf.json", /("version": ")[^"]+(")/],
  ["apps/desktop/package.json", /("version": ")[^"]+(")/],
  ["apps/desktop/src-tauri/Cargo.toml", /(\[package\]\nname = "voisynk-desktop"\nversion = ")[^"]+(")/],
  ["apps/desktop/src-tauri/Cargo.lock", /(name = "voisynk-desktop"\nversion = ")[^"]+(")/],
  ["package-lock.json", /("apps\/desktop": \{\n\s+"name": "@voisynk\/desktop",\n\s+"version": ")[^"]+(")/],
];

/** Set the version in each place under `root`; throws, changing nothing, if one isn't where it's expected. */
export function setVersion(root, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${version} isn't a version like 0.2.0`);
  const changed = PLACES.map(([file, pattern]) => {
    const text = readFileSync(join(root, file), "utf8");
    if (!pattern.test(text)) throw new Error(`Couldn't find the version in ${file}`);
    return [file, text.replace(pattern, `$1${version}$2`)];
  });
  for (const [file, text] of changed) writeFileSync(join(root, file), text);
  return changed.map(([file]) => file);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = process.argv[2] ?? "";
  try {
    for (const file of setVersion(resolve(import.meta.dirname, "../../.."), version)) console.log(`${version}  ${file}`);
    console.log("Add a section for it to CHANGELOG.md, then open a PR.");
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
