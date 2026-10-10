/**
 * Build the speakable text for an input file.
 *
 * Usage (from experiments/day3-timing/web):
 *   npm run speakable -- ../inputs/code.txt
 *
 * Writes ../out/<name>.speakable.json (SpeakableText) and ../out/speakable/<name>.txt
 * (the text to synthesize: `uv run generate.py ../out/speakable/<name>.txt`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { toSpeakable } from "../src/speakable/build";
import { findViolation } from "../src/speakable/invariants";

const OUT_DIR = fileURLToPath(new URL("../../out/", import.meta.url));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [inputPath] = process.argv.slice(2);
if (!inputPath) fail("usage: npm run speakable -- <path-to-text-file>");
if (!existsSync(inputPath)) fail(`input file not found: ${inputPath}`);

const name = basename(inputPath, extname(inputPath));
const format = /\.(md|markdown)$/i.test(inputPath) ? "markdown" : "text";
const st = toSpeakable(readFileSync(inputPath, "utf8").trim(), { format });
const violation = findViolation(st);
if (violation) fail(`invalid speakable text for ${name}: ${violation}`);

mkdirSync(`${OUT_DIR}speakable`, { recursive: true });
writeFileSync(`${OUT_DIR}${name}.speakable.json`, JSON.stringify(st, null, 2));
writeFileSync(`${OUT_DIR}speakable/${name}.txt`, st.speakable);

const pieces = st.segments.filter((s) => s.kind === "piece").length;
console.log(st.speakable);
console.log(`\n${format}: ${st.segments.length - pieces} verbatim + ${pieces} piece segments → ${OUT_DIR}${name}.speakable.json`);
